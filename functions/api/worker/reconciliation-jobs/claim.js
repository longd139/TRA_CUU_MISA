import { jsonResponse } from '../../../_utils.js';
import { authenticateWorkerRequest } from '../../../_worker_auth.js';
import { generateRandomHex } from '../../../_staff_auth.js';

const LEASE_TTL_MS = 60 * 1000;

export async function onRequestPost(context) {
  const auth = await authenticateWorkerRequest(context);
  if (!auth.ok) return auth.response;

  const nowIso = new Date().toISOString();

  // 1. Reclaim expired leases or mark them expired if max_attempts reached
  const expiredRunning = await auth.db
    .prepare(
      `SELECT id, attempt_count, max_attempts FROM reconciliation_jobs
       WHERE status = 'running' AND lease_expires_at < ?`
    )
    .bind(nowIso)
    .all();

  for (const j of (expiredRunning.results || [])) {
    if (Number(j.attempt_count) < Number(j.max_attempts)) {
      await auth.db
        .prepare(
          `UPDATE reconciliation_jobs
           SET status = 'queued', stage = 'queued', worker_id = NULL, lease_token = NULL,
               lease_expires_at = NULL, error_code = 'LEASE_EXPIRED',
               error_message = 'Worker trước quá hạn xử lý, đưa lại hàng đợi.', updated_at = ?
           WHERE id = ? AND status = 'running' AND lease_expires_at < ? AND attempt_count = ?`
        )
        .bind(nowIso, j.id, nowIso, j.attempt_count)
        .run();
    } else {
      await auth.db
        .prepare(
          `UPDATE reconciliation_jobs
           SET status = 'expired', stage = 'failed', lease_token = NULL,
               error_code = 'MAX_ATTEMPTS_EXCEEDED',
               error_message = 'Job hết hạn sau khi vượt quá số lần thử tối đa.', updated_at = ?, finished_at = ?
           WHERE id = ? AND status = 'running' AND lease_expires_at < ? AND attempt_count = ?`
        )
        .bind(nowIso, nowIso, j.id, nowIso, j.attempt_count)
        .run();
    }
  }

  await auth.db.prepare(`UPDATE reconciliation_jobs SET status = 'cancelled', stage = 'failed',
    error_code = 'STALE_REPORT_REVISION', updated_at = ?, finished_at = ? WHERE status = 'queued'
    AND NOT EXISTS (SELECT 1 FROM stock_reports r WHERE r.id = reconciliation_jobs.report_id
      AND r.status = 'awaiting_misa_check' AND r.current_revision = reconciliation_jobs.report_revision
      AND r.latest_job_id = reconciliation_jobs.id)`).bind(nowIso,nowIso).run();

  // 2. Claim oldest queued job atomically
  const candidate = await auth.db
    .prepare(
      `SELECT * FROM reconciliation_jobs
       WHERE status = 'queued' AND EXISTS (SELECT 1 FROM stock_reports r
         WHERE r.id = reconciliation_jobs.report_id AND r.status = 'awaiting_misa_check'
         AND r.current_revision = reconciliation_jobs.report_revision AND r.latest_job_id = reconciliation_jobs.id)
       ORDER BY created_at ASC
       LIMIT 1`
    )
    .first();

  if (!candidate) {
    return jsonResponse({ success: true, job: null });
  }

  const leaseToken = generateRandomHex(24);
  const leaseExpiresAt = new Date(Date.now() + LEASE_TTL_MS).toISOString();

  const claimRes = await auth.db
    .prepare(
      `UPDATE reconciliation_jobs
       SET status = 'running', stage = 'reading_misa',
           worker_id = ?, lease_token = ?, lease_expires_at = ?,
           attempt_count = attempt_count + 1, updated_at = ?
       WHERE id = ? AND status = 'queued' AND EXISTS (SELECT 1 FROM stock_reports r
         WHERE r.id = reconciliation_jobs.report_id AND r.status = 'awaiting_misa_check'
         AND r.current_revision = reconciliation_jobs.report_revision AND r.latest_job_id = reconciliation_jobs.id)`
    )
    .bind(auth.worker.id, leaseToken, leaseExpiresAt, nowIso, candidate.id)
    .run();

  if (!claimRes.meta || claimRes.meta.changes !== 1) {
    // Another worker claimed it concurrently
    return jsonResponse({ success: true, job: null });
  }

  const report = await auth.db
    .prepare(`SELECT * FROM stock_reports WHERE id = ? LIMIT 1`)
    .bind(candidate.report_id)
    .first();

  if (!report) {
    await auth.db
      .prepare(
        `UPDATE reconciliation_jobs
         SET status = 'failed', stage = 'failed', error_code = 'REPORT_NOT_FOUND',
             error_message = 'Không tìm thấy báo cáo gốc.', updated_at = ?, finished_at = ?
         WHERE id = ?`
      )
      .bind(nowIso, nowIso, candidate.id)
      .run();
    return jsonResponse({ success: true, job: null });
  }

  return jsonResponse({
    success: true,
    job: {
      id: candidate.id,
      jobCode: candidate.job_code,
      reportId: candidate.report_id,
      reportRevision: Number(candidate.report_revision),
      attemptCount: Number(candidate.attempt_count) + 1,
      leaseToken,
      leaseExpiresAt
    },
    report: {
      id: report.id,
      reportCode: report.report_code,
      branchId: report.branch_id,
      productId: report.product_id,
      productSku: report.product_sku,
      parentSku: report.parent_sku,
      productColor: report.product_color,
      reportType: report.report_type,
      status: report.status,
      currentRevision: Number(report.current_revision),
      payload: JSON.parse(report.payload_json),
      snapshot: JSON.parse(report.snapshot_json)
    }
  });
}
