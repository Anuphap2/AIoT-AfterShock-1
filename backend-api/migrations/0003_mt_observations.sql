-- Migration 0003: Append-only prospective Moment Tensor observation log (M >= 5.6 events)
-- Additive only; zero changes to existing tables.
-- Rollback plan: DROP TABLE IF EXISTS mt_observations;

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
CREATE UNIQUE INDEX IF NOT EXISTS idx_mt_obs_dedup ON mt_observations (event_id, checked_at_ms, observation_hash);
