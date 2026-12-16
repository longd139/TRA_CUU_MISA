const { stockTime } = require('../shared/inventory-merge.cjs');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const PUBLIC_PRODUCTS_FILE = path.join(__dirname, '..', 'public', 'data', 'products.json');
const CONFIG_FILE = path.join(DATA_DIR, 'sync-config.json');

const GUID_REGEX = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/i;

let localStockWriteLock = Promise.resolve();
let workerLoopTimer = null;
let workerBusy = false;

function extractGuid(str) {
  if (!str) return null;
  const m = String(str).match(GUID_REGEX);
  return m ? m[0].toLowerCase() : null;
}

function readConfigSafe(configFile = CONFIG_FILE) {
  try {
    if (fs.existsSync(configFile)) {
      return JSON.parse(fs.readFileSync(configFile, 'utf-8'));
    }
  } catch (e) {}
  return {};
}

/**
 * Read-only MISA stock lookup for a single parent item & branch.
 * Never writes or creates inventory check documents on MISA.
 */
async function readMisaStockForTarget({ parentId, branchId, token, fetchFn = fetch, timeoutMs = 15000 }) {
  const readStartedAt = new Date().toISOString();

  if (!token) {
    return {
      ok: false,
      retryable: false,
      errorCode: 'TOKEN_EXPIRED',
      errorMessage: 'Chưa có Access Token MShopKeeper tại máy shop. Vui lòng mở MShopKeeper để lấy token.',
      readStartedAt,
      readFinishedAt: new Date().toISOString()
    };
  }

  if (!parentId) {
    return {
      ok: false,
      retryable: false,
      errorCode: 'MISSING_PARENT_ID',
      errorMessage: 'Không xác định được InventoryItemID cha để đọc tồn từ MISA.',
      readStartedAt,
      readFinishedAt: new Date().toISOString()
    };
  }

  const nowVn = new Date(Date.now() + 7 * 3600 * 1000);
  const today = nowVn.toISOString().split('T')[0];
  const url = `https://cobedenim.mshopkeeper.vn/backendg2/api/instocks/detail?_dc=${Date.now()}&fromDate=${today}T00:00:00&toDate=${today}T23:59:59&branchID=${branchId}&stockID=00000000-0000-0000-0000-000000000000&inventoryItemID=${parentId}&showOrderedQuantity=false&UnitID=00000000-0000-0000-0000-000000000000&lotID=&expiryDate=&isShowAllDetail=true`;

  const reqHeaders = {
    'accept': 'application/json',
    'authorization': `Bearer ${token}`,
    'companycode': 'cobedenim',
    'x-misa-branchid': branchId,
    'x-misa-language': 'vi-VN'
  };

  try {
    const res = await fetchFn(url, {
      method: 'GET',
      headers: reqHeaders,
      signal: AbortSignal.timeout(timeoutMs)
    });

    if (res.status === 401) {
      return {
        ok: false,
        retryable: false,
        errorCode: 'TOKEN_EXPIRED',
        errorMessage: 'Token MShopKeeper đã hết hạn. Vui lòng mở/đăng nhập lại cobedenim.mshopkeeper.vn tại máy shop.',
        readStartedAt,
        readFinishedAt: new Date().toISOString()
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        retryable: true,
        errorCode: `MISA_HTTP_${res.status}`,
        errorMessage: `MShopKeeper trả về lỗi HTTP ${res.status}.`,
        readStartedAt,
        readFinishedAt: new Date().toISOString()
      };
    }

    const json = await res.json().catch(() => null);
    if (!json || json.Success === false || json.success === false || !Array.isArray(json.Data) || json.Data.length === 0) {
      return {
        ok: false,
        retryable: true,
        errorCode: 'MISA_INVALID_PAYLOAD',
        errorMessage: (json && (json.Message || json.ErrorMessage)) || 'MShopKeeper trả về dữ liệu không hợp lệ hoặc báo lỗi nghiệp vụ.',
        readStartedAt,
        readFinishedAt: new Date().toISOString()
      };
    }

    const skuQuantities = {};
    const duplicateSkus = [];
    const foundSkus = [];
    const seenSkus = new Set();

    for (const row of json.Data) {
      const sku = String((row && row.SKUCode) || '').trim().toUpperCase();
      if (!sku) continue;
      if (seenSkus.has(sku)) {
        if (!duplicateSkus.includes(sku)) duplicateSkus.push(sku);
        delete skuQuantities[sku];
        continue;
      }
      seenSkus.add(sku);
      const rawQty = row.InstockQuantity;
      const qty = (typeof rawQty === 'number' || (typeof rawQty === 'string' && rawQty.trim() !== '')) ? Number(rawQty) : NaN;
      if (rawQty === null || rawQty === undefined || !Number.isFinite(qty)) {
        continue;
      }
      // Preserve exact number including negative quantities!
      skuQuantities[sku] = qty;
      foundSkus.push(sku);
    }

    return {
      ok: true,
      branchId,
      unitId: '00000000-0000-0000-0000-000000000000',
      stockId: '00000000-0000-0000-0000-000000000000',
      readStartedAt,
      readFinishedAt: new Date().toISOString(),
      skuQuantities,
      foundSkus: foundSkus.filter(sku => !duplicateSkus.includes(sku)),
      missingSkus: [],
      duplicateSkus
    };
  } catch (err) {
    const isTimeout = err && err.name === 'TimeoutError';
    return {
      ok: false,
      retryable: true,
      errorCode: isTimeout ? 'MISA_TIMEOUT' : 'MISA_NETWORK_ERROR',
      errorMessage: isTimeout ? 'Hết thời gian chờ kết nối MShopKeeper.' : `Lỗi kết nối MShopKeeper: ${err.message}`,
      readStartedAt,
      readFinishedAt: new Date().toISOString()
    };
  }
}

