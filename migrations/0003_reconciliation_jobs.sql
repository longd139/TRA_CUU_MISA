-- MISA Reconciliation Workers, Jobs, Immutable Reconciliation Results & Idempotency

CREATE TABLE IF NOT EXISTS reconciliation_workers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  last_seen_at TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS reconciliation_jobs (
  id TEXT PRIMARY KEY,
  job_code TEXT NOT NULL UNIQUE,
  report_id TEXT NOT NULL,
  report_revision INTEGER NOT NULL,
  initiated_by_id TEXT NOT NULL,
  initiated_by_username TEXT NOT NULL,
  admin_confirmed_misa_at TEXT NOT NULL,
  misa_voucher_code TEXT,
  admin_note TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'expired')),
  stage TEXT NOT NULL DEFAULT 'queued',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  worker_id TEXT,
  lease_token TEXT,
  lease_expires_at TEXT,
  error_code TEXT,
  error_message TEXT,
  source_read_started_at TEXT,
  source_read_finished_at TEXT,
  source_snapshot_json TEXT,
  local_published_at TEXT,
  cloud_published_at TEXT,
  publish_status TEXT NOT NULL DEFAULT 'pending' CHECK (publish_status IN ('pending', 'local_only', 'published', 'failed')),
  reconciliation_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT,
  FOREIGN KEY (report_id) REFERENCES stock_reports(id)
);

CREATE INDEX IF NOT EXISTS idx_reconciliation_jobs_status ON reconciliation_jobs(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_reconciliation_jobs_report ON reconciliation_jobs(report_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stock_report_reconciliations (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  job_id TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  initiated_by_id TEXT NOT NULL,
  initiated_by_username TEXT NOT NULL,
  admin_confirmed_misa_at TEXT NOT NULL,
  misa_voucher_code TEXT,
  admin_note TEXT,
  source_read_started_at TEXT NOT NULL,
  source_read_finished_at TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('matched', 'mismatched', 'insufficient_data')),
  conclusion_scope TEXT NOT NULL CHECK (conclusion_scope IN ('per_variant_quantity', 'reported_size_presence', 'color_total_quantity')),
  summary_message TEXT NOT NULL,
  details_json TEXT NOT NULL,
  publish_status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (report_id) REFERENCES stock_reports(id),
  FOREIGN KEY (job_id) REFERENCES reconciliation_jobs(id)
);

CREATE INDEX IF NOT EXISTS idx_reconciliations_report ON stock_report_reconciliations(report_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reconciliation_job_idempotency (
  user_id TEXT NOT NULL,
  report_id TEXT NOT NULL,
  report_revision INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  job_id TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, report_id, report_revision, idempotency_key)
);

ALTER TABLE stock_reports ADD COLUMN reconciliation_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE stock_reports ADD COLUMN reconciliation_outcome TEXT;
ALTER TABLE stock_reports ADD COLUMN reconciliation_scope TEXT;
ALTER TABLE stock_reports ADD COLUMN last_reconciled_at TEXT;
ALTER TABLE stock_reports ADD COLUMN latest_job_id TEXT;
