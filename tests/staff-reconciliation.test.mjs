import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { hashPassword, sha256Hex } from '../functions/_staff_auth.js';
import { setCachedProducts, getProductsData } from '../functions/_utils.js';
import { evaluateReconciliation } from '../functions/_reconciliation.js';
import { persistProduct, projectInventory } from '../functions/_inventory.js';
import * as login from '../functions/api/staff-auth/login.js';
import * as change from '../functions/api/staff-auth/change-password.js';
import * as users from '../functions/api/admin/staff/index.js';
import * as reportList from '../functions/api/admin/stock-reports/index.js';
import * as status from '../functions/api/admin/staff/[id]/status.js';
import * as roles from '../functions/api/admin/staff/[id]/role.js';
import * as createReport from '../functions/api/stock-reports/index.js';
import * as detail from '../functions/api/stock-reports/[id].js';
import * as review from '../functions/api/admin/stock-reports/[id]/review.js';
import * as resubmit from '../functions/api/stock-reports/[id]/resubmit.js';
import * as reconcile from '../functions/api/admin/stock-reports/[id]/reconcile.js';
import * as claim from '../functions/api/worker/reconciliation-jobs/claim.js';
import * as complete from '../functions/api/worker/reconciliation-jobs/[jobId]/complete.js';
import * as publish from '../functions/api/sync/targeted-products.js';
const require = createRequire(import.meta.url);
const worker = require('../scripts/reconciliation_worker.js');
const { mergeProduct } = require('../shared/inventory-merge.cjs');
const password = 'Synthetic-test-password';
const branchId = '68d5c6a7-2ad8-44c8-b36c-58e095dd6ceb';
const hash = await hashPassword(password);

