import { assertion, clearAssertion, isGuardConflict } from '../../../_transactions.js';
import { jsonResponse, checkRateLimit, getProductsData } from '../../../_utils.js';
import { authenticateStaffRequest } from '../../../_staff_auth.js';
import {
  getBranchId,
  resolveCatalogProduct,
  validateAndBuildReportData,
  computeRequestHash,
  formatReportSummary,
  writeStockReportAuditLog
} from '../../../_stock_reports.js';

export async function onRequestPost(context) {
  const auth = await authenticateStaffRequest(context, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`stock_report_resubmit_${auth.user.id}`, 30, 60000);
  if (!rate.allowed) {
    return jsonResponse({ success: false, message: 'Thao tác quá nhanh. Vui lòng thử lại sau 1 phút.' }, 429);
  }

  const reportId = String((context.params && context.params.id) || '').trim();
  if (!reportId) {
    return jsonResponse({ success: false, message: 'Thiếu mã báo cáo.' }, 400);
  }

  const rawBodyText = await context.request.text().catch(() => '');
  if (rawBodyText.length > 65536) {
    return jsonResponse({ success: false, message: 'Dữ liệu gửi lên vượt quá giới hạn.' }, 413);
  }
  let body;
  try {
    body = JSON.parse(rawBodyText || '{}');
  } catch (e) {
    return jsonResponse({ success: false, message: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const idempotencyKey = String(
    context.request.headers.get('x-idempotency-key') || body.idempotencyKey || ''
  ).trim();
  if (!idempotencyKey || idempotencyKey.length > 100) {
    return jsonResponse({
      success: false,
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Thiếu mã chống gửi trùng (idempotencyKey).'
    }, 400);
  }

  const existing = await auth.db
    .prepare(`SELECT * FROM stock_reports WHERE id = ? LIMIT 1`)
    .bind(reportId)
    .first();

  if (!existing) {
    return jsonResponse({ success: false, message: 'Không tìm thấy báo cáo.' }, 404);
  }

  if (existing.reporter_id !== auth.user.id) {
    return jsonResponse({
      success: false,
      code: 'FORBIDDEN',
      message: 'Bạn không có quyền sửa báo cáo của người khác.'
    }, 403);
  }

  const actionScope = `resubmit:${reportId}`;
  const products = await getProductsData(context);
  const resolved = resolveCatalogProduct(products, {
    productId: existing.product_id,
    productSku: existing.product_sku
  });
  if (!resolved.ok) {
    return jsonResponse({ success: false, message: resolved.message }, resolved.status);
  }

  const branchId = getBranchId(context);
  const validated = validateAndBuildReportData(resolved.product, body, { branchId });
  if (!validated.ok) {
    return jsonResponse({ success: false, message: validated.message }, validated.status);
  }

  const { reportType, countedAt, scope, note, payload, snapshot } = validated.data;
  const requestHash = await computeRequestHash({
    reportType,
    productId: existing.product_id,
    productSku: existing.product_sku,
    countedAt,
    scope,
    note,
    payload
  });

  const existingIdem = await auth.db
    .prepare(
      `SELECT request_hash, response_status, response_body
       FROM stock_report_idempotency
       WHERE user_id = ? AND action_scope = ? AND idempotency_key = ?
       LIMIT 1`
    )
    .bind(auth.user.id, actionScope, idempotencyKey)
    .first();

  if (existingIdem) {
    if (existingIdem.request_hash !== requestHash) {
      return jsonResponse({
        success: false,
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'Mã gửi trùng đã được dùng cho một nội dung bổ sung khác.'
      }, 409);
    }
    return new Response(existingIdem.response_body, {
      status: Number(existingIdem.response_status) || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  if (existing.status !== 'needs_recheck') {
    return jsonResponse({
      success: false,
      code: 'INVALID_STATUS_TRANSITION',
      message: 'Chỉ được gửi bổ sung khi báo cáo đang ở trạng thái "Cần kiểm tra lại".'
    }, 409);
  }

  const currentRev = Number(existing.current_revision);
  const nextRev = currentRev + 1;
  const nowIso = new Date().toISOString();
  const payloadJson = JSON.stringify(payload);
  const snapshotJson = JSON.stringify(snapshot);

  const updatedRow = {
    ...existing,
    report_type: reportType,
    status: 'pending',
    reconciliation_status: 'none', reconciliation_outcome: null, reconciliation_scope: null,
    last_reconciled_at: null, latest_job_id: null,
    current_revision: nextRev,
    counted_at: countedAt,
    submitted_at: nowIso,
    scope,
    note,
    payload_json: payloadJson,
    snapshot_json: snapshotJson,
    staff_notified_unread: 0,
    updated_at: nowIso
  };

  const responseObj = {
    success: true,
    message: `Đã gửi bổ sung lần ${nextRev} cho báo cáo ${existing.report_code}.`,
    report: formatReportSummary(updatedRow)
  };
  const responseBodyStr = JSON.stringify(responseObj);

  const guardId = crypto.randomUUID();
  try {
  await auth.db.batch([
    assertion(auth.db, guardId, `EXISTS (SELECT 1 FROM stock_reports
      WHERE id = ? AND reporter_id = ? AND status = 'needs_recheck' AND current_revision = ?)`,
      [reportId, auth.user.id, currentRev]),
    auth.db
    .prepare(
      `UPDATE stock_reports
       SET report_type = ?, status = 'pending', current_revision = ?,
           reconciliation_status = 'none', reconciliation_outcome = NULL, reconciliation_scope = NULL,
           last_reconciled_at = NULL, latest_job_id = NULL,
           counted_at = ?, submitted_at = ?, scope = ?, note = ?,
           payload_json = ?, snapshot_json = ?, staff_notified_unread = 0, updated_at = ?
       WHERE id = ? AND reporter_id = ? AND status = 'needs_recheck' AND current_revision = ?`
    )
    .bind(
      reportType,
      nextRev,
      countedAt,
      nowIso,
      scope,
      note,
      payloadJson,
      snapshotJson,
      nowIso,
      reportId,
      auth.user.id,
      currentRev
    )
,

    auth.db
      .prepare(
        `INSERT INTO stock_report_revisions (
           id, report_id, revision, report_type, counted_at, scope, note,
           payload_json, snapshot_json, submitted_by_id, submitted_by_username, submitted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        reportId,
        nextRev,
        reportType,
        countedAt,
        scope,
        note,
        payloadJson,
        snapshotJson,
        auth.user.id,
        auth.user.username,
        nowIso
      ),
    auth.db
      .prepare(
        `INSERT INTO stock_report_idempotency (
           user_id, action_scope, idempotency_key, request_hash, report_id, response_status, response_body, created_at
         ) VALUES (?, ?, ?, ?, ?, 200, ?, ?)`
      )
      .bind(auth.user.id, actionScope, idempotencyKey, requestHash, reportId, responseBodyStr, nowIso),
    clearAssertion(auth.db, guardId)
  ]);
  } catch (error) {
    const replay = await auth.db.prepare(`SELECT request_hash, response_body FROM stock_report_idempotency
      WHERE user_id = ? AND action_scope = ? AND idempotency_key = ?`)
      .bind(auth.user.id, actionScope, idempotencyKey).first();
    if (replay && replay.request_hash === requestHash) return new Response(replay.response_body,
      {status:200, headers:{'Content-Type':'application/json; charset=utf-8'}});
    if (replay || isGuardConflict(error) || /unique/i.test(String(error.message))) {
      return jsonResponse({success:false,code:'CONCURRENT_MODIFICATION',message:'Báo cáo đã thay đổi. Vui lòng tải lại.'},409);
    }
    throw error;
  }

  await writeStockReportAuditLog(auth.db, {
    reportId,
    reportCode: existing.report_code,
    actorId: auth.user.id,
    actorUsername: auth.user.username,
    actorRole: auth.user.role,
    action: 'resubmit_report',
    previousStatus: 'needs_recheck',
    newStatus: 'pending',
    revision: nextRev,
    details: { reportType }
  });

  return new Response(responseBodyStr, {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}
