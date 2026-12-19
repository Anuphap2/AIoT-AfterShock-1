import type { PredictionResult, StoredQuake } from '../types';

export const MAINSHOCK_FRESH_MS = 30 * 60 * 1000;
export const ESCALATION_FRESH_MS = 60 * 60 * 1000;
export const ELEVATED_FRESH_MS = 48 * 60 * 60 * 1000;
export const MAJOR_MAINSHOCK_MAG = 5.5;
export const CRITICAL_MAINSHOCK_MAG = 6.5;

export type AlertType = 'MAINSHOCK_MAJOR' | 'ESCALATION' | 'AFTERSHOCK_ELEVATED';

export type IoTAlertReason =
  | 'STALE_OR_NO_DATA'
  | 'SHAKE_CRITICAL'
  | 'SHAKE_ALERT'
  | 'AFTERSHOCK_ELEVATED'
  | 'WATCH_SILENT'
  | 'HISTORICAL_SILENT'
  | 'NORMAL';

export interface IoTAlertDecision {
  alertId: string | null;
  shouldAlert: boolean;
  buzzer: 0 | 2 | 3;
  alertReason: IoTAlertReason;
  fresh: boolean;
  alertAgeSec: number | null;
}

export interface AlertEventRecord {
  alertKey: string;
  eventId: string;
  clusterId: string | null;
  alertType: AlertType;
  severity: 1 | 2 | 3;
  title: string;
  summary: string;
  mag: number;
  magType: string;
  lat: number;
  lon: number;
  depth: number;
  place: string;
  originMs: number;
  createdMs: number;
  expiresMs: number;
  dispatchedChannels: string[];
}

export interface IngestionAlertCandidate {
  event: StoredQuake;
  escalated: boolean;
  previousMainMag?: number;
}

/**
 * Pure, deterministic IoT alerting policy.
 * - Never triggers buzzer when feed is stale or missing.
 * - Never triggers mainshock shaking buzzer on old/backfilled events (> 30 min).
 * - Never triggers buzzer on low-threshold WATCH (high FP silent tier).
 * - Always emits a deterministic alertId so ESP32/clients deduplicate and alert ONCE.
 */
export function evaluateIoTAlert(params: {
  event: Pick<StoredQuake, 'id' | 'mag' | 'timeMs'> | null;
  estimatedMmi: number;
  epicentralDistKm: number;
  watchLevel: 'MONITOR' | 'WATCH' | 'ELEVATED' | null;
  stale: boolean;
  nowMs: number;
}): IoTAlertDecision {
  const { event, estimatedMmi, epicentralDistKm, watchLevel, stale, nowMs } = params;
  if (stale || !event) {
    return {
      alertId: null,
      shouldAlert: false,
      buzzer: 0,
      alertReason: 'STALE_OR_NO_DATA',
      fresh: false,
      alertAgeSec: null,
    };
  }

  const ageMs = nowMs - event.timeMs;
  const ageSec = Math.max(0, Math.round(ageMs / 1000));
  const freshMainshock = ageMs >= -60_000 && ageMs <= MAINSHOCK_FRESH_MS;
  const freshSequence = ageMs >= -60_000 && ageMs <= ELEVATED_FRESH_MS;

  if (freshMainshock && (estimatedMmi >= 5.0 || (event.mag >= CRITICAL_MAINSHOCK_MAG && epicentralDistKm <= 500))) {
    return {
      alertId: `shake:${event.id}`,
      shouldAlert: true,
      buzzer: 3,
      alertReason: 'SHAKE_CRITICAL',
      fresh: true,
      alertAgeSec: ageSec,
    };
  }

  if (freshMainshock && (estimatedMmi >= 4.0 || (event.mag >= MAJOR_MAINSHOCK_MAG && epicentralDistKm <= 300))) {
    return {
      alertId: `shake:${event.id}`,
      shouldAlert: true,
      buzzer: 2,
      alertReason: 'SHAKE_ALERT',
      fresh: true,
      alertAgeSec: ageSec,
    };
  }

  if (freshSequence && watchLevel === 'ELEVATED' && (epicentralDistKm <= 300 || estimatedMmi >= 3.0)) {
    return {
      alertId: `elevated:${event.id}`,
      shouldAlert: true,
      buzzer: 2,
      alertReason: 'AFTERSHOCK_ELEVATED',
      fresh: freshMainshock,
      alertAgeSec: ageSec,
    };
  }

  if (watchLevel === 'WATCH') {
    return {
      alertId: null,
      shouldAlert: false,
      buzzer: 0,
      alertReason: 'WATCH_SILENT',
      fresh: freshMainshock,
      alertAgeSec: ageSec,
    };
  }

  if (!freshMainshock && (estimatedMmi >= 4.0 || event.mag >= MAJOR_MAINSHOCK_MAG)) {
    return {
      alertId: null,
      shouldAlert: false,
      buzzer: 0,
      alertReason: 'HISTORICAL_SILENT',
      fresh: false,
      alertAgeSec: ageSec,
    };
  }

  return {
    alertId: null,
    shouldAlert: false,
    buzzer: 0,
    alertReason: 'NORMAL',
    fresh: freshMainshock,
    alertAgeSec: ageSec,
  };
}