async function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of fs.readdirSync(new URL('../migrations/', import.meta.url)).sort()) {
    sqlite.exec(fs.readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  let barrier = null;
  class Statement {
    constructor(q) { this.q = q; this.args = []; }
    bind(...args) { this.args = args; return this; }
    async first() {
      const row = sqlite.prepare(this.q).get(...this.args) || null;
      if (barrier && this.q.includes(barrier.match)) await barrier.wait();
      return row;
    }
    async all() { return { results: sqlite.prepare(this.q).all(...this.args) }; }
    async run() { return { success: true, meta: { changes: Number(sqlite.prepare(this.q).run(...this.args).changes) } }; }
  }
  const db = {
    prepare: q => new Statement(q),
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const result = statements.map(s => ({ success: true,
          meta: { changes: Number(sqlite.prepare(s.q).run(...s.args).changes) } }));
        sqlite.exec('COMMIT'); return result;
      } catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    }
  };
  const old = new Date(Date.now() - 60000).toISOString();
  const product = {id:'cobe-11111111-1111-1111-1111-111111111111-blue',sku:'AUD-BL',parentSku:'AUD',
    name:'Audit',color:'Blue',updatedAt:old,imageUrl:'/old.jpg',imageUpdatedAt:old,
    variants:[{skuVariant:'AUD-BL-S',size:'S',color:'Blue',stock:0},{skuVariant:'AUD-BL-M',size:'M',color:'Blue',stock:5}]};
  let kvProducts = [product]; let failKv = false;
  const env = { STAFF_DB:db, INVENTORY_KV:{get:async()=>kvProducts,put:async(k,v)=>{
    if(failKv)throw new Error('Synthetic KV outage'); if(k==='products')kvProducts=JSON.parse(v);
  }}, ASSETS:{fetch:async()=>new Response('[]')} };
  setCachedProducts([product]);
  for (const [id,role] of [['admin','admin'],['staff','staff'],['other','staff']]) {
    sqlite.prepare(`INSERT INTO staff_users(id,username,display_name,password_hash,role,status,
      must_change_password,created_at,updated_at) VALUES(?,?,?,?,?,'active',0,?,?)`)
      .run(id,'audit_'+id,id,hash,role,old,old);
  }
  const workerToken = 'synthetic-worker-token';
  sqlite.prepare(`INSERT INTO reconciliation_workers(id,name,token_hash,status,created_at)
    VALUES('worker','Audit',?,'active',?)`).run(await sha256Hex(workerToken),old);
  const workerHeaders = {'x-worker-token':workerToken};
  async function call(route, body, session, params={}, headers={}) {
    const h={'content-type':'application/json','user-agent':'Mozilla/5.0','cf-connecting-ip':crypto.randomUUID(),...headers};
    if(session) {h.cookie=session.cookie;h['x-csrf-token']=session.csrf;}
    const method=body===undefined?'GET':'POST';
    const response=await route['onRequest'+(method==='GET'?'Get':'Post')]({env,params,
      request:new Request('https://audit.invalid/api/test',{method,headers:h,...(body===undefined?{}:{body:JSON.stringify(body)})})});
    return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  async function signIn(name='staff') {
    const r=await call(login,{username:'audit_'+name,password});
    assert.equal(r.status,200);return {cookie:r.cookie,csrf:r.data.csrfToken};
  }
  const admin=await signIn('admin'),staff=await signIn();
  async function report(type='size_quantities', extra={}) {
    const payload=type==='available_sizes'?{availableVariantSkus:['AUD-BL-S']}:
      type==='total_quantity'?{totalQty:5}:{items:[{skuVariant:'AUD-BL-S',countedQty:0}]};
    const body={productId:product.id,productSku:product.sku,countedAt:old,reportType:type,...payload,...extra};
    const r=await call(createReport,body,staff,{}, {'x-idempotency-key':crypto.randomUUID()});
    assert.equal(r.status,201,JSON.stringify(r.data));return r.data.report;
  }
  async function approved(type) {
    const r=await report(type);
    assert.equal((await call(review,{action:'awaiting_misa_check',expectedRevision:1},admin,{id:r.id})).status,200);
    return r;
  }
  const enqueue=(r,key=crypto.randomUUID())=>call(reconcile,{expectedRevision:1,adminConfirmedMisa:true,
    misaUpdatedAt:new Date().toISOString()},admin,{id:r.id},{'x-idempotency-key':key});
  async function claimed(r) {assert.equal((await enqueue(r)).status,202);
    const c=await call(claim,{},null,{},workerHeaders);assert.ok(c.data.job);return c.data.job;}
  function source(quantities={'AUD-BL-S':0,'AUD-BL-M':5}) {
    const time=new Date(Date.now()+1).toISOString();return {ok:true,branchId,skuQuantities:quantities,
      readStartedAt:time,readFinishedAt:time,duplicateSkus:[]};
  }
  const prepare=(j,s=source())=>call(complete,{success:true,phase:'prepare',leaseToken:j.leaseToken,
    misaReadResult:s},null,{jobId:j.id},workerHeaders);
  const finish=j=>call(complete,{success:true,phase:'finalize',leaseToken:j.leaseToken,
    localPublishedAt:new Date().toISOString()},null,{jobId:j.id},workerHeaders);
  return {sqlite,db,env,product,call,signIn,admin,staff,report,approved,enqueue,claimed,source,prepare,finish,
    workerHeaders,context:{env},failKv:()=>{failKv=true;},
    synchronize(match){let n=0,release;const p=new Promise(r=>release=r);
      barrier={match,wait:async()=>{if(++n===2)release();await p;}};},clearBarrier(){barrier=null;}};
}

test('report views separate open, reconciled and rejected before filtering and pagination',async()=>{
  const f=await fixture(), reports=[];
  for(let i=0;i<7;i++) reports.push(await f.report());
  const set=(i,status,rec='none')=>f.sqlite.prepare('UPDATE stock_reports SET status=?,reconciliation_status=? WHERE id=?').run(status,rec,reports[i].id);
  set(1,'needs_recheck'); set(2,'awaiting_misa_check'); set(3,'awaiting_misa_check','mismatched');
  set(4,'awaiting_misa_check','insufficient_data'); set(5,'awaiting_misa_check','reconciled'); set(6,'rejected');
  const list=query=>({onRequestGet:ctx=>reportList.onRequestGet({...ctx,
    request:new Request('https://audit.invalid/api/admin/stock-reports?'+query,{headers:ctx.request.headers})})});
  const get=query=>f.call(list(query),undefined,f.admin);
  const open=await get('view=open&limit=2');
  assert.equal(open.status,200); assert.equal(open.data.total,5); assert.equal(open.data.totalPages,3);
  assert.equal(open.data.items.length,2);
  assert.ok(open.data.items.every(r=>r.status!=='rejected'&&r.reconciliationStatus!=='reconciled'));
  const next=await get('view=open&limit=2&page=2');
  assert.ok(next.data.items.every(r=>!open.data.items.some(x=>x.id===r.id)));
  const completed=await get('view=completed'), rejected=await get('view=rejected');
  assert.deepEqual(completed.data.items.map(r=>r.id),[reports[5].id]);
  assert.deepEqual(rejected.data.items.map(r=>r.id),[reports[6].id]);
  assert.equal((await get('view=all')).data.total,7);
  assert.equal((await get('view=open&status=awaiting_misa_check')).data.total,3);
  assert.equal((await get('view=open&q='+reports[5].reportCode)).data.total,0);
  assert.equal((await get('view=completed&q='+reports[5].reportCode)).data.total,1);
  assert.equal((await f.enqueue(reports[5])).data.code,'REPORT_ALREADY_COMPLETED');
  assert.equal((await get('view=invalid')).status,400);
  assert.equal((await f.call(list('view=completed'),undefined,f.staff)).status,403);
  set(5,'awaiting_misa_check','mismatched');
  assert.equal((await get('view=completed')).data.total,0); assert.equal((await get('view=open')).data.total,6);
});

