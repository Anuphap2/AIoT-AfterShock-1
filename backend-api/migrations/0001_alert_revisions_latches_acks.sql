-- Migration 0001: Upgrade pre-d3cb56d D1 databases with alert revisions,
-- 48h ELEVATED latches, and ESP32 delivery acknowledgements.
--
-- Note: SQLite does not support `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.
-- CI (.github/workflows/deploy-cloudflare.yml) checks `PRAGMA table_info(...)`
-- before running each ALTER TABLE so upgrades stay idempotent on both fresh
-- and existing databases.

ALTER TABLE alert_events ADD COLUMN updated_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE alert_events ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS elevated_latches (
  sequence_id TEXT PRIMARY KEY,
  first_elevated_at_ms INTEGER NOT NULL,
  elevated_until_ms INTEGER NOT NULL,
  max_probability REAL NOT NULL,
  last_probability REAL NOT NULL,
  model_version TEXT NOT NULL,
  alert_status TEXT NOT NULL DEFAULT 'ACTIVE',
  last_checked_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_elevated_latches_until ON elevated_latches (elevated_until_ms DESC);

CREATE TABLE IF NOT EXISTS alert_acks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  alert_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  event_id TEXT,
  ack_status TEXT NOT NULL DEFAULT 'received',
  device_received_ms INTEGER NOT NULL,
  server_received_ms INTEGER NOT NULL,
  delivery_lag_ms INTEGER,
  buzzer_fired INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_alert_acks_alert ON alert_acks (alert_id, server_received_ms DESC);