export interface IoTCandidateRank {
  /** 3 = fresh critical shaking, 2 = fresh alert shaking, 1 = fresh event, 0 = historical */
  tier: 0 | 1 | 2 | 3;
  estimatedMmi: number;
  timeMs: number;
}

/**
 * Rank candidate events for ESP32 /api/iot/status selection when no eventId is passed.
 * Ensures a fresh actionable shaking alert is never masked by an older higher-MMI event.
 */
export function rankIoTCandidate(params: {
  mag: number;
  timeMs: number;
  estimatedMmi: number;
  epicentralDistKm: number;
  nowMs: number;
}): IoTCandidateRank {
  const { mag, timeMs, estimatedMmi, epicentralDistKm, nowMs } = params;
  const ageMs = nowMs - timeMs;
  const freshMainshock = ageMs >= -60_000 && ageMs <= MAINSHOCK_FRESH_MS;

  let tier: 0 | 1 | 2 | 3 = 0;
  if (freshMainshock && (estimatedMmi >= 5.0 || (mag >= CRITICAL_MAINSHOCK_MAG && epicentralDistKm <= 500))) {
    tier = 3;
  } else if (freshMainshock && (estimatedMmi >= 4.0 || (mag >= MAJOR_MAINSHOCK_MAG && epicentralDistKm <= 300))) {
    tier = 2;
  } else if (freshMainshock && estimatedMmi >= 2.5) {
    tier = 1;
  }

  return { tier, estimatedMmi, timeMs };
}

export function compareIoTCandidateRanks(a: IoTCandidateRank, b: IoTCandidateRank): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  if (Math.abs(a.estimatedMmi - b.estimatedMmi) > 1e-6) return a.estimatedMmi - b.estimatedMmi;
  return a.timeMs - b.timeMs;
}

/**
 * Derive deduplicated regional alert records from newly ingested events.
 * Filters out historical/backfilled catalog events automatically.
 */
