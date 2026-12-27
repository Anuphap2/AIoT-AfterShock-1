-- Migration 0009: browsers that asked for web push alerts.
-- Rollback: DROP TABLE IF EXISTS push_deliveries; DROP TABLE IF EXISTS push_subscriptions;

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
