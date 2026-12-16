import { jsonResponse } from '../../_utils.js';
import { authenticateStaffRequest } from '../../_staff_auth.js';
import { formatReportSummary } from '../../_stock_reports.js';

export async function onRequestGet(context) {
  const auth = await authenticateStaffRequest(context, { checkCsrf: false });
  if (!auth.ok) return auth.response;

  const reportId = String((context.params && context.params.id) || '').trim();
  if (!reportId) {
    return jsonResponse({ success: false, message: 'Thiếu mã báo cáo.' }, 400);
  }

  const row = await auth.db
    .prepare(`SELECT * FROM stock_reports WHERE id = ? LIMIT 1`)
    .bind(reportId)
    .first();

  if (!row) {
    return jsonResponse({ success: false, message: 'Không tìm thấy báo cáo.' }, 404);
  }

  if (auth.user.role !== 'admin' && row.reporter_id !== auth.user.id) {
    return jsonResponse({
      success: false,
      code: 'FORBIDDEN',
      message: 'Bạn không có quyền xem báo cáo của nhân viên khác.'
    }, 403);
  }

  if (row.reporter_id === auth.user.id && row.staff_notified_unread) {
    await auth.db
      .prepare(`UPDATE stock_reports SET staff_notified_unread = 0 WHERE id = ?`)
      .bind(reportId)
      .run();
    row.staff_notified_unread = 0;
  }

  const [revisionsRes, reviewsRes, reconciliationsRes] = await Promise.all([
    auth.db
      .prepare(`SELECT * FROM stock_report_revisions WHERE report_id = ? ORDER BY revision DESC`)
      .bind(reportId)
      .all(),
    auth.db
      .prepare(`SELECT * FROM stock_report_reviews WHERE report_id = ? ORDER BY reviewed_at DESC`)
      .bind(reportId)
      .all(),
    auth.db
      .prepare(`SELECT * FROM stock_report_reconciliations WHERE report_id = ? ORDER BY created_at DESC`)
      .bind(reportId)
      .all()
  ]);

  return jsonResponse({
    success: true,
    report: formatReportSummary(row),
    revisions: (revisionsRes.results || []).map(r => ({
      id: r.id,
      revision: Number(r.revision),
      reportType: r.report_type,
      countedAt: r.counted_at,
      scope: r.scope || null,
      note: r.note || null,
      payload: JSON.parse(r.payload_json),
      snapshot: JSON.parse(r.snapshot_json),
      submittedByUsername: r.submitted_by_username,
      submittedAt: r.submitted_at
    })),
    reviews: (reviewsRes.results || []).map(rv => ({
      id: rv.id,
      revision: Number(rv.revision),
      action: rv.action,
      previousStatus: rv.previous_status,
      newStatus: rv.new_status,
      reason: rv.reason || null,
      reviewerUsername: rv.reviewer_username,
      reviewedAt: rv.reviewed_at
    })),
    reconciliations: (reconciliationsRes.results || []).map(rec => ({
      id: rec.id,
      revision: Number(rec.revision),
      outcome: rec.outcome,
      conclusionScope: rec.conclusion_scope,
      summaryMessage: rec.summary_message,
      adminNote: rec.admin_note || null,
      sourceReadFinishedAt: rec.source_read_finished_at,
      publishStatus: rec.publish_status,
      createdAt: rec.created_at
    }))
  });
}
