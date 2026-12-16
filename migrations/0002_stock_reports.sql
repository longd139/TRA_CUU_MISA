-- Physical Stock Reports, Revisions, Reviews, Idempotency & Audit Log Schema for Cloudflare D1 (STAFF_DB)

CREATE TABLE IF NOT EXISTS stock_reports (
  id TEXT PRIMARY KEY,
  report_code TEXT NOT NULL UNIQUE,
  reporter_id TEXT NOT NULL,
  reporter_username TEXT NOT NULL,
  reporter_display_name TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_sku TEXT NOT NULL,
  parent_sku TEXT,
  product_name TEXT NOT NULL,
  product_color TEXT NOT NULL,
  product_image_url TEXT,
  report_type TEXT NOT NULL CHECK (report_type IN ('available_sizes', 'size_quantities', 'total_quantity')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'needs_recheck', 'rejected', 'awaiting_misa_check')),
  current_revision INTEGER NOT NULL DEFAULT 1,
  counted_at TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  scope TEXT,
  note TEXT,
  payload_json TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  last_reviewer_id TEXT,
  last_reviewer_username TEXT,
  last_review_action TEXT,
  last_review_reason TEXT,
  last_reviewed_at TEXT,
  staff_notified_unread INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (reporter_id) REFERENCES staff_users(id)
);

CREATE INDEX IF NOT EXISTS idx_stock_reports_reporter ON stock_reports(reporter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_reports_status ON stock_reports(status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_reports_product ON stock_reports(product_sku, status);
CREATE INDEX IF NOT EXISTS idx_stock_reports_type ON stock_reports(report_type);

CREATE TABLE IF NOT EXISTS stock_report_revisions (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  report_type TEXT NOT NULL,
  counted_at TEXT NOT NULL,
  scope TEXT,
  note TEXT,
  payload_json TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  submitted_by_id TEXT NOT NULL,
  submitted_by_username TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  UNIQUE(report_id, revision),
  FOREIGN KEY (report_id) REFERENCES stock_reports(id)
);

CREATE INDEX IF NOT EXISTS idx_stock_report_revisions_report ON stock_report_revisions(report_id, revision DESC);

CREATE TABLE IF NOT EXISTS stock_report_reviews (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('needs_recheck', 'rejected', 'awaiting_misa_check')),
  previous_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  reason TEXT,
  reviewer_id TEXT NOT NULL,
  reviewer_username TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  FOREIGN KEY (report_id) REFERENCES stock_reports(id)
);

CREATE INDEX IF NOT EXISTS idx_stock_report_reviews_report ON stock_report_reviews(report_id, reviewed_at DESC);

CREATE TABLE IF NOT EXISTS stock_report_idempotency (
  user_id TEXT NOT NULL,
  action_scope TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  report_id TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, action_scope, idempotency_key)
);

CREATE TABLE IF NOT EXISTS stock_report_audit_logs (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  report_code TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_username TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT,
  revision INTEGER,
  details TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stock_report_audit_report ON stock_report_audit_logs(report_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_report_audit_created ON stock_report_audit_logs(created_at DESC);
