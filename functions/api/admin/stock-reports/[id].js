import { jsonResponse, getProductsData } from '../../../_utils.js';
import { authenticateStaffRequest } from '../../../_staff_auth.js';
import { computeLiveComparison, formatReportSummary } from '../../../_stock_reports.js';

export async function onRequestGet(context) {
  const auth = await authenticateStaffRequest(context, {
    requireRole: 'admin',
    checkCsrf: false
  });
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

  const [revisionsRes, reviewsRes, reconciliationsRes, latestJobRow, otherOpenRow, products] = await Promise.all([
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
      .all(),
    row.latest_job_id
      ? auth.db.prepare(`SELECT * FROM reconciliation_jobs WHERE id = ? LIMIT 1`).bind(row.latest_job_id).first()
      : Promise.resolve(null),
    auth.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM stock_reports
         WHERE product_sku = ? AND id != ? AND status IN ('pending', 'needs_recheck')`
      )
      .bind(row.product_sku, reportId)
      .first(),
    getProductsData(context)
  ]);

  const latestProduct =
    products.find(p => String(p.id || '') === String(row.product_id || '')) ||
    products.find(p => String(p.sku || '').trim().toUpperCase() === String(row.product_sku || '').trim().toUpperCase()) ||
    null;

  const comparison = computeLiveComparison(row, latestProduct);

  return jsonResponse({
    success: true,
    report: formatReportSummary(row),
    comparison,
    otherOpenReportsCount: Number((otherOpenRow && otherOpenRow.cnt) || 0),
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
      jobId: rec.job_id,
      workerId: rec.worker_id,
      initiatedByUsername: rec.initiated_by_username,
      adminConfirmedMisaAt: rec.admin_confirmed_misa_at,
      misaVoucherCode: rec.misa_voucher_code || null,
      adminNote: rec.admin_note || null,
      sourceReadStartedAt: rec.source_read_started_at,
      sourceReadFinishedAt: rec.source_read_finished_at,
      branchId: rec.branch_id,
      outcome: rec.outcome,
      conclusionScope: rec.conclusion_scope,
      summaryMessage: rec.summary_message,
      details: JSON.parse(rec.details_json),
      publishStatus: rec.publish_status,
      createdAt: rec.created_at
    })),
    latestJob: latestJobRow ? {
      id: latestJobRow.id,
      jobCode: latestJobRow.job_code,
      status: latestJobRow.status,
      stage: latestJobRow.stage,
      errorCode: latestJobRow.error_code || null,
      errorMessage: latestJobRow.error_message || null,
      publishStatus: latestJobRow.publish_status,
      createdAt: latestJobRow.created_at,
      finishedAt: latestJobRow.finished_at || null
    } : null
  });
}