test('role changes require admin and CSRF, revoke sessions and record history',async()=>{
  const f=await fixture();
  assert.equal((await f.call(roles,{role:'admin'},null,{id:'staff'})).status,401);
  assert.equal((await f.call(roles,{role:'admin'},f.staff,{id:'other'})).status,403);
  assert.equal((await f.call(roles,{role:'admin'},{...f.admin,csrf:'wrong'},{id:'staff'})).status,403);
  assert.equal((await f.call(roles,{role:'owner'},f.admin,{id:'staff'})).status,400);
  assert.equal((await f.call(roles,{role:'staff'},f.admin,{id:'admin'})).status,400);
  assert.equal((await f.call(roles,{role:'admin'},f.admin,{id:'missing'})).status,404);
  assert.equal((await f.call(roles,{role:'admin'},f.admin,{id:'staff'})).status,200);
  assert.equal((await f.call(users,undefined,f.staff)).status,401);
  const promoted=await f.signIn();
  assert.equal((await f.call(users,undefined,promoted)).status,200);
  assert.equal((await f.call(roles,{role:'staff'},f.admin,{id:'staff'})).status,200);
  assert.equal((await f.call(users,undefined,promoted)).status,401);
  assert.equal((await f.call(users,undefined,await f.signIn())).status,403);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM staff_audit_logs WHERE action='change_role'").get().n,2);
});

test('concurrent administrators cannot demote each other using revoked privileges',async()=>{
  const f=await fixture();
  assert.equal((await f.call(roles,{role:'admin'},f.admin,{id:'staff'})).status,200);
  const second=await f.signIn();
  f.synchronize('SELECT * FROM staff_users WHERE id');
  const results=await Promise.all([
    f.call(roles,{role:'staff'},f.admin,{id:'staff'}),
    f.call(roles,{role:'staff'},second,{id:'admin'})
  ]); f.clearBarrier();
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM staff_users WHERE role='admin' AND status='active'").get().n,1);
});

test('role and session changes roll back if the audit log cannot be written',async()=>{
  const f=await fixture();
  f.sqlite.exec("CREATE TRIGGER fail_role_audit BEFORE INSERT ON staff_audit_logs WHEN NEW.action='change_role' BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END");
  assert.equal((await f.call(roles,{role:'admin'},f.admin,{id:'staff'})).status,500);
  assert.equal(f.sqlite.prepare("SELECT role FROM staff_users WHERE id='staff'").get().role,'staff');
  assert.equal((await f.call(createReport,{},f.staff)).status,400);
});

test('staff auth, three report types and ownership remain enforced',async()=>{
  const f=await fixture();
  assert.equal((await f.call(users,{username:'forbidden',displayName:'No',temporaryPassword:password},f.staff)).status,403);
  for(const type of ['available_sizes','size_quantities','total_quantity']) {
    const r=await f.report(type);
    assert.equal((await f.call(detail,undefined,await f.signIn('other'),{id:r.id})).status,403);
  }
  assert.equal((await f.call(status,{status:'disabled'},f.admin,{id:'staff'})).status,200);
  assert.equal((await f.call(createReport,{},f.staff)).status,401);
});

