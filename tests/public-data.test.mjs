import test from 'node:test';
import assert from 'node:assert/strict';
import guard from '../shared/public-data-guard.cjs';
import { onRequest } from '../functions/_middleware.js';

test('internal data paths are blocked including encoded and case variants', () => {
  for (const path of ['/data', '/data/', '/data/products.json', '/data/categories_tree.json',
    '/DATA/products.json', '/%64ata/products.json', '/data%2fproducts.json',
    '//data//products.json', '/data%5cproducts.json', '/data/%FF',
    '/other%2f..%2fdata/products.json', '/other%5c..%5cdata/products.json']) {
    assert.equal(guard.isPublicDataPath(path), true, path);
  }
  for (const path of ['/', '/api/products', '/api/stock-reports', '/images/brand/logo.png', '/database']) {
    assert.equal(guard.isPublicDataPath(path), false, path);
  }
});

test('Edge never calls the asset handler for direct data downloads for any method', async () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'POST']) {
    let calls = 0;
    const response = await onRequest({ request: new Request('https://cobe.invalid/data/products.json?download=1', { method }),
      next() { calls++; return new Response('PRIVATE SNAPSHOT'); } });
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(calls, 0);
    assert.ok(!(await response.text()).includes('PRIVATE SNAPSHOT'));
  }
});

test('public lookup and other routes retain their normal handler', async () => {
  const response = await onRequest({ request: new Request('https://cobe.invalid/api/products'),
    next() { return new Response('API RESPONSE'); } });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'API RESPONSE');
});
