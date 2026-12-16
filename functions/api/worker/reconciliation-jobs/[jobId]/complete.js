import { jsonResponse, getProductsData, setCachedProducts } from '../../../../_utils.js';
import { authenticateWorkerRequest } from '../../../../_worker_auth.js';
import { evaluateReconciliation } from '../../../../_reconciliation.js';
import { persistProduct, projectInventory } from '../../../../_inventory.js';
import { assertion, clearAssertion, isGuardConflict } from '../../../../_transactions.js';

function leaseGuard(job, workerId, token, stage, now) {
  return { predicate: `EXISTS (SELECT 1 FROM reconciliation_jobs j JOIN stock_reports r ON r.id = j.report_id
    WHERE j.id = ? AND j.status = 'running' AND j.worker_id = ? AND j.lease_token = ?
    AND j.lease_expires_at > ? AND j.lease_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    AND j.stage = ? AND r.status = 'awaiting_misa_check'
    AND r.current_revision = j.report_revision AND r.latest_job_id = j.id)`,
    params: [job.id, workerId, token, now, stage] };
}
function conflict() {
  return jsonResponse({success:false, code:'LEASE_OR_REVISION_CONFLICT',
    message:'Tác vụ đã hết quyền xử lý hoặc báo cáo đã thay đổi. Vui lòng đọc lại MISA.'},409);
}
function preparedResponse(job, prepared) {
  return jsonResponse({success:true, phase:'prepared', jobId:job.id,
    products:[prepared.product], cloudPublishedAt:job.cloud_published_at});
}