test('first login must change password; CSRF and temporary session restrictions',async()=>{
  const f=await fixture();
  const u=await f.call(users,{username:'audit_new',displayName:'New',temporaryPassword:password},f.admin);
  assert.equal(u.status,201);
  const l=await f.call(login,{username:'audit_new',password});const s={cookie:l.cookie,csrf:l.data.csrfToken};
  assert.equal((await f.call(createReport,{},s)).data.code,'MUST_CHANGE_PASSWORD');
  assert.equal((await f.call(change,{currentPassword:password,newPassword:password+'-new',confirmPassword:password+'-new'},s,{}, {'origin':'https://other.invalid'})).status,403);
  assert.equal((await f.call(change,{currentPassword:password,newPassword:password+'-new',confirmPassword:password+'-new'},s)).status,200);
});

test('concurrent admin requests create only one active job',async()=>{
  const f=await fixture(),r=await f.approved();
  f.synchronize('SELECT id, job_code, status FROM reconciliation_jobs');
  const result=await Promise.all([f.enqueue(r),f.enqueue(r)]);f.clearBarrier();
  assert.deepEqual(result.map(x=>x.status).sort(),[202,409]);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM reconciliation_jobs WHERE status IN ('queued','running')").get().n,1);
});

test('prepare cannot finalize; concurrent acknowledgements produce exactly one result',async()=>{
  const f=await fixture(),r=await f.approved(),j=await f.claimed(r);
  assert.equal((await f.finish(j)).status,409);
  assert.equal((await f.prepare(j)).status,200);
  assert.equal(f.sqlite.prepare('SELECT reconciliation_status FROM stock_reports WHERE id=?').get(r.id).reconciliation_status,'none');
  f.synchronize('SELECT * FROM stock_reports WHERE id');
  const done=await Promise.all([f.finish(j),f.finish(j)]);f.clearBarrier();
  assert.ok(done.some(x=>x.status===200));
  assert.equal(f.sqlite.prepare('SELECT count(*) n FROM stock_report_reconciliations WHERE job_id=?').get(j.id).n,1);
  assert.equal((await f.finish(j)).status,200);
});

test('expired lease or changed report cannot publish inventory',async()=>{
  for(const changeState of ['lease','revision']) {
    const f=await fixture(),r=await f.approved(),j=await f.claimed(r);
    if(changeState==='lease')f.sqlite.prepare("UPDATE reconciliation_jobs SET lease_expires_at='2000-01-01T00:00:00.000Z' WHERE id=?").run(j.id);
    else f.sqlite.prepare('UPDATE stock_reports SET current_revision=2 WHERE id=?').run(r.id);
    assert.equal((await f.prepare(j)).status,409);
    assert.equal(f.sqlite.prepare('SELECT count(*) n FROM inventory_products').get().n,0);
  }
});

test('KV outage never completes matching or mismatching reports; missing KV fails closed',async()=>{
  for(const qty of [0,9]) {
    const f=await fixture(),r=await f.approved(),j=await f.claimed(r);f.failKv();
    assert.equal((await f.prepare(j,f.source({'AUD-BL-S':qty}))).status,503);
    assert.equal(f.sqlite.prepare('SELECT status FROM reconciliation_jobs WHERE id=?').get(j.id).status,'failed');
    assert.equal(f.sqlite.prepare('SELECT reconciliation_status FROM stock_reports WHERE id=?').get(r.id).reconciliation_status,'none');
  }
  const f=await fixture();delete f.env.INVENTORY_KV;
  const result=await f.call(publish,{updatedProducts:[f.product]},null,{},f.workerHeaders);
  assert.equal(result.status,503);
});

test('stale cloud publications and image updates cannot overwrite newer stock',async()=>{
  const f=await fixture();
  const newer={...f.product,updatedAt:'2030-01-01T00:00:00.000Z',stockReadStartedAt:'2030-01-01T00:00:00.000Z',
    variants:f.product.variants.map(v=>({...v,stock:99}))};
  await persistProduct(f.context,newer,f.product);
  await persistProduct(f.context,{...f.product,imageUrl:'/new.jpg',imageUpdatedAt:'2031-01-01T00:00:00.000Z'},f.product,{kind:'image'});
  await persistProduct(f.context,f.product,f.product);
  const p=(await getProductsData(f.context))[0];assert.equal(p.variants[0].stock,99);assert.equal(p.imageUrl,'/new.jpg');
  // A KV projection arriving late also cannot override the D1 authority.
  f.env.INVENTORY_KV.get=async()=>[f.product];setCachedProducts([f.product]);
  assert.equal((await getProductsData(f.context))[0].variants[0].stock,99);
});

