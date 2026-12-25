-- Migration 0007: LINE Official Account subscribers and per-user delivery log.
-- Rollback: DROP TABLE IF EXISTS line_deliveries; DROP TABLE IF EXISTS line_subscribers;

-- LINE users who shared a location (rounded to about 1 km). Deleted on unfollow or on request.
CREATE TABLE IF NOT EXISTS line_subscribers (
  user_id TEXT PRIMARY KEY,
  lat REAL,
  lon REAL,
  active INTEGER NOT NULL DEFAULT 1,
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL
);

-- One row per user and alert, so nobody is messaged twice about the same event. Kept 7 days.
CREATE TABLE IF NOT EXISTS line_deliveries (
  alert_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  sent_ms INTEGER NOT NULL,
  PRIMARY KEY (alert_key, user_id)
);
CREATE INDEX IF NOT EXISTS idx_line_deliveries_user ON line_deliveries (user_id);
CREATE INDEX IF NOT EXISTS idx_line_deliveries_sent ON line_deliveries (sent_ms);
