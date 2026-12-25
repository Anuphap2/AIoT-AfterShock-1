-- Migration 0006: site-based aftershock decisions recorded next to V8 (shadow comparison).
-- Rollback: DROP TABLE IF EXISTS site_alert_shadow;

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
