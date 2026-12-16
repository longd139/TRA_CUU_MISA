import { jsonResponse } from '../../../_utils.js';
import { authenticateStaffRequest } from '../../../_staff_auth.js';
import { REPORT_STATUSES, REPORT_TYPES, formatReportSummary } from '../../../_stock_reports.js';

export async function onRequestGet(context) {
  const auth = await authenticateStaffRequest(context, {
    requireRole: 'admin',
    checkCsrf: false
  });
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const q = String(url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 64);
  const status = String(url.searchParams.get('status') || 'all').trim();
  const view = String(url.searchParams.get('view') || 'all').trim();
  if (!['all', 'open', 'completed', 'rejected'].includes(view)) {
    return jsonResponse({ success: false, message: 'Nhóm báo cáo không hợp lệ.' }, 400);
  }
  const reportType = String(url.searchParams.get('reportType') || 'all').trim();
  const fromDate = String(url.searchParams.get('fromDate') || '').trim();
  const toDate = String(url.searchParams.get('toDate') || '').trim();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const rawLimit = parseInt(url.searchParams.get('limit') || '20', 10) || 20;
  const limit = Math.min(50, Math.max(1, rawLimit));
  const offset = (page - 1) * limit;

  const where = [];
  const params = [];

  // Filter before COUNT and pagination so completed reports cannot reappear
  // among pending work and the three views remain mutually exclusive.
  if (view === 'open') where.push("status != 'rejected' AND COALESCE(reconciliation_status, 'none') != 'reconciled'");
  else if (view === 'completed') where.push("status != 'rejected' AND reconciliation_status = 'reconciled'");
  else if (view === 'rejected') where.push("status = 'rejected'");

  if (status !== 'all' && REPORT_STATUSES.has(status)) {
    where.push('status = ?');
    params.push(status);
  }
  if (reportType !== 'all' && REPORT_TYPES.has(reportType)) {
    where.push('report_type = ?');
    params.push(reportType);
  }
  if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    where.push('submitted_at >= ?');
    params.push(`${fromDate}T00:00:00.000Z`);
  }
  if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    where.push('submitted_at <= ?');
    params.push(`${toDate}T23:59:59.999Z`);
  }
  if (q) {
    where.push('(LOWER(report_code) LIKE ? OR LOWER(product_sku) LIKE ? OR LOWER(product_name) LIKE ? OR LOWER(reporter_username) LIKE ? OR LOWER(reporter_display_name) LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const countRow = await auth.db
    .prepare(`SELECT COUNT(*) AS total FROM stock_reports ${whereSql}`)
    .bind(...params)
    .first();
  const total = Number((countRow && countRow.total) || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const rows = await auth.db
    .prepare(
      `SELECT * FROM stock_reports
       ${whereSql}
       ORDER BY submitted_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...params, limit, offset)
    .all();

  return jsonResponse({
    success: true,
    view,
    items: (rows.results || []).map(formatReportSummary),
    total,
    page,
    limit,
    totalPages
  });
}