export async function onRequestPost(context) {
  const auth = await authenticateWorkerRequest(context);
  if (!auth.ok) return auth.response;
  const body = await context.request.json().catch(() => ({}));
  const jobId = String(context.params?.jobId || '');
  const token = String(body.leaseToken || '');
  const now = new Date().toISOString();
  const job = await auth.db.prepare('SELECT * FROM reconciliation_jobs WHERE id = ?').bind(jobId).first();
  if (!job) return jsonResponse({success:false,message:'Không tìm thấy job.'},404);
  // A lost final response can be retried without adding another result.
  if (token && job.worker_id === auth.worker.id && job.completion_token === token && job.reconciliation_id) {
    return jsonResponse({success:true, phase:'finalized', jobStatus:job.status, reconciliationId:job.reconciliation_id});
  }
  if (!token || job.status !== 'running' || job.worker_id !== auth.worker.id || job.lease_token !== token
    || !job.lease_expires_at || job.lease_expires_at <= now) return conflict();
  const report = await auth.db.prepare('SELECT * FROM stock_reports WHERE id = ?').bind(job.report_id).first();
  if (!report || report.status !== 'awaiting_misa_check' || Number(report.current_revision) !== Number(job.report_revision)
    || report.latest_job_id !== job.id) return conflict();

  if (!body.success) {
    const canRetry = Boolean(body.retryable) && body.errorCode !== 'TOKEN_EXPIRED'
      && Number(job.attempt_count) < Number(job.max_attempts);
    const guard = leaseGuard(job, auth.worker.id, token, job.stage, now);
    const res = await auth.db.prepare(`UPDATE reconciliation_jobs SET status = ?, stage = ?,
      worker_id = NULL, lease_token = NULL, lease_expires_at = NULL, prepared_result_json = NULL,
      error_code = ?, error_message = ?, updated_at = ?, finished_at = ? WHERE id = ? AND (${guard.predicate})`)
      .bind(canRetry ? 'queued' : 'failed', canRetry ? 'queued' : (body.errorCode === 'TOKEN_EXPIRED' ? 'auth_required' : 'failed'),
        String(body.errorCode || 'WORKER_FAILED').slice(0,64),
        'Không thể hoàn tất tác vụ tại máy shop. Kiểm tra kết nối và phiên MISA.', now,
        canRetry ? null : now, job.id, ...guard.params).run();
    if (res.meta?.changes !== 1) return conflict();
    return jsonResponse({success:true,jobStatus:canRetry?'queued':'failed'});
  }

  if (body.phase !== 'finalize') {
    if (!(context.env.INVENTORY_KV || context.env.PRODUCTS_KV)) {
      return jsonResponse({success:false,code:'INVENTORY_KV_NOT_CONFIGURED',message:'Chưa cấu hình KV.'},503);
    }
    if (job.stage === 'publishing_web' && job.prepared_result_json && job.cloud_published_at) {
      const prepared = JSON.parse(job.prepared_result_json);
      if (JSON.stringify(prepared.source) !== JSON.stringify(body.misaReadResult)) return conflict();
      return preparedResponse(job, prepared);
    }
    if (job.stage !== 'reading_misa') return conflict();
    const source = body.misaReadResult;
    const started = Date.parse(source?.readStartedAt || '');
    const finished = Date.parse(source?.readFinishedAt || '');
    if (!source?.ok || source.branchId !== report.branch_id || !Number.isFinite(started)
      || !Number.isFinite(finished) || started > finished || finished > Date.now() + 5000
      || started < Date.parse(job.created_at) || !source.skuQuantities
      || Object.keys(source.skuQuantities).length > 10000) {
      return jsonResponse({success:false,code:'INVALID_MISA_SOURCE',message:'Dữ liệu nguồn MISA không hợp lệ hoặc không đúng chi nhánh/thời điểm.'},422);
    }
    const products = await getProductsData(context);
    const product = products.find(p => String(p.id) === report.product_id && String(p.sku).toUpperCase() === report.product_sku.toUpperCase());
    if (!product) return jsonResponse({success:false,code:'PRODUCT_MAPPING_CHANGED',message:'Không còn xác định được đúng sản phẩm/màu.'},409);
    const duplicateSkus = new Set(source.duplicateSkus || []);
    const next = {...product, stockReadStartedAt:source.readStartedAt, updatedAt:source.readFinishedAt,
      variants:(product.variants || []).map(v => {
        const key = String(v.skuVariant || '').trim().toUpperCase();
        const qty = source.skuQuantities[key];
        return !duplicateSkus.has(key) && typeof qty === 'number' && Number.isFinite(qty)
          ? {...v, stock:qty} : v;
      })};
    next.totalStock = next.variants.reduce((sum,v)=>sum+(Number(v.stock)||0),0);
    next.status = next.totalStock > 0 ? 'in_stock':'out_of_stock';
    const evaluation = evaluateReconciliation(report, {...source,
      currentVariantSkus:(product.variants || []).map(v=>v.skuVariant)});
    const prepared = {source, product:next, evaluation};
    const guard = leaseGuard(job, auth.worker.id, token, 'reading_misa', new Date().toISOString());
    try {
      await persistProduct(context, next, product, {kind:'stock',rejectStale:true,guard,
        statements:[auth.db.prepare(`UPDATE reconciliation_jobs SET stage = 'publishing_web',
          prepared_result_json = ?, source_read_started_at = ?, source_read_finished_at = ?,
          publish_status = 'pending', updated_at = ? WHERE id = ?`)
          .bind(JSON.stringify(prepared),source.readStartedAt,source.readFinishedAt,now,job.id)]});
    } catch (e) {
      if (/CONFLICT|STALE_STOCK/.test(e.message)) return conflict();
      throw e;
    }
    try {
      const published = await projectInventory(context, products);
      setCachedProducts(published);
      const cloudAt = new Date().toISOString();
      const publishGuard = leaseGuard(job, auth.worker.id, token, 'publishing_web',cloudAt);
      const publishedRes = await auth.db.prepare(`UPDATE reconciliation_jobs SET cloud_published_at = ?,
        publish_status = 'published', updated_at = ? WHERE id = ? AND (${publishGuard.predicate})`)
        .bind(cloudAt,cloudAt,job.id,...publishGuard.params).run();
      if (publishedRes.meta?.changes !== 1) return conflict();
      return preparedResponse({...job,cloud_published_at:cloudAt},prepared);
    } catch (e) {
      const failedGuard = leaseGuard(job,auth.worker.id,token,'publishing_web',new Date().toISOString());
      await auth.db.prepare(`UPDATE reconciliation_jobs SET status = 'failed', stage = 'failed',
        publish_status = 'failed', error_code = 'CLOUD_PUBLISH_FAILED',
        error_message = 'Đã đọc MISA nhưng chưa xuất bản kho lên KV. Cần chạy lại và đọc mới MISA.',
        lease_token = NULL, updated_at = ?, finished_at = ? WHERE id = ? AND (${failedGuard.predicate})`)
        .bind(now,now,job.id,...failedGuard.params).run();
      return jsonResponse({success:false,code:'CLOUD_PUBLISH_FAILED',message:'Chưa xuất bản được dữ liệu kho.'},503);
    }
  }

  // Only server-persisted publication receipts can finalize a reconciliation.
  if (job.stage !== 'publishing_web' || job.publish_status !== 'published'
    || !job.cloud_published_at || !job.prepared_result_json || !body.localPublishedAt
    || !Number.isFinite(Date.parse(body.localPublishedAt))) return conflict();
  const prepared = JSON.parse(job.prepared_result_json);
  const evaluation = prepared.evaluation;
  const status = evaluation.outcome === 'matched' ? 'reconciled' : evaluation.outcome;
  const reconciliationId = crypto.randomUUID();
  const guardId = crypto.randomUUID();
  const guard = leaseGuard(job,auth.worker.id,token,'publishing_web',now);
  try {
    await auth.db.batch([
      assertion(auth.db,guardId,guard.predicate,guard.params),
      auth.db.prepare(`INSERT INTO stock_report_reconciliations (
        id, report_id, revision, job_id, worker_id, initiated_by_id, initiated_by_username,
        admin_confirmed_misa_at, misa_voucher_code, admin_note, source_read_started_at,
        source_read_finished_at, branch_id, outcome, conclusion_scope, summary_message,
        details_json, publish_status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'published',?)`)
        .bind(reconciliationId,report.id,job.report_revision,job.id,auth.worker.id,
          job.initiated_by_id,job.initiated_by_username,job.admin_confirmed_misa_at,
          job.misa_voucher_code,job.admin_note,prepared.source.readStartedAt,prepared.source.readFinishedAt,
          report.branch_id,evaluation.outcome,evaluation.conclusionScope,evaluation.summaryMessage,
          JSON.stringify(evaluation.details),now),
      auth.db.prepare(`UPDATE stock_reports SET reconciliation_status = ?, reconciliation_outcome = ?,
        reconciliation_scope = ?, last_reconciled_at = ?, staff_notified_unread = 1, updated_at = ? WHERE id = ?`)
        .bind(status,evaluation.outcome,evaluation.conclusionScope,now,now,report.id),
      auth.db.prepare(`UPDATE reconciliation_jobs SET status = 'succeeded', stage = 'completed',
        completion_token = ?, lease_token = NULL, lease_expires_at = NULL, local_published_at = ?,
        reconciliation_id = ?, source_snapshot_json = ?, updated_at = ?, finished_at = ? WHERE id = ?`)
        .bind(token,body.localPublishedAt,reconciliationId,JSON.stringify(prepared.source),now,now,job.id),
      auth.db.prepare(`INSERT INTO stock_report_audit_logs
        (id,report_id,report_code,actor_id,actor_username,actor_role,action,previous_status,new_status,revision,details,created_at)
        VALUES (?,?,?,?,?,'worker',?,?,?,?,?,?)`)
        .bind(crypto.randomUUID(),report.id,report.report_code,auth.worker.id,auth.worker.id,
          `reconcile_${evaluation.outcome}`,report.status,report.status,job.report_revision,
          JSON.stringify({jobId:job.id,reconciliationId,outcome:evaluation.outcome}),now),
      clearAssertion(auth.db,guardId)
    ]);
  } catch (e) {
    if (isGuardConflict(e)) return conflict();
    throw e;
  }
  return jsonResponse({success:true,phase:'finalized',reconciliationId,
    outcome:evaluation.outcome,conclusionScope:evaluation.conclusionScope,
    reconciliationStatus:status,jobStatus:'succeeded'});
}
