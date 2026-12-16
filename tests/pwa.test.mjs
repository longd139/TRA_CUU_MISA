import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const script = fs.readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
function worker(fetchFn = async () => new Response('network')) {
  const handlers = {}, writes = [], reads = [];
  let cacheReads = 0;
  const context = { URL, Request, Response, Set,
    self:{location:{origin:'https://cobe.invalid'},clients:{claim:async()=>{}},skipWaiting:()=>{},addEventListener:(name,fn)=>{handlers[name]=fn;}},
    caches:{open:async()=>({addAll:async list=>{writes.push(...list);},match:async()=>null,put:async req=>{writes.push(req.url);}}),
      keys:async()=>[],delete:async()=>true,match:async path=>{cacheReads++;reads.push(path);return new Response('OFFLINE: no stock or personal data');}},
    fetch:fetchFn
  };
  vm.runInNewContext(script,context);
  return {handlers,writes,reads,get cacheReads(){return cacheReads;},
    async send(path,{method='GET',navigate=false}={}) {
      const request=new Request('https://cobe.invalid'+path,{method});
      if(navigate)Object.defineProperty(request,'mode',{value:'navigate'});
      let result;
      handlers.fetch({request,respondWith:p=>{result=p;}});
      return result===undefined?undefined:await result;
    }};
}
test('PWA precaches only a public asset allowlist, never HTML app, auth, reports or inventory',async()=>{
 const w=worker();let done;w.handlers.install({waitUntil:p=>{done=p;}});await done;
 assert.ok(w.writes.includes('/offline.html'));
 for(const p of w.writes)assert.ok(!/^\/(api|data)\//.test(p)&&p!=='/'&&p!=='/index.html',p);
});
test('private and stock GET requests remain network-only and retain HTTP errors',async()=>{
 const sent=[];const w=worker(async req=>{sent.push(req);return new Response('denied',{status:401});});
 for(const path of ['/api/staff-auth/me','/api/stock-reports','/api/products','/data/products.json']){
  const response=await w.send(path);assert.equal(response.status,401);
 }
 assert.equal(w.cacheReads,0);assert.equal(w.writes.length,0);
 assert.ok(sent.every(r=>r.cache==='no-store'));
});
test('POST reports are never intercepted, cached, queued or replayed',async()=>{
 let calls=0;const w=worker(async()=>{calls++;return new Response('wrong');});
 assert.equal(await w.send('/api/stock-reports',{method:'POST'}),undefined);
 assert.equal(calls,0);assert.equal(w.writes.length,0);assert.equal(w.cacheReads,0);
});
test('offline navigation shows the dedicated notice rather than a stale stock page',async()=>{
 const w=worker(async()=>{throw new Error('offline');});
 const response=await w.send('/?source=pwa',{navigate:true});
 assert.match(await response.text(),/OFFLINE/);assert.deepEqual(w.reads,['/offline.html']);
});
test('a private API network failure is not replaced by a successful offline response',async()=>{
 const w=worker(async()=>{throw new Error('offline');});
 await assert.rejects(()=>w.send('/api/stock-reports'),/offline/);assert.equal(w.cacheReads,0);
});
test('manifest has a stable identity, scope and valid icons and an offline page exists',()=>{
 const manifest=JSON.parse(fs.readFileSync(new URL('../public/site.webmanifest',import.meta.url),'utf8'));
 assert.equal(manifest.id,'/');assert.equal(manifest.scope,'/');assert.equal(manifest.display,'standalone');
 for(const icon of manifest.icons)assert.ok(fs.existsSync(new URL('../public'+icon.src,import.meta.url)));
 assert.ok(manifest.icons.some(i=>i.purpose==='maskable'));
 const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 assert.match(html,/mobileAppNav/);assert.match(html,/js\/mobile-app.js/);
 const offline=fs.readFileSync(new URL('../public/offline.html',import.meta.url),'utf8');
 assert.ok(!offline.includes('staff-admin-credentials'));
});
