-- Repair duplicate active jobs before enforcing one in-flight job per revision.
UPDATE reconciliation_jobs SET status = 'cancelled', stage = 'failed',
  lease_token = NULL, lease_expires_at = NULL, error_code = 'DUPLICATE_JOB',
  error_message = 'Tác vụ trùng được hủy khi nâng cấp cơ chế đối soát.',
  finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE status IN ('queued', 'running') AND id NOT IN (
  SELECT id FROM reconciliation_jobs j WHERE j.status IN ('queued', 'running')
  AND NOT EXISTS (SELECT 1 FROM reconciliation_jobs k
    WHERE k.report_id = j.report_id AND k.report_revision = j.report_revision
    AND k.status IN ('queued', 'running')
    AND (k.created_at < j.created_at OR (k.created_at = j.created_at AND k.id < j.id)))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_reconciliation
  ON reconciliation_jobs(report_id, report_revision) WHERE status IN ('queued', 'running');

-- D1 batches roll back when an assertion fails. Guards couple CAS, history and state.
CREATE TABLE IF NOT EXISTS mutation_guards (
  id TEXT PRIMARY KEY,
  ok INTEGER NOT NULL CHECK (ok = 1)
);

-- Canonical per-product records. KV is a projection, never the concurrency authority.
CREATE TABLE IF NOT EXISTS inventory_products (
  sku TEXT PRIMARY KEY,
  product_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
ALTER TABLE reconciliation_jobs ADD COLUMN prepared_result_json TEXT;
ALTER TABLE reconciliation_jobs ADD COLUMN completion_token TEXT;
ALTER TABLE stock_reports ADD COLUMN last_review_id TEXT;
