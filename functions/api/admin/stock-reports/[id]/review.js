import { assertion, clearAssertion, isGuardConflict } from '../../../../_transactions.js';
import { jsonResponse } from '../../../../_utils.js';
import { authenticateStaffRequest } from '../../../../_staff_auth.js';
import {
  REVIEW_ACTIONS,
  MAX_REASON_LEN,
  sanitizePlainText,
  formatReportSummary,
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
  const action = String(body.action || '').trim();
  if (!REVIEW_ACTIONS.has(action)) {
    return jsonResponse({
      success: false,
      message: 'Hành động duyệt không hợp lệ (chỉ nhận needs_recheck, rejected, awaiting_misa_check).'
    }, 400);
  }

  const reasonCheck = sanitizePlainText(body.reason, MAX_REASON_LEN);
  if (!reasonCheck.ok) {
    return jsonResponse({ success: false, message: reasonCheck.message }, 400);
  }
  const reason = reasonCheck.value;

  if ((action === 'needs_recheck' || action === 'rejected') && !reason) {
    return jsonResponse({
      success: false,
      message: action === 'needs_recheck'
        ? 'Vui lòng nhập lý do yêu cầu kiểm tra lại.'
        : 'Vui lòng nhập lý do từ chối báo cáo.'
    }, 400);
  }

  const existing = await auth.db
    .prepare(`SELECT * FROM stock_reports WHERE id = ? LIMIT 1`)
    .bind(reportId)
    .first();

  if (!existing) {
    return jsonResponse({ success: false, message: 'Không tìm thấy báo cáo.' }, 404);
  }

  const allowRecheckAfterMismatch =
    existing.status === 'awaiting_misa_check' &&
    existing.reconciliation_status === 'mismatched' &&
    action === 'needs_recheck';

  if (existing.status !== 'pending' && !allowRecheckAfterMismatch) {
    return jsonResponse({
      success: false,
      code: 'INVALID_STATUS_TRANSITION',
      message: `Báo cáo hiện ở trạng thái "${existing.status}", không thể duyệt tiếp.`
    }, 409);
  }

  const currentRevision = Number(existing.current_revision);
  const expectedRevision = Number(body.expectedRevision);
  if (!Number.isInteger(expectedRevision) || expectedRevision !== currentRevision) {
    return jsonResponse({
      success: false,
      code: 'STALE_REVISION',
      message: `Nhân viên đã gửi bổ sung phiên bản mới (revision ${currentRevision}). Vui lòng tải lại báo cáo trước khi duyệt.`
    }, 409);
  }

  const nowIso = new Date().toISOString();
  const reviewId = crypto.randomUUID();
  const guardId = crypto.randomUUID();
  const nextRecon = action === 'needs_recheck' ? 'none' : (existing.reconciliation_status || 'none');
  try {
    await auth.db.batch([
      assertion(auth.db, guardId, `EXISTS (SELECT 1 FROM stock_reports
        WHERE id = ? AND status = ? AND current_revision = ? AND reconciliation_status = ?)
        AND NOT EXISTS (SELECT 1 FROM reconciliation_jobs WHERE report_id = ? AND status IN ('queued','running'))`,
        [reportId, existing.status, expectedRevision, existing.reconciliation_status || 'none', reportId]),
      auth.db.prepare(`UPDATE stock_reports SET status = ?, reconciliation_status = ?,
        last_review_id = ?, last_reviewer_id = ?, last_reviewer_username = ?,
        last_review_action = ?, last_review_reason = ?, last_reviewed_at = ?,
        staff_notified_unread = 1, updated_at = ? WHERE id = ?`)
        .bind(action, nextRecon, reviewId, auth.user.id, auth.user.username,
          action, reason, nowIso, nowIso, reportId),
      auth.db.prepare(`INSERT INTO stock_report_reviews
        (id, report_id, revision, action, previous_status, new_status, reason, reviewer_id, reviewer_username, reviewed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(reviewId, reportId, expectedRevision, action, existing.status, action, reason,
          auth.user.id, auth.user.username, nowIso),
      auth.db.prepare(`INSERT INTO stock_report_audit_logs
        (id, report_id, report_code, actor_id, actor_username, actor_role, action,
        previous_status, new_status, revision, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(crypto.randomUUID(), reportId, existing.report_code, auth.user.id, auth.user.username,
          auth.user.role, `review_${action}`, existing.status, action, expectedRevision,
          JSON.stringify({ reason }), nowIso),
      clearAssertion(auth.db, guardId)
    ]);
  } catch (error) {
    if (!isGuardConflict(error)) throw error;
    return jsonResponse({ success: false, code: 'CONCURRENT_MODIFICATION',
      message: 'Báo cáo đã thay đổi hoặc đang có tác vụ đối soát. Vui lòng tải lại.' }, 409);
  }

  const updatedRow = {
    ...existing,
    status: action,
    reconciliation_status: nextRecon,
    last_reviewer_id: auth.user.id,
    last_reviewer_username: auth.user.username,
    last_review_action: action,
    last_review_reason: reason,
    last_reviewed_at: nowIso,
    staff_notified_unread: 1,
    updated_at: nowIso
  };

  return jsonResponse({
    success: true,
    message: action === 'awaiting_misa_check'
      ? `Đã chấp nhận báo cáo ${existing.report_code} (Chờ kiểm kê trên MISA).`
      : action === 'needs_recheck'
        ? `Đã yêu cầu kiểm tra lại báo cáo ${existing.report_code}.`
        : `Đã từ chối báo cáo ${existing.report_code}.`,
    report: formatReportSummary(updatedRow)
  });
}
