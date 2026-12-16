function skuKey(value) { return String(value || '').trim().toUpperCase(); }
function cleanColorSku(childSku, size) {
  const sku = String(childSku || '').trim();
  const suffix = String(size || '').trim();
  if (suffix && sku.toUpperCase().endsWith('-' + suffix.toUpperCase())) return sku.slice(0, -suffix.length - 1);
  return sku.replace(/-(?:xs|s|m|l|xl|xxl|2xl|3xl|\d{2})$/i, '');
}
function buildColorCardId(parentId, sku) {
  if (!parentId || !skuKey(sku)) throw new Error('Thiếu mã cha hoặc SKU để tạo định danh sản phẩm.');
  return `cobe-${parentId}-${encodeURIComponent(skuKey(sku))}`;
}
function selectProductByIdentity(products, { sku, productId }) {
  const key = skuKey(sku), id = String(productId || '').trim();
  const ids = id ? products.filter(p => String(p.id) === id) : [];
  if (key) {
    const matches = products.filter(p => skuKey(p.sku) === key);
    if (matches.length !== 1) return null;
    if (ids.length && !ids.includes(matches[0])) return null;
    return matches[0];
  }
  return ids.length === 1 ? ids[0] : null;
}
module.exports = { skuKey, cleanColorSku, buildColorCardId, selectProductByIdentity };
