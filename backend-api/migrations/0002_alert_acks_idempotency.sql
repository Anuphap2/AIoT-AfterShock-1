-- Migration 0002: Enforce idempotency for ESP32 ACK retries so lost HTTP responses
-- never insert duplicate rows or double-weight downstream delivery latency p95.

CREATE UNIQUE INDEX IF NOT EXISTS idx_alert_acks_unique
ON alert_acks (device_id, alert_id, ack_status);
