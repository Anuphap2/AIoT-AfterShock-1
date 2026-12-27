-- ASEAN Earthquake & Aftershock Risk Assessment (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS earthquakes (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  merged_sources TEXT NOT NULL DEFAULT '[]',
  mag REAL NOT NULL,
  mag_type TEXT NOT NULL DEFAULT 'unknown',
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  depth REAL NOT NULL,
  place TEXT NOT NULL,
  time_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL,
  cluster_id TEXT,
  role TEXT NOT NULL DEFAULT 'unclassified',
  is_provisional INTEGER NOT NULL DEFAULT 1,
  detail_url TEXT
);

CREATE INDEX IF NOT EXISTS idx_earthquakes_time ON earthquakes (time_ms DESC);
CREATE INDEX IF NOT EXISTS idx_earthquakes_cluster ON earthquakes (cluster_id, time_ms DESC);
CREATE INDEX IF NOT EXISTS idx_earthquakes_mag ON earthquakes (mag DESC);
CREATE INDEX IF NOT EXISTS idx_earthquakes_m35_time ON earthquakes (time_ms DESC, mag, lat, lon, depth) WHERE mag >= 3.5;
CREATE INDEX IF NOT EXISTS idx_earthquakes_m40_time ON earthquakes (time_ms DESC, lat, lon, depth, mag) WHERE mag >= 4.0;

CREATE TABLE IF NOT EXISTS sequences (
  cluster_id TEXT PRIMARY KEY,
  mainshock_id TEXT NOT NULL,
  main_mag REAL NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  depth REAL NOT NULL,
  tectonic_regime TEXT NOT NULL,
  watch_until_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL,
  escalation_history TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_sequences_watch ON sequences (watch_until_ms DESC);

CREATE TABLE IF NOT EXISTS ingestion_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ran_at_ms INTEGER NOT NULL,
  usgs_count INTEGER NOT NULL DEFAULT 0,
  emsc_count INTEGER NOT NULL DEFAULT 0,
  tmd_count INTEGER NOT NULL DEFAULT 0,
  inserted_count INTEGER NOT NULL DEFAULT 0,
  merged_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  error_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_ingestion_runs_ran_at ON ingestion_runs (ran_at_ms DESC);

-- First successful receipt per upstream event. Never replace with the latest poll.
CREATE TABLE IF NOT EXISTS feed_receipts (
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  origin_ms INTEGER NOT NULL,
  first_received_ms INTEGER NOT NULL,
  published_ms INTEGER,
  source_updated_ms INTEGER,
  PRIMARY KEY (source, source_id)
);
CREATE INDEX IF NOT EXISTS idx_receipts_received ON feed_receipts(first_received_ms DESC);
CREATE INDEX IF NOT EXISTS idx_receipts_source_id ON feed_receipts(source_id, first_received_ms);

CREATE TABLE IF NOT EXISTS feed_polls (
  source TEXT PRIMARY KEY,
  started_ms INTEGER NOT NULL,
  completed_ms INTEGER NOT NULL,
  status TEXT NOT NULL,
  event_count INTEGER NOT NULL
);

-- Deduplicated alert log ready for ESP32, web UI, and future external push adapters.
CREATE TABLE IF NOT EXISTS alert_events (
  alert_key TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  cluster_id TEXT,
  alert_type TEXT NOT NULL,
  severity INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  mag REAL NOT NULL,
  mag_type TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  depth REAL NOT NULL,
  place TEXT NOT NULL,
  origin_ms INTEGER NOT NULL,
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  expires_ms INTEGER NOT NULL,
  dispatched_channels TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_alert_events_created ON alert_events (created_ms DESC);
CREATE INDEX IF NOT EXISTS idx_alert_events_expires ON alert_events (expires_ms DESC);

-- Persisted dynamic ELEVATED latch (48h Safety Net / ML High; 24h Two-Stage upgrade)
-- so a brief dip back to WATCH never clears an active high-risk warning.
CREATE TABLE IF NOT EXISTS elevated_latches (
  sequence_id TEXT PRIMARY KEY,
  first_elevated_at_ms INTEGER NOT NULL,
  elevated_until_ms INTEGER NOT NULL,
  max_probability REAL NOT NULL,
  last_probability REAL NOT NULL,
  model_version TEXT NOT NULL,
  alert_status TEXT NOT NULL DEFAULT 'ACTIVE',
  last_checked_ms INTEGER NOT NULL,
  alert_tier TEXT NOT NULL DEFAULT 'ELEVATED',
  latch_hours INTEGER NOT NULL DEFAULT 48,
  reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_elevated_latches_until ON elevated_latches (elevated_until_ms DESC);

-- End-to-end device receipt/acknowledgement records from ESP32 nodes.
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
CREATE UNIQUE INDEX IF NOT EXISTS idx_alert_acks_unique ON alert_acks (device_id, alert_id, ack_status);

-- Append-only prospective Moment Tensor availability & revision log (M >= 5.6 events).
-- Records both mt_found and mt_not_found/fetch_error to avoid selection bias.
-- Never backfilled from historical data. Rollback: DROP TABLE IF EXISTS mt_observations;
CREATE TABLE IF NOT EXISTS mt_observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  source TEXT NOT NULL,
  usgs_event_id TEXT,
  origin_time_ms INTEGER NOT NULL,
  first_seen_at_ms INTEGER,
  checked_at_ms INTEGER NOT NULL,
  first_mt_seen_at_ms INTEGER,
  mt_update_time_ms INTEGER,
  fetch_status TEXT NOT NULL,
  mt_product_id TEXT,
  mt_type TEXT,
  mt_params_json TEXT,
  error_message TEXT,
  observation_hash TEXT NOT NULL,
  is_prospective INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_mt_obs_event_time ON mt_observations (event_id, checked_at_ms DESC);
CREATE INDEX IF NOT EXISTS idx_mt_obs_event_first_mt ON mt_observations (event_id, first_mt_seen_at_ms) WHERE first_mt_seen_at_ms IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_mt_obs_dedup ON mt_observations (event_id, checked_at_ms, observation_hash);

-- Site-based aftershock decisions next to V8, one row per sequence and checkpoint.
CREATE TABLE IF NOT EXISTS site_alert_shadow (
  sequence_id TEXT NOT NULL,
  checkpoint_min INTEGER NOT NULL,
  origin_ms INTEGER NOT NULL,
  computed_ms INTEGER NOT NULL,
  mag REAL NOT NULL,
  expected_m4 REAL NOT NULL,
  sites_json TEXT NOT NULL,
  PRIMARY KEY (sequence_id, checkpoint_min)
);
CREATE INDEX IF NOT EXISTS idx_site_alert_shadow_origin ON site_alert_shadow (origin_ms DESC);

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

-- Consent to store a location (PDPA). No row, or an older version, means the bot must ask and never messages first.
CREATE TABLE IF NOT EXISTS line_consents (
  user_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  consented_ms INTEGER NOT NULL
);

-- Browsers that asked for web push alerts, with a location rounded to about 1 km. Deleted when turned off or expired.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  lang TEXT NOT NULL DEFAULT 'th',
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL,
  last_test_ms INTEGER NOT NULL DEFAULT 0
);

-- One row per browser and alert, so nobody is notified twice about the same event. Kept 7 days.
CREATE TABLE IF NOT EXISTS push_deliveries (
  alert_key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  sent_ms INTEGER NOT NULL,
  PRIMARY KEY (alert_key, endpoint)
);
CREATE INDEX IF NOT EXISTS idx_push_deliveries_endpoint ON push_deliveries (endpoint);
CREATE INDEX IF NOT EXISTS idx_push_deliveries_sent ON push_deliveries (sent_ms);
