import type { PredictionResult, StoredQuake } from '../types';

export const MAINSHOCK_FRESH_MS = 30 * 60 * 1000;
export const ESCALATION_FRESH_MS = 60 * 60 * 1000;
export const ELEVATED_FRESH_MS = 48 * 60 * 60 * 1000;
export const MAJOR_MAINSHOCK_MAG = 5.5;
export const CRITICAL_MAINSHOCK_MAG = 6.5;
export const DEFAULT_SAFETY_MARGIN_SEC = 5;
/**
 * Conservative downstream delivery fallback (15s ESP32 poll interval + 5s network/TLS margin).
 * NOTE: remainingSSec ALREADY subtracts upstream origin-to-Worker receipt time, so NEVER pass
 * origin-to-receipt latency here or upstream delay gets double-counted.
 */
export const FALLBACK_DOWNSTREAM_LATENCY_SEC = 20;
/** Kept as an alias for older imports. */
export const FALLBACK_SYSTEM_LATENCY_SEC = FALLBACK_DOWNSTREAM_LATENCY_SEC;

export type AlertType = 'MAINSHOCK_MAJOR' | 'ESCALATION' | 'AFTERSHOCK_ELEVATED';

export type IoTDeliveryPhase = 'PRE_ARRIVAL' | 'POST_ARRIVAL' | 'SEQUENCE_FORECAST' | 'NONE';

export type IoTAlertReason =
  | 'STALE_OR_NO_DATA'
  | 'SHAKE_CRITICAL'
  | 'SHAKE_ALERT'
  | 'SHAKE_POST_ARRIVAL'
  | 'AFTERSHOCK_ELEVATED'
  | 'WATCH_SILENT'
  | 'HISTORICAL_SILENT'
  | 'NORMAL';