export function buildIngestionAlerts(
  candidates: IngestionAlertCandidate[],
  nowMs: number
): AlertEventRecord[] {
  const alerts: AlertEventRecord[] = [];
  for (const { event: ev, escalated, previousMainMag } of candidates) {
    const ageMs = nowMs - ev.timeMs;
    if (ageMs < -60_000) continue;

    if (escalated && ageMs <= ESCALATION_FRESH_MS) {
      const prevStr = previousMainMag != null ? ` (เดิม M${previousMainMag.toFixed(1)})` : '';
      alerts.push({
        alertKey: `escalation:${ev.clusterId ?? ev.id}:${ev.id}`,
        eventId: ev.id,
        clusterId: ev.clusterId,
        alertType: 'ESCALATION',
        severity: ev.mag >= 6.0 ? 3 : 2,
        title: `ยกระดับเหตุหลัก ${ev.magType} ${ev.mag.toFixed(1)}`,
        summary: `พบเหตุขนาดใหญ่กว่าเหตุหลักเดิม${prevStr} ที่ ${ev.place} ลึก ${ev.depth.toFixed(1)} กม.`,
        mag: ev.mag,
        magType: ev.magType,
        lat: ev.lat,
        lon: ev.lon,
        depth: ev.depth,
        place: ev.place,
        originMs: ev.timeMs,
        createdMs: nowMs,
        expiresMs: ev.timeMs + 24 * 60 * 60 * 1000,
        dispatchedChannels: [],
      });
    }

    if (ev.mag >= MAJOR_MAINSHOCK_MAG && ageMs <= MAINSHOCK_FRESH_MS) {
      alerts.push({
        alertKey: `mainshock:${ev.id}`,
        eventId: ev.id,
        clusterId: ev.clusterId,
        alertType: 'MAINSHOCK_MAJOR',
        severity: ev.mag >= CRITICAL_MAINSHOCK_MAG ? 3 : 2,
        title: `แผ่นดินไหวขนาดใหญ่ ${ev.magType} ${ev.mag.toFixed(1)}`,
        summary: `ตรวจพบเหตุสดที่ ${ev.place} ลึก ${ev.depth.toFixed(1)} กม. (แหล่ง ${ev.source})`,
        mag: ev.mag,
        magType: ev.magType,
        lat: ev.lat,
        lon: ev.lon,
        depth: ev.depth,
        place: ev.place,
        originMs: ev.timeMs,
        createdMs: nowMs,
        expiresMs: ev.timeMs + 6 * 60 * 60 * 1000,
        dispatchedChannels: [],
      });
    }
  }
  return alerts;
}

export function buildElevatedAlert(prediction: PredictionResult, nowMs: number): AlertEventRecord | null {
  const watch = prediction.mlComparison.watch;
  const ev = prediction.event;
  if (!watch || watch.level !== 'ELEVATED' || prediction.mlComparison.stale) return null;
  const ageMs = nowMs - ev.timeMs;
  if (ageMs < -60_000 || ageMs > ELEVATED_FRESH_MS) return null;
  const probPct = (watch.probability * 100).toFixed(1);
  return {
    alertKey: `elevated:${ev.id}`,
    eventId: ev.id,
    clusterId: ev.id,
    alertType: 'AFTERSHOCK_ELEVATED',
    severity: watch.probability >= 0.65 ? 3 : 2,
    title: `เฝ้าระวังอาฟเตอร์ช็อกระดับสูง (${probPct}%)`,
    summary: `หลังเหตุ ${ev.magType} ${ev.mag.toFixed(1)} ที่ ${ev.place} โอกาสอาฟเตอร์ช็อก M≥4 ภายใน 48 ชม. หลังเหตุหลัก ${probPct}%`,
    mag: ev.mag,
    magType: ev.magType,
    lat: ev.lat,
    lon: ev.lon,
    depth: ev.depth,
    place: ev.place,
    originMs: ev.timeMs,
    createdMs: nowMs,
    expiresMs: ev.timeMs + ELEVATED_FRESH_MS,
    dispatchedChannels: [],
  };
}

export async function recordAlertEvents(db: D1Database, alerts: AlertEventRecord[]): Promise<number> {
  if (!alerts.length) return 0;
  let inserted = 0;
  for (const a of alerts) {
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO alert_events
         (alert_key, event_id, cluster_id, alert_type, severity, title, summary,
          mag, mag_type, lat, lon, depth, place, origin_ms, created_ms, expires_ms, dispatched_channels)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        a.alertKey,
        a.eventId,
        a.clusterId,
        a.alertType,
        a.severity,
        a.title,
        a.summary,
        a.mag,
        a.magType,
        a.lat,
        a.lon,
        a.depth,
        a.place,
        a.originMs,
        a.createdMs,
        a.expiresMs,
        JSON.stringify(a.dispatchedChannels)
      )
      .run();
    if (res.meta?.changes) inserted += res.meta.changes;
  }
  return inserted;
}
