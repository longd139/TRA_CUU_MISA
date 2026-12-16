// Pure merge rules, shared by the Node shop and the Edge bundle.
const imageFields = ['pictureId', 'imageUrl', 'imageStatus', 'imageUpdatedAt',
  'sourcePictureId', 'imageVersion'];
function stockTime(p) {
  return Date.parse(p?.stockReadStartedAt || p?.updatedAt || '') || 0;
}
function mergeProduct(existing, incoming, kind = 'catalog') {
  if (!existing) return { ...incoming };
  const newerStock = kind !== 'image' && stockTime(incoming) > stockTime(existing);
  let next = newerStock ? { ...existing, ...incoming } : { ...existing };
  // Stock-only updates never replace catalog/price/image metadata.
  if (kind === 'stock' && newerStock) {
    const incomingBySku = new Map((incoming.variants || []).map(v =>
      [String(v.skuVariant || '').trim().toUpperCase(), v]));
    next = { ...existing, variants: (existing.variants || []).map(v => {
      const update = incomingBySku.get(String(v.skuVariant || '').trim().toUpperCase());
      return update && typeof update.stock === 'number' && Number.isFinite(update.stock)
        ? { ...v, stock: update.stock } : v;
    }), updatedAt: incoming.updatedAt, stockReadStartedAt: incoming.stockReadStartedAt };
    next.totalStock = next.variants.reduce((n, v) => n + (Number(v.stock) || 0), 0);
    next.status = next.totalStock > 0 ? 'in_stock' : 'out_of_stock';
  }
  const imageIsNewer = (Date.parse(incoming.imageUpdatedAt || '') || 0)
    > (Date.parse(existing.imageUpdatedAt || '') || 0);
  for (const key of imageFields) {
    if (imageIsNewer && incoming[key] !== undefined) next[key] = incoming[key];
    else if (existing[key] !== undefined) next[key] = existing[key];
  }
  return next;
}
module.exports = { imageFields, stockTime, mergeProduct };
