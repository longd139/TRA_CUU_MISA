(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CobeProductStock = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  function quantity(value) {
    if (value === null || value === undefined || typeof value === 'boolean' || String(value).trim() === '') return null;
    const n = Number(value); return Number.isFinite(n) ? n : null;
  }
  function render(product, compareSizes = (a,b) => String(a).localeCompare(String(b), 'vi', {numeric:true})) {
    const groups = new Map();
    for (const variant of product.variants || []) {
      const color = variant.color || product.color || 'Tiêu chuẩn';
      if (!groups.has(color)) groups.set(color, []);
      groups.get(color).push(variant);
    }
    const total = quantity(product.totalStock);
    const rows = [...groups].map(([color, variants]) => `<div class="color-row-card">
      <div class="color-title-row"><span class="color-text">${escape(color)}</span></div>
      <div class="sizes-cluster">${[...variants].sort((a,b)=>compareSizes(a.size,b.size)).map(v => {
        const stock = quantity(v.stock), sku = String(v.skuVariant || '');
        const state = stock === null ? 'unknown-stock' : stock > 0 ? 'in-stock' : 'out-stock';
        const count = stock === null ? 'Chưa rõ' : String(stock);
        return `<button type="button" class="size-pill ${state}" data-variant-sku="${escape(sku)}"
          ${sku ? '' : 'disabled'} title="${sku ? 'Bấm để sao chép mã: '+escape(sku) : 'Chưa có mã SKU của size'}"
          aria-label="Size ${escape(v.size || 'Freesize')}: ${escape(count)}${stock === null ? '' : ' chiếc'}">
          <span>${escape(v.size || 'Freesize')}</span><span class="qty-number">${escape(count)}</span></button>`;
      }).join('')}</div></div>`).join('');
    return `<div class="lightbox-stock-heading"><h4>Size &amp; số lượng</h4><span>${total === null ? 'Chưa có tổng tồn' : 'Tổng: '+escape(total)+' chiếc'}</span></div>
      <div class="lightbox-stock-groups">${rows || '<p class="lightbox-stock-empty">Chưa có dữ liệu size cho sản phẩm này.</p>'}</div>
      ${rows ? '<p class="lightbox-stock-hint">Số bên cạnh size là số lượng tồn. Bấm size để sao chép mã.</p>' : ''}`;
  }
  return { render };
});
