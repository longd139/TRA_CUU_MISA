import inventory from '../shared/inventory-merge.cjs';
import { assertion, clearAssertion, isGuardConflict } from './_transactions.js';
export const { mergeProduct, stockTime } = inventory;

// Bulk sync merges inside SQLite itself. A full catalog must not issue one
// read/CAS round trip per product or exhaust the Edge request's query budget.
export async function persistProducts(context, incomingProducts, baseline, kind = 'catalog') {
  const existing = new Map(baseline.map(p => [String(p.sku || '').trim().toUpperCase(), p]));
  const prepared = incomingProducts.map(p => mergeProduct(existing.get(String(p.sku || '').trim().toUpperCase()), p, kind));
  const current = 'inventory_products.product_json';
  const incoming = 'excluded.product_json';
  const time = (value, field, fallback = field) =>
    `COALESCE(julianday(COALESCE(json_extract(${value}, '$.${field}'), json_extract(${value}, '$.${fallback}'))), 0)`;
  const newerStock = `${time(incoming, 'stockReadStartedAt', 'updatedAt')} > ${time(current, 'stockReadStartedAt', 'updatedAt')}`;
  const newerImage = `${time(incoming, 'imageUpdatedAt')} > ${time(current, 'imageUpdatedAt')}`;
  const merged = kind === 'image' ? current
    : `(CASE WHEN ${newerStock} THEN json_patch(${current}, ${incoming}) ELSE ${current} END)`;
  // Image fields are independently versioned. Never let a stock snapshot replace
  // an image with an older CDN URL, including an explicitly null picture field.
  const imagePairs = inventory.imageFields.map(field => {
    const jsonPath = `'$.${field}'`;
    return `${jsonPath}, CASE
      WHEN ${newerImage} AND json_type(${incoming}, ${jsonPath}) IS NOT NULL
        THEN json_extract(${incoming}, ${jsonPath})
      WHEN json_type(${current}, ${jsonPath}) IS NOT NULL THEN json_extract(${current}, ${jsonPath})
      ELSE json_extract(${merged}, ${jsonPath}) END`;
  }).join(', ');
  for (let i = 0; i < prepared.length; i += 100) {
    await context.env.STAFF_DB.prepare(`INSERT INTO inventory_products (sku, product_json, version)
      SELECT UPPER(TRIM(json_extract(value, '$.sku'))), value, 1 FROM json_each(?)
      WHERE json_extract(value, '$.sku') IS NOT NULL
      ON CONFLICT(sku) DO UPDATE SET product_json = json_set(${merged}, ${imagePairs}),
        version = inventory_products.version + 1`)
      .bind(JSON.stringify(prepared.slice(i, i + 100))).run();
  }
}

export async function overlayInventory(env, baseline) {
  if (!env?.STAFF_DB) return baseline;
  const rows = await env.STAFF_DB.prepare('SELECT product_json FROM inventory_products').all();
  const map = new Map(baseline.map(p => [String(p.sku || p.id).trim().toUpperCase(), p]));
  for (const row of rows.results || []) {
    const p = JSON.parse(row.product_json);
    map.set(String(p.sku || p.id).trim().toUpperCase(), p);
  }
  return [...map.values()];
}

export async function persistProduct(context, incoming, baseline, options = {}) {
  const db = context.env.STAFF_DB;
  const sku = String(incoming.sku || '').trim().toUpperCase();
  if (!sku) throw new Error('INVALID_PRODUCT_SKU');
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await db.prepare('SELECT product_json, version FROM inventory_products WHERE sku = ?').bind(sku).first();
    const existing = row ? JSON.parse(row.product_json) : baseline;
    if (options.rejectStale && existing && stockTime(incoming) <= stockTime(existing)) {
      throw new Error('STALE_STOCK_SOURCE');
    }
    const merged = mergeProduct(existing, incoming, options.kind || 'catalog');
    const id = crypto.randomUUID();
    const version = Number(row?.version || 0);
    const predicates = ['COALESCE((SELECT version FROM inventory_products WHERE sku = ?), 0) = ?'];
    const params = [sku, version];
    if (options.guard) { predicates.push(options.guard.predicate); params.push(...options.guard.params); }
    try {
      await db.batch([
        assertion(db, id, predicates.join(' AND '), params),
        db.prepare(`INSERT INTO inventory_products (sku, product_json, version) VALUES (?, ?, ?)
          ON CONFLICT(sku) DO UPDATE SET product_json = excluded.product_json, version = excluded.version`)
          .bind(sku, JSON.stringify(merged), version + 1),
        ...(options.statements || []), clearAssertion(db, id)
      ]);
      return merged;
    } catch (e) {
      if (!isGuardConflict(e)) throw e;
      if (options.guard) throw new Error('LEASE_OR_REVISION_CONFLICT');
    }
  }
  throw new Error('INVENTORY_CONFLICT');
}

export async function projectInventory(context, baseline) {
  const kv = context.env.INVENTORY_KV || context.env.PRODUCTS_KV;
  if (!kv) throw new Error('INVENTORY_KV_NOT_CONFIGURED');
  const products = await overlayInventory(context.env, baseline);
  await kv.put('products', JSON.stringify(products));
  const now = new Date().toISOString();
  await kv.put('last_sync_time', now);
  await kv.put('lastSyncTime', now);
  return products;
}