/**
 * Safely merge updated MISA stock into latest products.json on disk.
 * Preserves image fields and never overwrites unrelated products or missing SKUs with 0.
 */
async function applyMisaStockToLocalProducts({
  targetProductId,
  targetSku,
  skuQuantities,
  readStartedAt,
  readFinishedAt,
  leaseExpiresAt,
  productsFile = PRODUCTS_FILE,
  publicProductsFile = PUBLIC_PRODUCTS_FILE
}) {
  const run = async () => {
    if (leaseExpiresAt && Date.now() >= Date.parse(leaseExpiresAt)) return [];
    if (!fs.existsSync(productsFile)) return [];
    const products = JSON.parse(fs.readFileSync(productsFile, 'utf-8'));
    const updatedCards = [];
    const targetSkuUpper = String(targetSku || '').trim().toUpperCase();

    const nextProducts = products.map(p => {
      const isMatch =
        (targetProductId && String(p.id || '') === String(targetProductId)) ||
        (targetSkuUpper && String(p.sku || '').trim().toUpperCase() === targetSkuUpper);

      if (!isMatch) return p;
      const sourceTime = Date.parse(readStartedAt || readFinishedAt || '');
      if (!Number.isFinite(sourceTime) || sourceTime < stockTime(p)) return p;
      if (!(p.variants || []).some(v => {
        const qty = skuQuantities[String(v.skuVariant || '').trim().toUpperCase()];
        return typeof qty === 'number' && Number.isFinite(qty);
      })) return p;

      const updatedVariants = (p.variants || []).map(v => {
        const vSku = String(v.skuVariant || '').trim().toUpperCase();
        if (vSku && typeof skuQuantities[vSku] === 'number' && Number.isFinite(skuQuantities[vSku])) {
          return { ...v, stock: skuQuantities[vSku] };
        }
        return v;
      });

      const totalStock = updatedVariants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
      const updated = {
        ...p,
        variants: updatedVariants,
        totalStock,
        status: totalStock > 0 ? 'in_stock' : 'out_of_stock',
        stockReadStartedAt: readStartedAt || readFinishedAt,
        updatedAt: readFinishedAt || new Date().toISOString()
      };
      updatedCards.push(updated);
      return updated;
    });

    if (updatedCards.length > 0) {
      const serialized = JSON.stringify(nextProducts, null, 2);
      fs.writeFileSync(productsFile, serialized, 'utf-8');
      if (publicProductsFile) {
        const dir = path.dirname(publicProductsFile);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(publicProductsFile, serialized, 'utf-8');
      }
    }

    return updatedCards;
  };

  const next = localStockWriteLock.then(run, run);
  localStockWriteLock = next.catch(() => {});
  return next;
}

