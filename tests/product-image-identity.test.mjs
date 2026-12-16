import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { resolveCatalogProduct } from '../functions/_stock_reports.js';
const require=createRequire(import.meta.url);
const {mergeProductImageUpdates,refreshSingleProductImage,lookupLatestMisaPictureForProduct}=require('../scripts/fill_missing_images.js');
const {buildColorCardId,selectProductByIdentity,cleanColorSku}=require('../shared/product-identity.cjs');
const parent='9980cd61-789f-4b3b-9e70-8e5f8a728d8a';
const legacyId=`cobe-${parent}-54c39a49`;
function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cobe-image-identity-'));
  const products=[
    {id:legacyId,sku:'ACC-TNT',color:'TÚI NGỰC TRẮNG',pictureId:'white',imageUrl:'white.jpg',totalStock:3,retailPrice:100,variants:[{skuVariant:'ACC-TNT-L',stock:3}]},
    {id:legacyId,sku:'ACC-TNR',color:'TÚI NGỰC RÊU',pictureId:'green',imageUrl:'green.jpg',totalStock:1,retailPrice:200,variants:[{skuVariant:'ACC-TNR-M',stock:1}]}
  ];
  const file=path.join(dir,'products.json');fs.writeFileSync(file,JSON.stringify(products));
  t.after(()=>{for(const name of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,name));fs.rmdirSync(dir);});
  return {dir,file,products,options:{productsFile:file,publicProductsFile:null}};
}
test('single and batch image patches remain scoped by exact SKU despite colliding legacy IDs',async t=>{
  const {file,products,options}=fixture(t);
  const changed=await mergeProductImageUpdates([{id:legacyId,sku:'ACC-TNR',pictureId:'new-green',imageUrl:'new-green.jpg'}],options);
  assert.deepEqual(changed.map(p=>p.sku),['ACC-TNR']);
  let result=JSON.parse(fs.readFileSync(file));assert.deepEqual(result[0],products[0]);
  assert.equal(result[1].pictureId,'new-green');assert.deepEqual(result[1].variants,products[1].variants);
  await mergeProductImageUpdates([{id:legacyId,sku:'ACC-TNT',imageUrl:'updated-white.jpg'},{id:legacyId,sku:'ACC-TNR',imageUrl:'updated-green.jpg'}],options);
  result=JSON.parse(fs.readFileSync(file));assert.equal(result[0].imageUrl,'updated-white.jpg');assert.equal(result[1].imageUrl,'updated-green.jpg');
  assert.deepEqual(await mergeProductImageUpdates([{id:legacyId,imageUrl:'ambiguous.jpg'}],options),[]);
});
test('single refresh reads correct color and uploads its PictureID even if another color has same ID',async t=>{
  const {file,dir,products,options}=fixture(t);const uploads=[];
  const png=Buffer.alloc(128);Buffer.from('89504e470d0a1a0a','hex').copy(png);
  const result=await refreshSingleProductImage({sku:'ACC-TNR',productId:legacyId,token:'synthetic'},
    {...options,cloudinaryConfig:{cloudName:'test'},variantsCacheFile:path.join(dir,'variants.json'),skipFingerprintDiscovery:true,
      fetchFn:async url=>url.includes('ByParentID')?Response.json({Data:[{Color:'TÚI NGỰC TRẮNG',PictureID:'white'},{Color:'TÚI NGỰC RÊU',PictureID:'green'}]}):new Response(png,{headers:{'content-type':'image/png'}}),
      uploadFn:async pic=>{uploads.push(pic);return {success:true,version:'123'};}});
  assert.equal(result.success,true);assert.equal(result.product.sku,'ACC-TNR');assert.deepEqual(uploads,['green']);
  const saved=JSON.parse(fs.readFileSync(file));assert.deepEqual(saved[0],products[0]);assert.equal(saved[1].pictureId,'green');
});
test('selectors reject ambiguous IDs and missing SKU instead of updating first color',t=>{
  const {products}=fixture(t);
  assert.equal(selectProductByIdentity(products,{productId:legacyId}),null);
  assert.equal(selectProductByIdentity(products,{sku:'UNKNOWN',productId:legacyId}),null);
  assert.equal(selectProductByIdentity(products,{sku:'ACC-TNR',productId:legacyId}),products[1]);
  assert.equal(resolveCatalogProduct(products,{productId:legacyId}).ok,false);
  assert.equal(resolveCatalogProduct(products,{productSku:'ACC-TNR',productId:legacyId}).product,products[1]);
});
test('new IDs use full SKU and preserve color code when stripping size',()=>{
  assert.notEqual(buildColorCardId(parent,'ACC-TNT'),buildColorCardId(parent,'ACC-TNR'));
  assert.equal(cleanColorSku('ACC-NAV01-L','L'),'ACC-NAV01');
  assert.equal(cleanColorSku('ACC-TNR-M','M'),'ACC-TNR');
});

test('fresh color lookup paginates variants and never substitutes a different parent photo',async t=>{
  const {dir}=fixture(t);const calls=[];
  const product={id:legacyId,sku:'ACC-TNR',color:'TÚI NGỰC RÊU'};
  const result=await lookupLatestMisaPictureForProduct(product,{token:'synthetic',variantsCacheFile:path.join(dir,'variants.json'),
    fetchFn:async url=>{calls.push(url);const page=new URL(url).searchParams.get('page');return Response.json({Data:page==='1'?
      Array.from({length:100},()=>({Color:'TÚI NGỰC TRẮNG',PictureID:'white'})):[{Color:'TÚI NGỰC RÊU',PictureID:'green'}]});}});
  assert.equal(result.pictureId,'green');assert.equal(calls.length,2);
  const missing=await lookupLatestMisaPictureForProduct(product,{token:'synthetic',masterItem:{PictureID:'generic-parent'},
    variantsCacheFile:path.join(dir,'variants.json'),fetchFn:async()=>Response.json({Data:[{Color:'TÚI NGỰC TRẮNG',PictureID:'white'}]})});
  assert.equal(missing.success,false);assert.equal(missing.reason,'no_picture_on_misa');
  let unpagedCalls=0;
  const unpaged=await lookupLatestMisaPictureForProduct(product,{token:'synthetic',variantsCacheFile:path.join(dir,'variants.json'),fetchFn:async()=>{
    unpagedCalls++;return Response.json({Data:Array.from({length:120},()=>({Color:product.color,PictureID:'green'}))});
  }});
  assert.equal(unpaged.pictureId,'green');assert.equal(unpagedCalls,1);
});
