import test from 'node:test';
import assert from 'node:assert/strict';
import pagination from '../shared/misa-pagination.cjs';
import catalog from '../shared/misa-catalog.cjs';
import { onRequestPost } from '../functions/api/sync/mshopkeeper.js';
import { setCachedProducts } from '../functions/_utils.js';
const { fetchMisaData, fetchMisaPages } = pagination;
const { buildMisaCards } = catalog;
const ok = (Data, Total = 0) => Response.json({ Success: true, Code: 200, Data, Total });

test('reads every page even when MISA caps the requested limit', async () => {
  const calls = [];
  const rows = await fetchMisaPages('https://misa.test/items', { fetchFn: async url => {
    const u = new URL(url); calls.push([u.searchParams.get('page'), u.searchParams.get('start')]);
    return ok([{ sku: Number(u.searchParams.get('start')) }], 3);
  }});
  assert.equal(rows.length, 3);
  assert.deepEqual(calls, [['1', '0'], ['2', '1'], ['3', '2']]);
});

test('missing Total scans to an empty page; nonpaged children keep all 150 rows', async () => {
  let page = 0;
  assert.equal((await fetchMisaPages('https://misa.test/items', {
    fetchFn: async () => ok(++page < 3 ? [{ page }] : [])
  })).length, 2);
  assert.equal((await fetchMisaData('https://misa.test/ByParentID', {
    fetchFn: async () => ok(Array.from({ length: 150 }, (_, i) => ({ sku: i })))
  })).Data.length, 150);
});

test('incomplete, repeated, malformed and rejected MISA pages cannot succeed', async () => {
  let page = 0;
  await assert.rejects(fetchMisaPages('https://misa.test/items', {
    fetchFn: async () => ok(++page === 1 ? [{ sku: 'A' }] : [], 2)
  }), /thiếu trang/);
  await assert.rejects(fetchMisaPages('https://misa.test/items', {
    fetchFn: async () => ok([{ sku: 'A' }], 3)
  }), /lặp trang/);
  for (const response of [Response.json({ Code: 500, Success: false, Data: [] }),
    Response.json({ Code: 200, Data: null }), new Response('', { status: 401 })]) {
    await assert.rejects(fetchMisaData('https://misa.test/items', { retries: 0, fetchFn: async () => response }));
  }
  let calls = 0;
  await assert.rejects(fetchMisaPages('https://misa.test/items', { retries: 0,
    fetchFn: async () => ++calls === 1 ? ok([{ sku: 'A' }], 2) : new Response('', { status: 503 })
  }), /503/);
});

test('temporary network failures are retried without swallowing persistent failures', async () => {
  let calls = 0;
  const result = await fetchMisaData('https://misa.test/items', {
    fetchFn: async () => { if (++calls === 1) throw new TypeError('network'); return ok([]); }
  });
  assert.deepEqual(result.Data, []); assert.equal(calls, 2);
});

const master = { InventoryItemID: 'parent-id', SKUCode: 'SHIRT', InventoryItemName: 'Áo', UnitPrice: 100 };
const child = (color, size) => ({ SKUCode: `SHIRT-${color}-${size}`, Color: color, Size: size, UnitPrice: 100 });
test('discovers new sizes/colors, preserves exact existing images and does not duplicate stock', () => {
  const old = [{ id: 'existing', sku: 'SHIRT-BLUE', parentSku: 'SHIRT', imageUrl: 'blue.jpg', imageStatus: 'ready' }];
  const cards = buildMisaCards(master, [child('BLUE', 'M'), child('BLUE', 'L'), child('RED', 'S')],
    new Map([['SHIRT-BLUE-M', 2], ['SHIRT-BLUE-L', 3], ['SHIRT-RED-S', 4]]), old, '2026-12-17T00:00:00Z');
  assert.deepEqual(cards.map(p => [p.sku, p.totalStock]), [['SHIRT-BLUE', 5], ['SHIRT-RED', 4]]);
  assert.equal(cards[0].imageUrl, 'blue.jpg'); assert.equal(cards[0].id, 'existing');
  assert.equal(cards[1].imageUrl, '/images/placeholder.svg');
  assert.equal(cards[1].imageStatus, 'missing');
  assert.equal(cards[0].variants.length, 2);
  assert.throws(() => buildMisaCards(master, [], new Map(), [{ ...old[0], variants: [1, 2] }], ''), /trống/);
  assert.throws(() => buildMisaCards(master, [child('BLUE', 'M'), child('BLUE', 'M')], new Map(), [], ''), /trùng/);
});

test('Edge sync creates previously absent products in batches and rejects a changed catalog', async t => {
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; setCachedProducts([]); });
  const rows = new Map();
  const values = new Map([['products', []]]);
  const env = { INVENTORY_KV: {
    get: async key => values.get(key), put: async (key, value) => values.set(key, JSON.parse(key === 'products' ? value : JSON.stringify(value)))
  }, STAFF_DB: { prepare(sql) {
    let params;
    return { bind(...args) { params = args; return this; },
      async run() { for (const p of JSON.parse(params[0])) rows.set(p.sku, p); return { success: true }; },
      async all() { return { results: [...rows.values()].map(p => ({ product_json: JSON.stringify(p) })) }; }
    };
  }}};
  const masters = Array.from({ length: 9 }, (_, i) => ({ ...master, InventoryItemID: `id-${i}`, SKUCode: `NEW${i}` }));
  let failDetail = true;
  globalThis.fetch = async url => {
    const u = new URL(url);
    if (u.pathname.endsWith('/InventoryItem')) return ok(masters, masters.length);
    if (u.pathname.endsWith('/instocks')) return ok(masters.map(m => ({ SKUCode: m.SKUCode, InstockQuantity: 2 })), masters.length);
    const id = u.searchParams.get('parentId') || u.searchParams.get('inventoryItemID');
    const m = masters.find(m => m.InventoryItemID === id);
    if (u.pathname.endsWith('/ByParentID')) return ok([{ ...m, SKUCode: m.SKUCode + '-M', Color: '', Size: 'M' }]);
    if (u.pathname.endsWith('/detail')) return failDetail ? Response.json({ Success: false, Code: 500, Data: [] })
      : ok([{ SKUCode: m.SKUCode + '-M', InstockQuantity: 2 }]);
    throw new Error('Unexpected request');
  };
  const request = body => onRequestPost({ env, request: new Request('https://shop.test/api/sync/mshopkeeper', {
    method: 'POST', body: JSON.stringify({ token: 'synthetic', syncVersion: 2, ...body })
  }) });
  setCachedProducts([]);
  assert.equal((await request({ cursor: 0 })).status, 502);
  assert.equal(rows.size, 0, 'failed variant/stock reads must not publish a partial batch');
  failDetail = false;
  const first = await (await request({ cursor: 0 })).json();
  assert.equal(first.hasMore, true); assert.equal(first.nextCursor, 8); assert.equal(rows.size, 8);
  const bad = await request({ cursor: 8, catalogVersion: 'changed' });
  assert.equal(bad.status, 409); assert.equal(rows.size, 8);
  const second = await (await request({ cursor: 8, catalogVersion: first.catalogVersion })).json();
  assert.equal(second.hasMore, false); assert.equal(second.totalProducts, 9);
  assert.equal(values.get('products').length, 9);
  assert.equal(rows.get('NEW8').variants[0].stock, 2);
  const legacy = await onRequestPost({ env, request: new Request('https://shop.test', { method: 'POST', body: '{}' }) });
  assert.equal(legacy.status, 426);
});
