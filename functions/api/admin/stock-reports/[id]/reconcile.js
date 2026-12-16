import { assertion, clearAssertion, isGuardConflict } from '../../../../_transactions.js';
import { jsonResponse } from '../../../../_utils.js';
import { authenticateStaffRequest, sha256Hex } from '../../../../_staff_auth.js';
import {
  sanitizePlainText,
  validateCountedAt,
  writeStockReportAuditLog
} from '../../../../_stock_reports.js';

export async function onRequestPost(context) {
  const auth = await authenticateStaffRequest(context, {
    requireRole: 'admin',
    checkCsrf: true
  });
  if (!auth.ok) return auth.response;

  const reportId = String((context.params && context.params.id) || '').trim();
  if (!reportId) {
    return jsonResponse({ success: false, message: 'Thiếu mã báo cáo.' }, 400);
  }

  const body = await context.request.json().catch(() => ({}));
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

  if (body.adminConfirmedMisa !== true) {
    return jsonResponse({
      success: false,
      message: 'Admin phải xác nhận đã thao tác kiểm kê/cập nhật trực tiếp trên MISA.'
    }, 400);
  }

  const misaTimeCheck = validateCountedAt(body.misaUpdatedAt);
  if (!misaTimeCheck.ok) {
    return jsonResponse({ success: false, message: 'Thời điểm cập nhật MISA không hợp lệ hoặc ở tương lai.' }, 400);
  }

  const voucherCheck = sanitizePlainText(body.voucherCode, 64);
  if (!voucherCheck.ok) {
    return jsonResponse({ success: false, message: voucherCheck.message }, 400);
  }

  const noteCheck = sanitizePlainText(body.note, 500);
  if (!noteCheck.ok) {
    return jsonResponse({ success: false, message: noteCheck.message }, 400);
  }

  const report = await auth.db
    .prepare(`SELECT * FROM stock_reports WHERE id = ? LIMIT 1`)
    .bind(reportId)
    .first();

  if (!report) {
    return jsonResponse({ success: false, message: 'Không tìm thấy báo cáo.' }, 404);
  }

  if (report.status !== 'awaiting_misa_check') {
    return jsonResponse({
      success: false,
      code: 'INVALID_STATUS_TRANSITION',
      message: 'Chỉ được đồng bộ & đối soát khi báo cáo đang ở trạng thái "Chờ kiểm kê trên MISA".'
    }, 409);
  }

  const currentRev = Number(report.current_revision);
  const expectedRev = Number(body.expectedRevision);
  if (!Number.isInteger(expectedRev) || expectedRev !== currentRev) {
    return jsonResponse({
      success: false,
      code: 'STALE_REVISION',
      message: `Báo cáo đã chuyển sang phiên bản ${currentRev}. Vui lòng tải lại trước khi đối soát.`
    }, 409);
  }

  const requestHash = await sha256Hex(JSON.stringify({
    reportId,
    expectedRev,
    misaUpdatedAt: misaTimeCheck.value,
    voucherCode: voucherCheck.value,
    note: noteCheck.value
  }));

  const existingIdem = await auth.db
    .prepare(
      `SELECT request_hash, response_status, response_body
       FROM reconciliation_job_idempotency
       WHERE user_id = ? AND report_id = ? AND report_revision = ? AND idempotency_key = ?
       LIMIT 1`
    )
    .bind(auth.user.id, reportId, currentRev, idempotencyKey)
    .first();

  if (existingIdem) {
    if (existingIdem.request_hash !== requestHash) {
      return jsonResponse({
        success: false,
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'Mã gửi trùng đã được dùng cho một yêu cầu đối soát khác.'
      }, 409);
    }
    return new Response(existingIdem.response_body, {
      status: Number(existingIdem.response_status) || 202,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  if (report.reconciliation_status === 'reconciled') {
    return jsonResponse({ success: false, code: 'REPORT_ALREADY_COMPLETED',
      message: 'Báo cáo đã đối soát khớp và hoàn thành, không cần tạo lượt xử lý mới.' }, 409);
  }

  // Prevent concurrent active jobs for the same report & revision
  const activeJob = await auth.db
    .prepare(
      `SELECT id, job_code, status FROM reconciliation_jobs
       WHERE report_id = ? AND report_revision = ? AND status IN ('queued', 'running')
       LIMIT 1`
    )
    .bind(reportId, currentRev)
    .first();

  if (activeJob) {
    return jsonResponse({
      success: false,
      code: 'JOB_ALREADY_IN_PROGRESS',
      message: `Đang có tác vụ đối soát ${activeJob.job_code} (${activeJob.status}) cho báo cáo này.`,
      jobId: activeJob.id
    }, 409);
  }

  const jobId = crypto.randomUUID();
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const jobCode = `REC-${yy}${mm}${dd}-${crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`;
  const nowIso = now.toISOString();

  const jobObj = {
    id: jobId,
    jobCode,
    reportId,
    reportRevision: currentRev,
    status: 'queued',
    stage: 'queued',
    adminConfirmedMisaAt: misaTimeCheck.value,
    misaVoucherCode: voucherCheck.value,
    adminNote: noteCheck.value,
    createdAt: nowIso
  };

  const responseBody = JSON.stringify({
    success: true,
    message: `Đã đưa yêu cầu đồng bộ & đối soát ${jobCode} vào hàng đợi máy shop.`,
    job: jobObj
  });

  const guardId = crypto.randomUUID();
  try {
  await auth.db.batch([
    assertion(auth.db, guardId, `EXISTS (SELECT 1 FROM stock_reports WHERE id = ? AND status = 'awaiting_misa_check' AND current_revision = ? AND COALESCE(reconciliation_status, 'none') != 'reconciled')`, [reportId, currentRev]),
    auth.db
      .prepare(
        `INSERT INTO reconciliation_jobs (
           id, job_code, report_id, report_revision, initiated_by_id, initiated_by_username,
           admin_confirmed_misa_at, misa_voucher_code, admin_note,
           status, stage, attempt_count, max_attempts, publish_status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'queued', 0, 3, 'pending', ?, ?)`
      )
      .bind(
        jobId,
        jobCode,
        reportId,
        currentRev,
        auth.user.id,
        auth.user.username,
        misaTimeCheck.value,
        voucherCheck.value,
        noteCheck.value,
        nowIso,
        nowIso
      ),
    auth.db
      .prepare(`UPDATE stock_reports SET latest_job_id = ?, updated_at = ? WHERE id = ?`)
      .bind(jobId, nowIso, reportId),
    auth.db
      .prepare(
        `INSERT INTO reconciliation_job_idempotency (
           user_id, report_id, report_revision, idempotency_key, request_hash, job_id, response_status, response_body, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 202, ?, ?)`
      )
      .bind(auth.user.id, reportId, currentRev, idempotencyKey, requestHash, jobId, responseBody, nowIso),
    clearAssertion(auth.db, guardId)
  ]);
  } catch (error) {
    const replay = await auth.db.prepare(`SELECT request_hash, response_status, response_body
      FROM reconciliation_job_idempotency WHERE user_id = ? AND report_id = ?
      AND report_revision = ? AND idempotency_key = ?`)
      .bind(auth.user.id, reportId, currentRev, idempotencyKey).first();
    if (replay && replay.request_hash === requestHash) {
      return new Response(replay.response_body, {status: Number(replay.response_status), headers: {'Content-Type':'application/json; charset=utf-8'}});
    }
    if (replay || isGuardConflict(error) || /unique/i.test(String(error.message))) {
      const active = await auth.db.prepare(`SELECT id FROM reconciliation_jobs WHERE report_id = ?
        AND report_revision = ? AND status IN ('queued','running')`).bind(reportId, currentRev).first();
      return jsonResponse({success:false, code: replay ? 'IDEMPOTENCY_CONFLICT' : 'CONCURRENT_MODIFICATION',
        jobId: active?.id || null, message:'Yêu cầu trùng hoặc báo cáo đã thay đổi. Vui lòng tải lại.'},409);
    }
    throw error;
  }

  await writeStockReportAuditLog(auth.db, {
    reportId,
    reportCode: report.report_code,
    actorId: auth.user.id,
    actorUsername: auth.user.username,
    actorRole: auth.user.role,
    action: 'create_reconciliation_job',
    previousStatus: report.status,
    newStatus: report.status,
    revision: currentRev,
    details: { jobId, jobCode, voucherCode: voucherCheck.value }
  });

  return new Response(responseBody, {
    status: 202,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}