test('stock merge protects a new image when a late full snapshot arrives',()=>{
  const current={sku:'X',updatedAt:'2026-01-02',imageUrl:'/new',imageUpdatedAt:'2026-01-03',variants:[{stock:9}]};
  const incoming={sku:'X',updatedAt:'2026-01-04',imageUrl:'/old',imageUpdatedAt:'2026-01-01',variants:[{stock:10}]};
  const merged=mergeProduct(current,incoming);assert.equal(merged.imageUrl,'/new');assert.equal(merged.variants[0].stock,10);
});

test('empty, whitespace, boolean and null MISA quantities are unknown; negative and zero stay exact',async()=>{
  const raw=['',' ',null,false,undefined,-2,0,'0'];
  const result=await worker.readMisaStockForTarget({parentId:'p',branchId,token:'synthetic',fetchFn:async()=>new Response(JSON.stringify({Success:true,Data:raw.map((n,i)=>({SKUCode:'X'+i,InstockQuantity:n}))}))});
  for(let i=0;i<5;i++)assert.equal(Object.hasOwn(result.skuQuantities,'X'+i),false);
  assert.equal(result.skuQuantities.X5,-2);assert.equal(result.skuQuantities.X6,0);assert.equal(result.skuQuantities.X7,0);
});

test('duplicate presence SKU and changed total membership cannot match',()=>{
  const presence={report_type:'available_sizes',branch_id:branchId,payload:{availableVariants:[{skuVariant:'X'}]},snapshot:{}};
  assert.equal(evaluateReconciliation(presence,{ok:true,branchId,skuQuantities:{X:1},duplicateSkus:['X']}).outcome,'insufficient_data');
  const total={report_type:'total_quantity',branch_id:branchId,payload:{totalQty:1},snapshot:{variants:[{skuVariant:'X'}]}};
  assert.equal(evaluateReconciliation(total,{ok:true,branchId,skuQuantities:{X:1,Y:2},currentVariantSkus:['X','Y']}).outcome,'insufficient_data');
});

