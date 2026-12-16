// Repair legacy color-card image collisions using fresh MISA metadata, image fields only.
const fs = require('fs');
const path = require('path');
const cloudinary = require('cloudinary').v2;
const { lookupLatestMisaPictureForProduct, refreshSingleProductImage,
  mergeProductImageUpdates, buildVersionedImageUrl } = require('./fill_missing_images');
const root = path.join(__dirname, '..');
async function main() {
  const apply = process.argv.includes('--apply');
  const products = JSON.parse(fs.readFileSync(path.join(root, 'data/products.json'), 'utf8'));
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'data/sync-config.json'), 'utf8'));
  const cdn = JSON.parse(fs.readFileSync(path.join(root, 'data/cloudinary-config.json'), 'utf8'));
  cloudinary.config({ cloud_name: cdn.cloudName, api_key: cdn.apiKey, api_secret: cdn.apiSecret, secure: true });
  const ids = new Map();
  for (const p of products) { if (!ids.has(p.id)) ids.set(p.id, []); ids.get(p.id).push(p); }
  const targets = [...ids.values()].filter(group => group.length > 1).flat();
  const backupDir = path.join(root, 'data/cloudflare-backups'); fs.mkdirSync(backupDir, { recursive: true });
  fs.writeFileSync(path.join(backupDir, `image-identity-${Date.now()}.json`), JSON.stringify(targets, null, 2));
  const reads = new Map(), pictures = new Map();
  async function fetchMetadata(url, options) {
    if (!url.includes('/InventoryItem')) return fetch(url, options);
    if (!reads.has(url)) reads.set(url, fetch(url, options).then(async r => ({ status: r.status, body: await r.text() }))
      .catch(error => { reads.delete(url); throw error; }));
    const r = await reads.get(url); return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json' } });
  }
  function pictureExists(id) {
    if (!pictures.has(id)) pictures.set(id, fetch(`https://res.cloudinary.com/${cdn.cloudName}/image/upload/cobe-inventory/${id}.jpg`,
      { method: 'HEAD', signal: AbortSignal.timeout(15000) }).then(r => {
        if (r.status === 404) return false;
        if (!r.ok) throw new Error(`Cloudinary HTTP ${r.status}`);
        return true;
      }));
    return pictures.get(id);
  }
  const report = { apply, total: targets.length, checked: 0, unchanged: 0, repaired: [], needsUpload: [], errors: [] };
  const patches = []; let index = 0;
  async function worker() {
    while (index < targets.length) {
      const p = targets[index++];
      try {
        let lookup = await lookupLatestMisaPictureForProduct(p, { token: cfg.cachedToken, branchId: cfg.branchId, fetchFn: fetchMetadata });
        if (!lookup.success && lookup.reason === 'network_error') {
          lookup = await lookupLatestMisaPictureForProduct(p, { token: cfg.cachedToken, branchId: cfg.branchId, fetchFn: fetchMetadata });
        }
        if (!lookup.success) throw new Error(lookup.reason);
        if (lookup.pictureId === p.pictureId && p.imageStatus === 'ready') { report.unchanged++; continue; }
        if (!(await pictureExists(lookup.pictureId))) {
          report.needsUpload.push(p.sku);
          if (apply) {
            const result = await refreshSingleProductImage({ sku: p.sku, token: cfg.cachedToken, branchId: cfg.branchId }, { fetchFn: fetchMetadata });
            if (!result.success) throw new Error(result.message);
            patches.push(result.product);
          }
        } else {
          const version = String(Date.now());
          patches.push({ sku: p.sku, pictureId: lookup.pictureId, sourcePictureId: lookup.pictureId,
            imageUrl: buildVersionedImageUrl(lookup.pictureId, version), imageVersion: version,
            imageStatus: 'ready', imageUpdatedAt: new Date().toISOString() });
        }
        report.repaired.push(p.sku);
      } catch (error) { report.errors.push({ sku: p.sku, reason: error.message }); }
      finally { report.checked++; if (report.checked % 20 === 0) console.log(JSON.stringify({ checked: report.checked, total: report.total, repaired: report.repaired.length, errors: report.errors.length })); }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  if (apply && patches.length) {
    const changed = await mergeProductImageUpdates(patches);
    // Include directly uploaded products too (their local merge already ran).
    const skus = new Set(report.repaired);
    const latest = JSON.parse(fs.readFileSync(path.join(root, 'data/products.json'), 'utf8')).filter(p => skus.has(p.sku));
    const headers = { 'content-type': 'application/json' };
    if (cfg.workerToken) headers['x-worker-token'] = cfg.workerToken;
    if (cfg.syncSharedSecret) headers['x-sync-secret'] = cfg.syncSharedSecret;
    let published = 0;
    for (let i = 0; i < latest.length; i += 100) {
      const batch = latest.slice(i, i + 100);
      const r = await fetch(cfg.cloudflareUrl.replace(/\/+$/, '') + '/api/sync/targeted-products', {
        method: 'POST', headers, body: JSON.stringify({ updatedProducts: batch, updateKind: 'image' }), signal: AbortSignal.timeout(60000) });
      const result = await r.json(); if (!r.ok || !result.success) throw new Error(`Cloud publish failed: HTTP ${r.status}`);
      published += batch.length;
    }
    report.cloudPublished = published; report.localMerged = changed.length;
  }
  const out = path.join(root, 'output'); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'image-identity-repair.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  if (report.errors.length) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
