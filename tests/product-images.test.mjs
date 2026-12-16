import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const images = require('../public/js/product-images.js');
function image(src) {
  const writes=[];
  return {classList:{add(){}},parentElement:{classList:{remove(){}}},getAttribute:()=>src,
    set src(value){src=value;writes.push(value);},get src(){return src;},writes};
}
test('failed image switches once to local placeholder; fallback failure cannot loop',()=>{
  const element=image('/api/images/synthetic-missing.jpg');
  images.error(element);images.error(element);images.error(element);
  assert.deepEqual(element.writes,['/images/placeholder.svg']);
  assert.equal(images.source('/api/images/synthetic-missing.jpg'),'/images/placeholder.svg');
});
test('rerenders reuse failed URL state; a new image version or explicit refresh can retry',()=>{
  const url='/api/images/synthetic.jpg?v=1';images.error(image(url));
  const next=image('');images.set(next,url);assert.equal(next.src,'/images/placeholder.svg');
  assert.equal(images.source('/api/images/synthetic.jpg?v=2'),'/api/images/synthetic.jpg?v=2');
  images.retry(url);assert.equal(images.source(url),url);
});
test('missing URLs use local placeholder and valid images are not probed or rewritten',()=>{
  assert.equal(images.source(null),'/images/placeholder.svg');
  assert.equal(images.source('  '),'/images/placeholder.svg');
  const url='https://res.cloudinary.com/example/image/upload/synthetic.jpg';
  assert.equal(images.source(url),url);
  const element=image(url);images.loaded(element);assert.deepEqual(element.writes,[]);
});