test('local stock refuses stale source and preserves a newer image',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cobe-stock-test-'));
  try {
    const file=path.join(dir,'products.json'),pub=path.join(dir,'public.json');
    const p={id:'test',sku:'X',updatedAt:'2030-01-01',imageUrl:'/new',variants:[{skuVariant:'X-S',stock:99}]};
    fs.writeFileSync(file,JSON.stringify([p]));
    const updated=await worker.applyMisaStockToLocalProducts({targetSku:'X',skuQuantities:{'X-S':1},readFinishedAt:'2026-01-01',productsFile:file,publicProductsFile:pub});
    assert.equal(updated.length,0);assert.equal(JSON.parse(fs.readFileSync(file))[0].variants[0].stock,99);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test('review, history and audit roll back together; mismatch recheck records true previous status',async()=>{
  const f=await fixture(),r=await f.approved(),j=await f.claimed(r);
  assert.equal((await f.prepare(j,f.source({'AUD-BL-S':3}))).status,200);
  assert.equal((await f.finish(j)).data.outcome,'mismatched');
  f.sqlite.exec(`CREATE TRIGGER simulate_history_failure BEFORE INSERT ON stock_report_reviews BEGIN SELECT RAISE(ABORT,'synthetic history failure'); END;`);
  await assert.rejects(()=>f.call(review,{action:'needs_recheck',reason:'Count again',expectedRevision:1},f.admin,{id:r.id}));
  assert.equal(f.sqlite.prepare('SELECT status FROM stock_reports WHERE id=?').get(r.id).status,'awaiting_misa_check');
  f.sqlite.exec('DROP TRIGGER simulate_history_failure');
  assert.equal((await f.call(review,{action:'needs_recheck',reason:'Count again',expectedRevision:1},f.admin,{id:r.id})).status,200);
  const previous=f.sqlite.prepare("SELECT previous_status FROM stock_report_reviews WHERE report_id=? AND action='needs_recheck'").get(r.id);
  assert.equal(previous.previous_status,'awaiting_misa_check');
  const resend=await f.call(resubmit,{reportType:'available_sizes',availableVariantSkus:['AUD-BL-S'],countedAt:new Date().toISOString()},f.staff,{id:r.id},{'x-idempotency-key':'resubmit'});
  assert.equal(resend.status,200);assert.equal(resend.data.report.currentRevision,2);
  assert.equal(resend.data.report.reconciliationOutcome,null);
});

test('worker completes cloud prepare, local save and idempotent final acknowledgement',async()=>{
  const f=await fixture(),r=await f.approved();assert.equal((await f.enqueue(r)).status,202);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cobe-worker-test-'));
  try {
    const file=path.join(dir,'products.json'),pub=path.join(dir,'public.json');
    fs.writeFileSync(file,JSON.stringify([f.product]));let finalCalls=0;let genericPublishCalls=0;
    const fetchFn=async(url,options={})=>{
      if(url.includes('.mshopkeeper.vn/')) {
        assert.equal(options.method,'GET');
        return new Response(JSON.stringify({Success:true,Data:[{SKUCode:'AUD-BL-S',InstockQuantity:0},{SKUCode:'AUD-BL-M',InstockQuantity:-2}]}));
      }
      let route,params={};
      if(url.endsWith('/claim'))route=claim;
      else if(url.endsWith('/complete')) {route=complete;params.jobId=url.split('/').at(-2);}
      else {genericPublishCalls++;throw new Error('Unexpected generic publication');}
      const response=await route.onRequestPost({env:f.env,params,request:new Request(url,options)});
      if(JSON.parse(options.body).phase==='finalize' && ++finalCalls===1) throw new Error('Synthetic lost response after commit');
      return response;
    };
    const result=await worker.processOneJobCycle({authServiceUrl:'https://audit.invalid',workerToken:'synthetic-worker-token',
      misaToken:'synthetic',fetchFn,productsFile:file,publicProductsFile:pub,configFile:path.join(dir,'absent.json')});
    assert.equal(result.ok,true,JSON.stringify(result));assert.equal(finalCalls,2);assert.equal(genericPublishCalls,0);
    const p=JSON.parse(fs.readFileSync(file))[0];assert.equal(p.variants[1].stock,-2);assert.equal(p.imageUrl,'/old.jpg');
    assert.equal(f.sqlite.prepare('SELECT reconciliation_status FROM stock_reports WHERE id=?').get(r.id).reconciliation_status,'reconciled');
    assert.equal(f.sqlite.prepare('SELECT count(*) n FROM stock_report_reconciliations').get().n,1);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test('worker rejected by cloud never writes local stock',async()=>{
  const f=await fixture(),r=await f.approved();assert.equal((await f.enqueue(r)).status,202);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cobe-worker-rejected-'));
  try {
    const file=path.join(dir,'products.json');fs.writeFileSync(file,JSON.stringify([f.product]));const before=fs.readFileSync(file,'utf8');
    const fetchFn=async(url,options={})=>{
      if(url.includes('.mshopkeeper.vn/'))return new Response(JSON.stringify({Success:true,Data:[{SKUCode:'AUD-BL-S',InstockQuantity:9}]}));
      if(url.endsWith('/claim'))return claim.onRequestPost({env:f.env,params:{},request:new Request(url,options)});
      const body=JSON.parse(options.body);
      if(body.phase==='prepare')return new Response(JSON.stringify({success:false,code:'LEASE_OR_REVISION_CONFLICT'}),{status:409});
      return new Response(JSON.stringify({success:false}),{status:409});
    };
    const result=await worker.processOneJobCycle({authServiceUrl:'https://audit.invalid',workerToken:'synthetic-worker-token',
      misaToken:'synthetic',fetchFn,productsFile:file,publicProductsFile:path.join(dir,'public.json'),configFile:path.join(dir,'absent.json')});
    assert.equal(result.ok,false);assert.equal(fs.readFileSync(file,'utf8'),before);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test('failed history insert on resubmit leaves prior revision intact',async()=>{
  const f=await fixture(),r=await f.report();
  assert.equal((await f.call(review,{action:'needs_recheck',reason:'Count again',expectedRevision:1},f.admin,{id:r.id})).status,200);
  f.sqlite.exec(`CREATE TRIGGER simulate_revision_failure BEFORE INSERT ON stock_report_revisions BEGIN SELECT RAISE(ABORT,'synthetic revision failure'); END;`);
  await assert.rejects(()=>f.call(resubmit,{reportType:'total_quantity',totalQty:9,countedAt:new Date().toISOString()},f.staff,{id:r.id},{'x-idempotency-key':'resubmit-fail'}));
  const row=f.sqlite.prepare('SELECT status,current_revision FROM stock_reports WHERE id=?').get(r.id);
  assert.equal(row.status,'needs_recheck');assert.equal(row.current_revision,1);
});

test('public lookup stays anonymous, bounded and bot-filtered; commercial endpoint still requires HMAC',async()=>{
  const f=await fixture();
  const publicApi=await import('../functions/api/products.js');
  const commercial=await import('../functions/api/v1/products.js');
  const context=(url,headers={})=>({env:f.env,request:new Request(url,{headers:{'user-agent':'Mozilla/5.0','cf-connecting-ip':crypto.randomUUID(),...headers}})});
  const publicResult=await publicApi.onRequestGet(context('https://audit.invalid/api/products?limit=99999'));
  const publicData=await publicResult.json();assert.equal(publicResult.status,200);assert.ok(publicData.limit<=100);
  assert.equal((await publicApi.onRequestGet(context('https://audit.invalid/api/products',{'user-agent':'curl/8.0'}))).status,403);
  assert.equal((await commercial.onRequestGet(context('https://audit.invalid/api/v1/products'))).status,401);
});

test('MISA HTTP200 business error and exhausted lease cannot publish',async()=>{
  const source=await worker.readMisaStockForTarget({parentId:'p',branchId,token:'synthetic',fetchFn:async()=>new Response(JSON.stringify({Success:false,Data:[{SKUCode:'X',InstockQuantity:5}]}))});
  assert.equal(source.ok,false);
  const f=await fixture(),r=await f.approved(),j=await f.claimed(r);
  f.sqlite.prepare("UPDATE reconciliation_jobs SET lease_expires_at='2000-01-01T00:00:00.000Z',attempt_count=max_attempts WHERE id=?").run(j.id);
  await f.call(claim,{},null,{},f.workerHeaders);
  assert.equal(f.sqlite.prepare('SELECT status FROM reconciliation_jobs WHERE id=?').get(j.id).status,'expired');
  assert.equal((await f.prepare(j)).status,409);
});

test('bulk catalog sync uses the same atomic stock/image rules as reconciliation',async()=>{
  const f=await fixture();
  const bulk=Array.from({length:501},(_,i)=>({...f.product,id:'bulk-'+i,sku:'BULK-'+i,
    variants:[{skuVariant:'BULK-'+i+'-S',size:'S',stock:i}]}));
  const response=await f.call(publish,{updatedProducts:bulk},null,{},f.workerHeaders);
  assert.equal(response.status,200,JSON.stringify(response.data));
  assert.equal(f.sqlite.prepare('SELECT count(*) n FROM inventory_products').get().n,501);
  const first=bulk[0],fresh={...first,updatedAt:'2030-01-01',stockReadStartedAt:'2030-01-01',
    imageUrl:'/fresh.jpg',imageUpdatedAt:'2030-01-02',variants:[{skuVariant:'BULK-0-S',size:'S',stock:99}]};
  assert.equal((await f.call(publish,{updatedProducts:[fresh]},null,{},f.workerHeaders)).status,200);
  assert.equal((await f.call(publish,{updatedProducts:[first]},null,{},f.workerHeaders)).status,200);
  const p=(await getProductsData(f.context)).find(p=>p.sku==='BULK-0');
  assert.equal(p.variants[0].stock,99);assert.equal(p.imageUrl,'/fresh.jpg');
  const image={...first,imageUrl:'/image-only.jpg',imageUpdatedAt:'2031-01-01'};
  assert.equal((await f.call(publish,{updatedProducts:[image],updateKind:'image'},null,{},f.workerHeaders)).status,200);
  const updated=(await getProductsData(f.context)).find(p=>p.sku==='BULK-0');
  assert.equal(updated.imageUrl,'/image-only.jpg');assert.equal(updated.variants[0].stock,99);
});
