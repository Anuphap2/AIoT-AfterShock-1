-- Migration 0004: Add missing indexes to prevent full table scans and slash D1 daily row reads.
-- Additive only; zero changes to existing table columns or data.
-- Rollback plan:
--   DROP INDEX IF EXISTS idx_ingestion_runs_ran_at;
--   DROP INDEX IF EXISTS idx_receipts_source_id;
--   DROP INDEX IF EXISTS idx_mt_obs_event_first_mt;
--   DROP INDEX IF EXISTS idx_earthquakes_m35_time;
--   DROP INDEX IF EXISTS idx_earthquakes_m40_time;

-- Eliminates full table scan on `SELECT ... FROM ingestion_runs ORDER BY ran_at_ms DESC LIMIT 1`.
CREATE INDEX IF NOT EXISTS idx_ingestion_runs_ran_at
  ON ingestion_runs (ran_at_ms DESC);

-- Eliminates full table scan on `SELECT MIN(first_received_ms) FROM feed_receipts WHERE source_id = ?`.
CREATE INDEX IF NOT EXISTS idx_receipts_source_id
  ON feed_receipts (source_id, first_received_ms);

-- Covering partial index for `SELECT MIN(first_mt_seen_at_ms) FROM mt_observations WHERE event_id = ? AND first_mt_seen_at_ms IS NOT NULL`.
CREATE INDEX IF NOT EXISTS idx_mt_obs_event_first_mt
  ON mt_observations (event_id, first_mt_seen_at_ms)
  WHERE first_mt_seen_at_ms IS NOT NULL;

-- Covering partial indexes for liveForecast observation (M >= 3.5) and 2-year history (M >= 4.0) scans.
CREATE INDEX IF NOT EXISTS idx_earthquakes_m35_time
  ON earthquakes (time_ms DESC, mag, lat, lon, depth)
  WHERE mag >= 3.5;

CREATE INDEX IF NOT EXISTS idx_earthquakes_m40_time
  ON earthquakes (time_ms DESC, lat, lon, depth, mag)
  WHERE mag >= 4.0;