export interface IoTAlertDecision {
  alertId: string | null;
  shouldAlert: boolean;
  buzzer: 0 | 2 | 3;
  alertReason: IoTAlertReason;
  deliveryPhase: IoTDeliveryPhase;
  preArrivalWarning: boolean;
  remainingSSec: number | null;
  blindZone: boolean | null;
  latched: boolean;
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

export interface ElevatedLatchState {
  latched: boolean;
  activeUntilMs: number | null;
  firstElevatedAtMs: number | null;
  maxProbability: number | null;
}

/**
 * Pure, deterministic IoT alerting policy.
 * - Never triggers buzzer when feed is stale or missing.
 * - Never triggers mainshock pre-arrival buzzer after S-wave arrival or inside the blind zone.
 * - Distinguishes PRE_ARRIVAL warning from POST_ARRIVAL detected impact honestly.
 * - Applies persisted 48h ELEVATED latch so a brief dip back to WATCH doesn't drop protection.
 * - Encodes severity into shaking alertId (`shake:{id}:s{severity}`) so Warning -> Critical escalations re-alert once.
 */
export function evaluateIoTAlert(params: {
  event: Pick<StoredQuake, 'id' | 'mag' | 'timeMs'> | null;
  estimatedMmi: number;
  epicentralDistKm: number;
  watchLevel: 'MONITOR' | 'WATCH' | 'ELEVATED' | null;
  stale: boolean;
  nowMs: number;
  remainingSSec?: number;
  blindZone?: boolean;
  /** Downstream Worker -> ESP32 delivery + processing latency (seconds). Never pass origin->receipt here. */
  downstreamLatencySec?: number;
  /** @deprecated Use downstreamLatencySec. */
  systemLatencySec?: number;
  safetyMarginSec?: number;
  elevatedLatched?: boolean;
}): IoTAlertDecision {
  const {
    event,
    estimatedMmi,
    epicentralDistKm,
    watchLevel,
    stale,
    nowMs,
    remainingSSec,
    blindZone,
    downstreamLatencySec,
    systemLatencySec,
    safetyMarginSec = DEFAULT_SAFETY_MARGIN_SEC,
    elevatedLatched = false,
  } = params;
  const effectiveDownstreamSec = downstreamLatencySec ?? systemLatencySec ?? FALLBACK_DOWNSTREAM_LATENCY_SEC;

  if (stale || !event) {
    return {
      alertId: null,
      shouldAlert: false,
      buzzer: 0,
      alertReason: 'STALE_OR_NO_DATA',
      deliveryPhase: 'NONE',
      preArrivalWarning: false,
      remainingSSec: null,
      blindZone: null,
      latched: false,
      fresh: false,
      alertAgeSec: null,
    };
  }

  const ageMs = nowMs - event.timeMs;
  const ageSec = Math.max(0, Math.round(ageMs / 1000));
  const freshMainshock = ageMs >= -60_000 && ageMs <= MAINSHOCK_FRESH_MS;
  const freshSequence = ageMs >= -60_000 && ageMs <= ELEVATED_FRESH_MS;
  const normRemainingS = remainingSSec !== undefined ? Math.max(0, Number(remainingSSec.toFixed(1))) : null;
  const normBlind = blindZone ?? null;
  const canPreWarn =
    normRemainingS !== null &&
    normBlind !== true &&
    normRemainingS > effectiveDownstreamSec + safetyMarginSec;

  const isCriticalShake =
    freshMainshock && (estimatedMmi >= 5.0 || (event.mag >= CRITICAL_MAINSHOCK_MAG && epicentralDistKm <= 500));
  const isAlertShake =
    freshMainshock && (estimatedMmi >= 4.0 || (event.mag >= MAJOR_MAINSHOCK_MAG && epicentralDistKm <= 300));

  if (isCriticalShake || isAlertShake) {
    const severity: 2 | 3 = isCriticalShake ? 3 : 2;
    if (canPreWarn) {
      return {
        alertId: `shake:${event.id}:s${severity}`,
        shouldAlert: true,
        buzzer: severity,
        alertReason: isCriticalShake ? 'SHAKE_CRITICAL' : 'SHAKE_ALERT',
        deliveryPhase: 'PRE_ARRIVAL',
        preArrivalWarning: true,
        remainingSSec: normRemainingS,
        blindZone: normBlind,
        latched: false,
        fresh: true,
        alertAgeSec: ageSec,
      };
    }
    return {
      alertId: `impact:${event.id}:s${severity}`,
      shouldAlert: false,
      buzzer: 0,
      alertReason: 'SHAKE_POST_ARRIVAL',
      deliveryPhase: 'POST_ARRIVAL',
      preArrivalWarning: false,
      remainingSSec: normRemainingS,
      blindZone: normBlind,
      latched: false,
      fresh: true,
      alertAgeSec: ageSec,
    };
  }

  const effectiveElevated = watchLevel === 'ELEVATED' || elevatedLatched;
  if (freshSequence && effectiveElevated && (epicentralDistKm <= 300 || estimatedMmi >= 3.0)) {
    return {
      alertId: `elevated:${event.id}`,
      shouldAlert: true,
      buzzer: 2,
      alertReason: 'AFTERSHOCK_ELEVATED',
      deliveryPhase: 'SEQUENCE_FORECAST',
      preArrivalWarning: false,
      remainingSSec: normRemainingS,
      blindZone: normBlind,
      latched: elevatedLatched,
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
      deliveryPhase: 'NONE',
      preArrivalWarning: false,
      remainingSSec: normRemainingS,
      blindZone: normBlind,
      latched: false,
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
      deliveryPhase: 'NONE',
      preArrivalWarning: false,
      remainingSSec: normRemainingS,
      blindZone: normBlind,
      latched: false,
      fresh: false,
      alertAgeSec: ageSec,
    };
  }

  return {
    alertId: null,
    shouldAlert: false,
    buzzer: 0,
    alertReason: 'NORMAL',
    deliveryPhase: 'NONE',
    preArrivalWarning: false,
    remainingSSec: normRemainingS,
    blindZone: normBlind,
    latched: false,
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

export function buildElevatedAlert(
  prediction: PredictionResult,
  nowMs: number,
  options?: { latched?: boolean; maxProbability?: number }
): AlertEventRecord | null {
  const watch = prediction.mlComparison.watch;
  const ev = prediction.event;
  if (prediction.mlComparison.stale) return null;
  const isLatched = Boolean(options?.latched);
  if ((!watch || watch.level !== 'ELEVATED') && !isLatched) return null;
  const ageMs = nowMs - ev.timeMs;
  if (ageMs < -60_000 || ageMs > ELEVATED_FRESH_MS) return null;
  const prob = Math.max(watch?.probability ?? 0, options?.maxProbability ?? 0);
  const probPct = (prob * 100).toFixed(1);
  return {
    alertKey: `elevated:${ev.id}`,
    eventId: ev.id,
    clusterId: ev.id,
    alertType: 'AFTERSHOCK_ELEVATED',
    severity: prob >= 0.65 ? 3 : 2,
    title: `เฝ้าระวังอาฟเตอร์ช็อกระดับสูง (${probPct}%${isLatched ? ' · ค้างสถานะ 48 ชม.' : ''})`,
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

interface ElevatedLatchRow {
  sequence_id: string;
  first_elevated_at_ms: number;
  elevated_until_ms: number;
  max_probability: number;
  last_probability: number;
  model_version: string;
  alert_status: string;
  last_checked_ms: number;
}

/**
 * Persist and enforce the 48h ELEVATED latch in D1.
 * Once a sequence enters ELEVATED inside its 48h window, later dips back to
 * WATCH or MONITOR update last_probability/last_checked_ms ONLY — never clearing the latch.
 */
export async function upsertElevatedLatch(
  db: D1Database,
  params: {
    sequenceId: string;
    originMs: number;
    level: 'MONITOR' | 'WATCH' | 'ELEVATED' | null;
    probability: number;
    modelVersion: string;
    nowMs: number;
  }
): Promise<ElevatedLatchState> {
  const { sequenceId, originMs, level, probability, modelVersion, nowMs } = params;
  const ageMs = nowMs - originMs;
  const withinWindow = ageMs >= -60_000 && ageMs <= ELEVATED_FRESH_MS;
  const existing = await db
    .prepare('SELECT * FROM elevated_latches WHERE sequence_id = ?')
    .bind(sequenceId)
    .first<ElevatedLatchRow>();

  if (existing) {
    const expired = nowMs > existing.elevated_until_ms;
    const nextMax = Math.max(existing.max_probability, probability);
    const nextStatus = expired ? 'EXPIRED' : 'ACTIVE';
    await db
      .prepare(
        `UPDATE elevated_latches
         SET max_probability = ?, last_probability = ?, model_version = ?, alert_status = ?, last_checked_ms = ?
         WHERE sequence_id = ?`
      )
      .bind(nextMax, probability, modelVersion, nextStatus, nowMs, sequenceId)
      .run();
    return {
      latched: !expired,
      activeUntilMs: existing.elevated_until_ms,
      firstElevatedAtMs: existing.first_elevated_at_ms,
      maxProbability: nextMax,
    };
  }

  if (level === 'ELEVATED' && withinWindow) {
    const untilMs = originMs + ELEVATED_FRESH_MS;
    await db
      .prepare(
        `INSERT OR IGNORE INTO elevated_latches
         (sequence_id, first_elevated_at_ms, elevated_until_ms, max_probability, last_probability, model_version, alert_status, last_checked_ms)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
      )
      .bind(sequenceId, nowMs, untilMs, probability, probability, modelVersion, nowMs)
      .run();
    return {
      latched: true,
      activeUntilMs: untilMs,
      firstElevatedAtMs: nowMs,
      maxProbability: probability,
    };
  }

  return {
    latched: false,
    activeUntilMs: null,
    firstElevatedAtMs: null,
    maxProbability: null,
  };
}

/**
 * Revision-aware upsert into alert_events.
 * Keeps alert identity stable (alert_key) while updating authoritative magnitude,
 * location, severity, and summary whenever an upstream agency revises an event.
 * Increments revision ONLY on meaningful changes (severity, |dMag|>=0.05, depth/coords/place).
 */
export async function recordAlertEvents(db: D1Database, alerts: AlertEventRecord[]): Promise<number> {
  if (!alerts.length) return 0;
  let changed = 0;
  for (const a of alerts) {
    const res = await db
      .prepare(
        `INSERT INTO alert_events
         (alert_key, event_id, cluster_id, alert_type, severity, title, summary,
          mag, mag_type, lat, lon, depth, place, origin_ms, created_ms, updated_ms, revision, expires_ms, dispatched_channels)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(alert_key) DO UPDATE SET
           severity = MAX(alert_events.severity, excluded.severity),
           title = excluded.title,
           summary = excluded.summary,
           mag = excluded.mag,
           mag_type = excluded.mag_type,
           lat = excluded.lat,
           lon = excluded.lon,
           depth = excluded.depth,
           place = excluded.place,
           updated_ms = excluded.updated_ms,
           expires_ms = MAX(alert_events.expires_ms, excluded.expires_ms),
           revision = alert_events.revision + 1
         WHERE excluded.severity > alert_events.severity
            OR ABS(excluded.mag - alert_events.mag) >= 0.05
            OR ABS(excluded.depth - alert_events.depth) >= 1.0
            OR ABS(excluded.lat - alert_events.lat) >= 0.01
            OR ABS(excluded.lon - alert_events.lon) >= 0.01
            OR excluded.place != alert_events.place`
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
        a.createdMs,
        a.expiresMs,
        JSON.stringify(a.dispatchedChannels)
      )
      .run();
    if (res.meta?.changes) changed += res.meta.changes;
  }
  return changed;
}
