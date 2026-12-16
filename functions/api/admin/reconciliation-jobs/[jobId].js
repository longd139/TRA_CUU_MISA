import { jsonResponse } from '../../../_utils.js';
import { authenticateStaffRequest } from '../../../_staff_auth.js';

export async function onRequestGet(context) {
  const auth = await authenticateStaffRequest(context, {
    requireRole: 'admin',
    checkCsrf: false
  });
  if (!auth.ok) return auth.response;

  const jobId = String((context.params && context.params.jobId) || '').trim();
  if (!jobId) {
    return jsonResponse({ success: false, message: 'Thiếu mã job.' }, 400);
  }

  const job = await auth.db
    .prepare(`SELECT * FROM reconciliation_jobs WHERE id = ? LIMIT 1`)
    .bind(jobId)
    .first();

  if (!job) {
    return jsonResponse({ success: false, message: 'Không tìm thấy job đối soát.' }, 404);
  }

  let reconciliation = null;
  if (job.reconciliation_id) {
    const rec = await auth.db
      .prepare(`SELECT * FROM stock_report_reconciliations WHERE id = ? LIMIT 1`)
      .bind(job.reconciliation_id)
      .first();
    if (rec) {
      reconciliation = {
        id: rec.id,
        outcome: rec.outcome,
        conclusionScope: rec.conclusion_scope,
        summaryMessage: rec.summary_message,
        details: JSON.parse(rec.details_json),
        publishStatus: rec.publish_status,
        sourceReadStartedAt: rec.source_read_started_at,
        sourceReadFinishedAt: rec.source_read_finished_at,
        createdAt: rec.created_at
      };
    }
  }

  const waitMs = Date.now() - new Date(job.created_at).getTime();
  const shopOfflineHint = job.status === 'queued' && waitMs > 20000;

  return jsonResponse({
    success: true,
    job: {
      id: job.id,
      jobCode: job.job_code,
      reportId: job.report_id,
      reportRevision: Number(job.report_revision),
      status: job.status,
      stage: job.stage,
      attemptCount: Number(job.attempt_count),
      maxAttempts: Number(job.max_attempts),
      workerId: job.worker_id || null,
      errorCode: job.error_code || null,
      errorMessage: job.error_message || null,
      publishStatus: job.publish_status,
      sourceReadStartedAt: job.source_read_started_at || null,
      sourceReadFinishedAt: job.source_read_finished_at || null,
      localPublishedAt: job.local_published_at || null,
      cloudPublishedAt: job.cloud_published_at || null,
      shopOfflineHint,
      createdAt: job.created_at,
      updatedAt: job.updated_at,
      finishedAt: job.finished_at || null
    },
    reconciliation
  });
}
