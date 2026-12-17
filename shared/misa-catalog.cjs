const { cleanColorSku, buildColorCardId, skuKey } = require('./product-identity.cjs');

// Expand fresh MISA children, never the cached size/color list. Preserve card
// metadata only by exact SKU so images cannot leak across different colors.
function buildMisaCards(master, children, stocks, existingProducts, timestamp) {
  const existing = new Map(existingProducts.map(p => [skuKey(p.sku), p]));
  const siblings = existingProducts.filter(p => skuKey(p.parentSku || p.sku) === skuKey(master.SKUCode));
  const groups = new Map();
  for (const child of children) {
    if (!child.SKUCode) throw new Error(`Biến thể MISA thiếu SKU: ${master.SKUCode}`);
    const color = String(child.Color || 'Tiêu chuẩn').trim();
    const sku = cleanColorSku(child.SKUCode, child.Size) || master.SKUCode;
    const key = skuKey(sku);
    if (!groups.has(key)) groups.set(key, { sku, color, children: [] });
    groups.get(key).children.push(child);
  }
  if (!children.length) {
    if (siblings.some(p => (p.variants || []).length > 1)) {
      throw new Error(`MISA trả danh sách size/màu trống cho ${master.SKUCode}. Chưa lưu mẫu này.`);
    }
    groups.set(skuKey(master.SKUCode), { sku: master.SKUCode, color: master.Color || 'Tiêu chuẩn', children: [master] });
  }
  return [...groups.values()].map(group => {
    const prev = existing.get(skuKey(group.sku));
    const metadata = prev || siblings[0] || {};
    const retailPrice = Number(group.children[0].UnitPrice) || Number(master.UnitPrice) || Number(prev?.retailPrice) || 0;
    const seen = new Set();
    const variants = group.children.map(child => {
      const sku = skuKey(child.SKUCode);
      if (seen.has(sku)) throw new Error(`MISA trả trùng biến thể ${sku}. Chưa lưu mẫu này.`);
      seen.add(sku);
      return { color: group.color, size: String(child.Size || 'FREESIZE').trim().toUpperCase(),
        skuVariant: child.SKUCode, stock: stocks.get(sku) ?? 0,
        unitPrice: Number(child.UnitPrice) || retailPrice };
    });
    const totalStock = variants.reduce((sum, v) => sum + v.stock, 0);
    const name = children.length && group.color !== 'Tiêu chuẩn'
      ? `${master.InventoryItemName} (${group.color})` : master.InventoryItemName;
    return {
      ...prev,
      id: prev?.id || (children.length ? buildColorCardId(master.InventoryItemID, group.sku) : `cobe-${master.InventoryItemID}`),
      sku: group.sku, parentSku: master.SKUCode, name, color: group.color,
      brand: master.BrandName || metadata.brand || 'COBE DENIM',
      category: metadata.category || master.ItemCategoryName || 'Khác',
      fullCategory: metadata.fullCategory || master.ItemCategoryName || 'Khác', retailPrice,
      // A newly discovered card has no verified CDN image yet. The shop image
      // worker can fill it later without copying a sibling color's picture.
      imageUrl: prev?.imageUrl || '/images/placeholder.svg',
      imageStatus: prev?.imageStatus || 'missing',
      variants, totalStock, status: totalStock > 0 ? 'in_stock' : 'out_of_stock',
      updatedAt: timestamp, stockReadStartedAt: timestamp
    };
  });
}
module.exports = { buildMisaCards };
