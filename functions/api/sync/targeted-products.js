import { jsonResponse, getProductsData, setCachedProducts, deduplicateProducts } from '../../_utils.js';
import { persistProducts, projectInventory } from '../../_inventory.js';
import { authenticateWorkerRequest } from '../../_worker_auth.js';

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function authorizeSyncWrite(context) {
  const { request, env } = context;

  // 1. Dedicated Worker Bearer / x-worker-token (verified against D1 reconciliation_workers)
  const hasWorkerHeader = Boolean(request.headers.get('x-worker-token') || request.headers.get('authorization'));
  if (hasWorkerHeader) {
    const workerAuth = await authenticateWorkerRequest(context);
    if (workerAuth.ok) {
      return { ok: true, mode: 'worker', workerId: workerAuth.worker.id };
    }
    return { ok: false, response: workerAuth.response };
  }

  // 2. Optional shared sync secret (env.SYNC_SHARED_SECRET) for shop server forwarding
  const configuredSecret = String((env && env.SYNC_SHARED_SECRET) || '').trim();
  const providedSecret = String(request.headers.get('x-sync-secret') || '').trim();
  if (configuredSecret && providedSecret && constantTimeEqual(providedSecret, configuredSecret)) {
    return { ok: true, mode: 'shared_secret' };
  }

  return {
    ok: false,
    response: jsonResponse({
      success: false,
      code: 'SYNC_AUTH_REQUIRED',
      message: 'Yêu cầu xác thực worker hoặc sync secret để cập nhật dữ liệu kho.'
    }, 401)
  };
}

export async function onRequestPost(context) {
  const auth = await authorizeSyncWrite(context);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = await context.request.json().catch(() => ({}));
    const updatedProducts = body.updatedProducts;

    if (!Array.isArray(updatedProducts) || updatedProducts.length === 0) {
      return jsonResponse({
        success: false,
        message: 'Danh sách sản phẩm cập nhật trống hoặc không hợp lệ.'
      }, 400);
    }

    if (!context.env.STAFF_DB || !(context.env.INVENTORY_KV || context.env.PRODUCTS_KV)) {
      return jsonResponse({ success: false, code: 'INVENTORY_STORAGE_NOT_CONFIGURED',
        message: 'Thiếu D1 hoặc KV để lưu dữ liệu kho bền vững.' }, 503);
    }
    // Job publications must go through /complete, where lease/revision is fenced.
    if (body.jobId || body.leaseToken) {
      return jsonResponse({ success: false, code: 'USE_JOB_COMPLETION', message: 'Gửi dữ liệu qua endpoint hoàn tất job.' }, 409);
    }
    const currentProducts = await getProductsData(context);
    const kind = body.updateKind === 'image' ? 'image' : 'catalog';
    await persistProducts(context, deduplicateProducts(updatedProducts), currentProducts, kind);
    const merged = await projectInventory(context, currentProducts);
    setCachedProducts(merged);
    return jsonResponse({ success: true, updatedCount: updatedProducts.length,
      totalProducts: merged.length, updatedAt: new Date().toISOString() });
  } catch (err) {
    return jsonResponse({ success: false, code: 'INVENTORY_PUBLISH_FAILED',
      message: 'Không thể lưu hoặc xuất bản dữ liệu kho. Vui lòng thử lại.' }, 503);
  }
}