async function processOneJobCycle(options = {}) {
  const cfg = readConfigSafe(options.configFile);
  const authServiceUrl = String(
    options.authServiceUrl ||
    process.env.STAFF_AUTH_SERVICE_URL ||
    cfg.authServiceUrl ||
    cfg.cloudflareUrl ||
    ''
  ).trim().replace(/\/+$/, '');

  const workerToken = String(
    options.workerToken ||
    process.env.RECONCILIATION_WORKER_TOKEN ||
    cfg.workerToken ||
    ''
  ).trim();

  if (!authServiceUrl || !workerToken) {
    return { processed: false, reason: 'not_configured' };
  }

  const fetchFn = options.fetchFn || fetch;
  const misaToken = options.misaToken || cfg.cachedToken || process.env.MSHOPKEEPER_TOKEN || '';

  // 1. Claim job from centralized Edge queue
  const claimRes = await fetchFn(`${authServiceUrl}/api/worker/reconciliation-jobs/claim`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-worker-token': workerToken
    },
    body: '{}',
    signal: AbortSignal.timeout(10000)
  });

  if (!claimRes.ok) {
    return { processed: false, reason: `claim_http_${claimRes.status}` };
  }

  const claimJson = await claimRes.json().catch(() => ({}));
  if (!claimJson.success || !claimJson.job || !claimJson.report) {
    return { processed: false, reason: 'no_job' };
  }

  const { job, report } = claimJson;
  const parentId = extractGuid(report.productId);
  const branchId = report.branchId || cfg.branchId || '68d5c6a7-2ad8-44c8-b36c-58e095dd6ceb';

  // 2. Read fresh stock from MISA
  const misaReadResult = await readMisaStockForTarget({
    parentId,
    branchId,
    token: misaToken,
    fetchFn
  });

  if (!misaReadResult.ok) {
    await fetchFn(`${authServiceUrl}/api/worker/reconciliation-jobs/${encodeURIComponent(job.id)}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-token': workerToken
      },
      body: JSON.stringify({
        success: false,
        leaseToken: job.leaseToken,
        errorCode: misaReadResult.errorCode,
        errorMessage: misaReadResult.errorMessage,
        retryable: misaReadResult.retryable,
        sourceReadStartedAt: misaReadResult.readStartedAt,
        sourceReadFinishedAt: misaReadResult.readFinishedAt
      }),
      signal: AbortSignal.timeout(10000)
    });
    return { processed: true, jobId: job.id, ok: false, errorCode: misaReadResult.errorCode };
  }

  // Cloud fences lease/revision and persists fresh stock before local writes.
  const completeUrl = `${authServiceUrl}/api/worker/reconciliation-jobs/${encodeURIComponent(job.id)}/complete`;
  const headers = { 'Content-Type':'application/json', 'x-worker-token':workerToken };
  const prepareRes = await fetchFn(completeUrl, {method:'POST', headers,
    body:JSON.stringify({success:true,phase:'prepare',leaseToken:job.leaseToken,misaReadResult}),
    signal:AbortSignal.timeout(15000)});
  const prepared = await prepareRes.json().catch(()=>({}));
  if (!prepareRes.ok || !prepared.success || prepared.phase !== 'prepared') {
    if (prepareRes.status === 409) {
      await fetchFn(completeUrl,{method:'POST',headers,
        body:JSON.stringify({success:false,leaseToken:job.leaseToken,errorCode:'STOCK_SOURCE_CONFLICT',retryable:true}),
        signal:AbortSignal.timeout(10000)}).catch(()=>{});
    }
    return {processed:true,jobId:job.id,ok:false,errorCode:prepared.code || 'PREPARE_FAILED'};
  }
  let updatedCards;
  try {
    if (Date.now() >= Date.parse(job.leaseExpiresAt)) throw new Error('LEASE_EXPIRED');
    const cleanQuantities = {...misaReadResult.skuQuantities};
    for (const sku of misaReadResult.duplicateSkus || []) delete cleanQuantities[sku];
    updatedCards = await applyMisaStockToLocalProducts({targetProductId:report.productId,targetSku:report.productSku,
      skuQuantities:cleanQuantities,readStartedAt:misaReadResult.readStartedAt,
      readFinishedAt:misaReadResult.readFinishedAt,productsFile:options.productsFile,
      leaseExpiresAt:job.leaseExpiresAt,
      publicProductsFile:options.publicProductsFile});
    if (!updatedCards.length) throw new Error('LOCAL_STOCK_CONFLICT');
  } catch (e) {
    await fetchFn(completeUrl,{method:'POST',headers,
      body:JSON.stringify({success:false,leaseToken:job.leaseToken,errorCode:'LOCAL_PUBLISH_FAILED',retryable:true}),
      signal:AbortSignal.timeout(10000)});
    return {processed:true,jobId:job.id,ok:false,errorCode:'LOCAL_PUBLISH_FAILED'};
  }
  const payload = JSON.stringify({success:true,phase:'finalize',leaseToken:job.leaseToken,
    localPublishedAt:new Date().toISOString()});
  // Retry only the acknowledgement; a lost response must not create another result.
  for (let attempt=0;attempt<2;attempt++) {
    try {
      const res = await fetchFn(completeUrl,{method:'POST',headers,body:payload,signal:AbortSignal.timeout(10000)});
      const result = await res.json().catch(()=>({}));
      if (res.ok || res.status < 500) return {processed:true,jobId:job.id,ok:res.ok && result.success,
        completeStatus:res.status,result};
    } catch (e) { if (attempt === 1) return {processed:true,jobId:job.id,ok:false,errorCode:'ACK_FAILED'}; }
  }
  return {processed:true,jobId:job.id,ok:false,errorCode:'ACK_FAILED'};
}

function startReconciliationWorkerLoop(options = {}) {
  if (workerLoopTimer) return;
  const intervalMs = options.intervalMs || 5000;
  workerLoopTimer = setInterval(async () => {
    if (workerBusy) return;
    workerBusy = true;
    try {
      await processOneJobCycle(options);
    } catch (e) {
      // Silent retry on next poll tick
    } finally {
      workerBusy = false;
    }
  }, intervalMs);
}

function stopReconciliationWorkerLoop() {
  if (workerLoopTimer) {
    clearInterval(workerLoopTimer);
    workerLoopTimer = null;
  }
}

module.exports = {
  readMisaStockForTarget,
  applyMisaStockToLocalProducts,
  processOneJobCycle,
  startReconciliationWorkerLoop,
  stopReconciliationWorkerLoop
};
