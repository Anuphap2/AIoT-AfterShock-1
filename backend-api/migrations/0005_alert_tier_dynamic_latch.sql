-- Migration 0005: Dynamic latch duration, alert_tier, and human-readable policy reason
-- Supports 3-tier V8 policy (48h Safety Net / ML High, 24h Two-Stage Upgrade, 6h WATCH).

ALTER TABLE elevated_latches ADD COLUMN alert_tier TEXT NOT NULL DEFAULT 'ELEVATED';
ALTER TABLE elevated_latches ADD COLUMN latch_hours INTEGER NOT NULL DEFAULT 48;
ALTER TABLE elevated_latches ADD COLUMN reason TEXT NOT NULL DEFAULT '';
