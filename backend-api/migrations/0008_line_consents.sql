-- Migration 0008: recorded consent for LINE subscribers.
-- Rollback: DROP TABLE IF EXISTS line_consents;

-- Consent to store a location (PDPA). No row, or an older version, means the bot must ask and never messages first.
CREATE TABLE IF NOT EXISTS line_consents (
  user_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  consented_ms INTEGER NOT NULL
);
