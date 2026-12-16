import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const stock=require('../public/js/product-stock.js');
test('preview includes zero sizes, exact variant SKU and uses shared size order without changing product',()=>{
  const product={totalStock:3,variants:[{color:'XANH',size:'L',stock:0,skuVariant:'P-X-L'},
    {color:'XANH',size:'S',stock:2,skuVariant:'P-X-S'},{color:'XANH',size:'M',stock:1,skuVariant:'P-X-M'}]};
  const before=JSON.stringify(product), order={S:0,M:1,L:2};
  const html=stock.render(product,(a,b)=>order[a]-order[b]);
  assert.ok(html.indexOf('data-variant-sku="P-X-S"')<html.indexOf('data-variant-sku="P-X-M"'));
  assert.ok(html.indexOf('data-variant-sku="P-X-M"')<html.indexOf('data-variant-sku="P-X-L"'));
  assert.ok(html.includes('Size L: 0 chiếc'));assert.ok(html.includes('Tổng: 3 chiếc'));
  assert.equal(JSON.stringify(product),before);
});
test('preview groups colors and escapes remote product metadata',()=>{
  const html=stock.render({totalStock:2,variants:[{color:'<img src=x>',size:'S',stock:1,skuVariant:'P-"S'},
    {color:'ĐỎ',size:'M',stock:1,skuVariant:'P-M'}]});
  assert.ok(html.includes('&lt;img src=x&gt;'));assert.ok(!html.includes('<img src=x>'));
  assert.ok(html.includes('ĐỎ'));assert.ok(html.includes('P-&quot;S'));
});
test('empty inventory and unknown counts are explicit rather than fabricated as zero',()=>{
  assert.ok(stock.render({variants:[]}).includes('Chưa có dữ liệu size'));
  const html=stock.render({variants:[{size:'L',stock:null}]});
  assert.ok(html.includes('Chưa rõ'));assert.ok(html.includes('disabled'));assert.ok(!html.includes('Size L: 0 chiếc'));
});
