import type { AlertTier, AlertTierDecision, PredictionResult, StoredQuake } from '../types';

export const MAINSHOCK_FRESH_MS = 30 * 60 * 1000;
export const ESCALATION_FRESH_MS = 60 * 60 * 1000;
export const ELEVATED_FRESH_MS = 48 * 60 * 60 * 1000;
export const TWO_STAGE_LATCH_HOURS = 24;
export const WATCH_LATCH_HOURS = 6;
export const SAFETY_NET_MAG = 5.8;
export const SAFETY_NET_MAX_DEPTH_KM = 40;
export const SMALL_MAINSHOCK_GATE_MAG = 5.3;
export const TWO_STAGE_MIN_SUBEVENTS = 2;
export const WATCH_QUIET_ADVISORY_HOURS = 3;
export const MAJOR_MAINSHOCK_MAG = 5.5;
export const CRITICAL_MAINSHOCK_MAG = 6.5;
/** Clearly felt at the site. Distance alone never sounds the buzzer. */
export const FELT_MMI = 4;
export const STRONG_MMI = 5;
/** From this size a clearly felt quake sounds even when the news arrives after the shaking. */
export const POST_ARRIVAL_SOUND_MAG = 5;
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

/** NONE = this event is not expected to shake the site noticeably, or is no longer fresh. */
export type MainshockPhase = 'INCOMING' | 'TOO_LATE' | 'PASSED' | 'NONE';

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
  /** State of the detected event itself, kept separate from any aftershock alert. */
  mainshockPhase: MainshockPhase;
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
  latchHours?: number | null;
  reason?: string | null;
}

export interface AlertTierContext {
  mag: number;
  depthKm: number;
  prob48h: number;
  lowThreshold: number;
  highThreshold: number | null;
  hoursSinceMainshock: number;
  subEventsCount: number;
}

/**
 * Validated V8 3-tier aftershock alert policy (back-tested on 1,120 out-of-time mainshocks):
 *   - Val Precision 81.2%, Test Precision 82.7% (+10.3% over baseline), FP 48 -> 26 (-45.8%),
 *     M5.8-6.0 Recall 61.5% -> 84.6%, M6.1+ Recall 100% (24/24), WATCH Recall 97.9% (233/238).
 *
 * Rules:
 *   1. Safety Net: mag >= 5.8 && depth < 40 km -> ELEVATED (48h latch).
 *   2. High-confidence ML (prob >= T_high):
 *      - mag >= 5.3 or subEventsCount >= 1 -> ELEVATED (48h latch).
 *      - mag < 5.3 with 0 sub-events -> held in silent WATCH until first sub-event confirms.
 *   3. Two-Stage Upgrade: prob >= T_low && subEventsCount >= 2 -> ELEVATED (24h dynamic latch).
 *   4. WATCH zone: prob >= T_low -> WATCH (silent, 6h latch; quiet advisory if >= 3h with 0 sub-events).
 *   5. Otherwise -> NORMAL (0h latch).
 */
export function evaluateAlertTier(ctx: AlertTierContext): AlertTierDecision {
  const pct = Math.round(ctx.prob48h * 100);
  const subCount = Math.max(0, Math.floor(ctx.subEventsCount));
  const quiet = ctx.hoursSinceMainshock >= WATCH_QUIET_ADVISORY_HOURS && subCount === 0;

  if (ctx.mag >= SAFETY_NET_MAG && ctx.depthKm < SAFETY_NET_MAX_DEPTH_KM) {
    return {
      tier: 'ELEVATED',
      triggerCode: 'SAFETY_NET_SHALLOW_MAJOR',
      reason: `แผ่นดินไหวขนาดใหญ่และตื้น (ขนาด ${ctx.mag.toFixed(1)} ลึก ${Math.round(ctx.depthKm)} กม.) ควรระวังแรงสั่นตามมา`,
      latchHours: 48,
      quietAdvisory: false,
      subEventsCount: subCount,
    };
  }

  const meetsHigh = ctx.highThreshold !== null && ctx.highThreshold < 1 && ctx.prob48h >= ctx.highThreshold;
  if (meetsHigh) {
    if (ctx.mag >= SMALL_MAINSHOCK_GATE_MAG || subCount >= 1) {
      return {
        tier: 'ELEVATED',
        triggerCode: 'ML_HIGH_CONFIDENCE',
        reason:
          ctx.mag < SMALL_MAINSHOCK_GATE_MAG
            ? `โอกาสเกิดแรงสั่นตามมาสูง (${pct}%) และเริ่มพบแรงสั่นย่อยแล้ว ${subCount} ครั้ง`
            : `โอกาสเกิดแรงสั่นตามมาสูง (${pct}%)`,
        latchHours: 48,
        quietAdvisory: false,
        subEventsCount: subCount,
      };
    }
    return {
      tier: 'WATCH',
      triggerCode: 'WATCH_SMALL_AWAITING_SUBEVENT',
      reason: quiet
        ? `ยังไม่พบแรงสั่นตามมาใน 3 ชม. แรก — จับตาดูเงียบ ๆ ก่อนยังไม่ส่งเสียงเตือน`
        : `แผ่นดินไหวขนาดกลาง (${ctx.mag.toFixed(1)}) — รอเช็กแรงสั่นย่อยก่อนเปิดเสียงเตือน`,
      latchHours: WATCH_LATCH_HOURS,
      quietAdvisory: quiet,
      subEventsCount: subCount,
    };
  }

  if (ctx.prob48h >= ctx.lowThreshold) {
    if (subCount >= TWO_STAGE_MIN_SUBEVENTS) {
      return {
        tier: 'ELEVATED',
        triggerCode: 'TWO_STAGE_SUBEVENT_UPGRADE',
        reason: `พบแรงสั่นตามมาแล้ว ${subCount} ครั้ง โอกาสเกิดซ้ำสูงขึ้น`,
        latchHours: TWO_STAGE_LATCH_HOURS,
        quietAdvisory: false,
        subEventsCount: subCount,
      };
    }
    return {
      tier: 'WATCH',
      triggerCode: quiet ? 'WATCH_QUIET_ADVISORY' : 'WATCH_MONITORING',
      reason: quiet
        ? `ยังไม่พบแรงสั่นตามมาใน 3 ชม. แรก แนวโน้มความเสี่ยงเริ่มลดลง`
        : `โอกาสเกิดแรงสั่นตามมา ${pct}% — กำลังจับตาดูและรอข้อมูลยืนยันใน 3 ชม.`,
      latchHours: WATCH_LATCH_HOURS,
      quietAdvisory: quiet,
      subEventsCount: subCount,
    };
  }

  return {
    tier: 'NORMAL',
    triggerCode: 'LOW_RISK',
    reason: 'โอกาสเกิดแรงสั่นตามมาต่ำ ใช้ชีวิตได้ตามปกติ',
    latchHours: 0,
    quietAdvisory: false,
    subEventsCount: subCount,
  };
}

/**
 * Pure, deterministic IoT alerting policy.
 * - Never triggers buzzer when feed is stale or missing.
 * - Mainshock and aftershock alerts sound only where the mainshock should be clearly felt (MMI >= FELT_MMI).
 * - Never claims a pre-arrival warning after S-wave arrival or inside the blind zone. A clearly felt M5+
 *   still sounds once then, as news of what happened, under the same alertId as a warning would have had.
 * - Distinguishes PRE_ARRIVAL warning from POST_ARRIVAL detected impact honestly.
 * - After the S-wave has passed, falls through to the aftershock decision: the first minutes
 *   carry the highest aftershock rate and must not be masked by the finished mainshock.
 * - Applies persisted 48h ELEVATED latch so a brief dip back to WATCH doesn't drop protection.
 * - Encodes severity into shaking alertId (`shake:{id}:s{severity}`) so Warning -> Critical escalations re-alert once.
 */
export function evaluateIoTAlert(params: {
  event: Pick<StoredQuake, 'id' | 'mag' | 'timeMs'> | null;
  estimatedMmi: number;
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
  /** Site policy only: judge the event by this shaking value instead of the median estimate. */
  siteMmiOnly?: number;
}): IoTAlertDecision {
  const {
    event,
    estimatedMmi,
    watchLevel,
    stale,
    nowMs,
    remainingSSec,
    blindZone,
    downstreamLatencySec,
    systemLatencySec,
    safetyMarginSec = DEFAULT_SAFETY_MARGIN_SEC,
    elevatedLatched = false,
    siteMmiOnly,
  } = params;
  const effectiveDownstreamSec = downstreamLatencySec ?? systemLatencySec ?? FALLBACK_DOWNSTREAM_LATENCY_SEC;

  if (stale || !event) {
    return {
      alertId: null,
      shouldAlert: false,
      buzzer: 0,
      alertReason: 'STALE_OR_NO_DATA',
      deliveryPhase: 'NONE',
      mainshockPhase: 'NONE',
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

  const v8 = siteMmiOnly === undefined;
  const shakeMmi = siteMmiOnly ?? estimatedMmi;
  const isCriticalShake =
    freshMainshock && shakeMmi >= STRONG_MMI;
  const isAlertShake =
    freshMainshock && shakeMmi >= FELT_MMI;

  const effectiveElevated = watchLevel === 'ELEVATED' || elevatedLatched;
  const aftershockAlert =
    freshSequence && effectiveElevated && (!v8 || estimatedMmi >= FELT_MMI);

  const mainshockPhase: MainshockPhase = !(isCriticalShake || isAlertShake)
    ? 'NONE'
    : canPreWarn
      ? 'INCOMING'
      : normRemainingS !== null && normRemainingS > 0
        ? 'TOO_LATE'
        : 'PASSED';

  if ((isCriticalShake || isAlertShake) && (canPreWarn || !aftershockAlert)) {
    const severity: 2 | 3 = isCriticalShake ? 3 : 2;
    if (canPreWarn) {
      return {
        alertId: `shake:${event.id}:s${severity}`,
        shouldAlert: true,
        buzzer: severity,
        alertReason: isCriticalShake ? 'SHAKE_CRITICAL' : 'SHAKE_ALERT',
        deliveryPhase: 'PRE_ARRIVAL',
        mainshockPhase,
        preArrivalWarning: true,
        remainingSSec: normRemainingS,
        blindZone: normBlind,
        latched: false,
        fresh: true,
        alertAgeSec: ageSec,
      };
    }
    const sounds = event.mag >= POST_ARRIVAL_SOUND_MAG;
    return {
      alertId: `${sounds ? 'shake' : 'impact'}:${event.id}:s${severity}`,
      shouldAlert: sounds,
      buzzer: sounds ? severity : 0,
      alertReason: 'SHAKE_POST_ARRIVAL',
      deliveryPhase: 'POST_ARRIVAL',
      mainshockPhase,
      preArrivalWarning: false,
      remainingSSec: normRemainingS,
      blindZone: normBlind,
      latched: false,
      fresh: true,
      alertAgeSec: ageSec,
    };
  }

  if (aftershockAlert) {
    return {
      alertId: `elevated:${event.id}`,
      shouldAlert: true,
      buzzer: 2,
      alertReason: 'AFTERSHOCK_ELEVATED',
      deliveryPhase: 'SEQUENCE_FORECAST',
      mainshockPhase,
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
      mainshockPhase,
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
      mainshockPhase,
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
    mainshockPhase,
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
  timeMs: number;
  estimatedMmi: number;
  nowMs: number;
}): IoTCandidateRank {
  const { timeMs, estimatedMmi, nowMs } = params;
  const ageMs = nowMs - timeMs;
  const freshMainshock = ageMs >= -60_000 && ageMs <= MAINSHOCK_FRESH_MS;

  let tier: 0 | 1 | 2 | 3 = 0;
  if (freshMainshock && estimatedMmi >= STRONG_MMI) {
    tier = 3;
  } else if (freshMainshock && estimatedMmi >= FELT_MMI) {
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
  options?: { latched?: boolean; maxProbability?: number; latchHours?: number; activeUntilMs?: number | null; reason?: string | null }
): AlertEventRecord | null {
  const watch = prediction.mlComparison.watch;
  const policy = prediction.mlComparison.alertPolicy;
  const ev = prediction.event;
  if (prediction.mlComparison.stale) return null;
  const isLatched = Boolean(options?.latched);
  const policyElevated = policy ? policy.tier === 'ELEVATED' : watch?.level === 'ELEVATED';
  if (!policyElevated && !isLatched) return null;
  const ageMs = nowMs - ev.timeMs;
  if (ageMs < -60_000 || ageMs > ELEVATED_FRESH_MS) return null;
  const prob = Math.max(watch?.probability ?? 0, options?.maxProbability ?? 0);
  const probPct = (prob * 100).toFixed(1);
  const latchHours = options?.latchHours ?? (policy?.latchHours && policy.latchHours > 0 ? policy.latchHours : 48);
  const expiresMs = options?.activeUntilMs ?? Math.min(ev.timeMs + ELEVATED_FRESH_MS, nowMs + latchHours * 3_600_000);
  const reasonNote = options?.reason || policy?.reason || null;
  return {
    alertKey: `elevated:${ev.id}`,
    eventId: ev.id,
    clusterId: ev.id,
    alertType: 'AFTERSHOCK_ELEVATED',
    severity: prob >= 0.65 || policy?.triggerCode === 'SAFETY_NET_SHALLOW_MAJOR' ? 3 : 2,
    title: `เฝ้าระวังอาฟเตอร์ช็อกระดับสูง (${probPct}%${isLatched ? ` · ค้างสถานะ ${latchHours} ชม.` : ''})`,
    summary: reasonNote
      ? `หลังเหตุ ${ev.magType} ${ev.mag.toFixed(1)} ที่ ${ev.place} — ${reasonNote}`
      : `หลังเหตุ ${ev.magType} ${ev.mag.toFixed(1)} ที่ ${ev.place} โอกาสอาฟเตอร์ช็อก M≥4 ภายใน 48 ชม. หลังเหตุหลัก ${probPct}%`,
    mag: ev.mag,
    magType: ev.magType,
    lat: ev.lat,
    lon: ev.lon,
    depth: ev.depth,
    place: ev.place,
    originMs: ev.timeMs,
    createdMs: nowMs,
    expiresMs,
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
  alert_tier?: string;
  latch_hours?: number;
  reason?: string;
}

/**
 * Persist and enforce the dynamic ELEVATED latch in D1 (48h for Safety Net / ML High;
 * 24h for Two-Stage sub-event upgrade, capped at origin + 48h).
 * Once a sequence enters ELEVATED inside its window, later dips back to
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
    latchHours?: number;
    alertTier?: AlertTier;
    reason?: string;
  }
): Promise<ElevatedLatchState> {
  const {
    sequenceId,
    originMs,
    level,
    probability,
    modelVersion,
    nowMs,
    latchHours = 48,
    alertTier = 'ELEVATED',
    reason = '',
  } = params;
  const ageMs = nowMs - originMs;
  const withinWindow = ageMs >= -60_000 && ageMs <= ELEVATED_FRESH_MS;
  const computeUntilMs = (hrs: number) =>
    hrs >= 48
      ? originMs + ELEVATED_FRESH_MS
      : Math.min(originMs + ELEVATED_FRESH_MS, nowMs + Math.max(1, hrs) * 3_600_000);

  const existing = await db
    .prepare('SELECT * FROM elevated_latches WHERE sequence_id = ?')
    .bind(sequenceId)
    .first<ElevatedLatchRow>();

  if (existing && typeof existing.elevated_until_ms === 'number') {
    const canExtend = level === 'ELEVATED' && withinWindow;
    const nextUntilMs = canExtend
      ? Math.max(existing.elevated_until_ms, computeUntilMs(latchHours))
      : existing.elevated_until_ms;
    const nextLatchHours = canExtend
      ? Math.max(existing.latch_hours ?? 48, latchHours)
      : (existing.latch_hours ?? 48);
    const nextReason = canExtend && reason ? reason : (existing.reason ?? reason);
    const expired = nowMs > nextUntilMs;
    const nextMax = Math.max(existing.max_probability, probability);
    const nextStatus = expired ? 'EXPIRED' : 'ACTIVE';
    try {
      await db
        .prepare(
          `UPDATE elevated_latches
           SET max_probability = ?, last_probability = ?, model_version = ?, alert_status = ?, last_checked_ms = ?,
               elevated_until_ms = ?, alert_tier = ?, latch_hours = ?, reason = ?
           WHERE sequence_id = ?`
        )
        .bind(nextMax, probability, modelVersion, nextStatus, nowMs, nextUntilMs, alertTier, nextLatchHours, nextReason, sequenceId)
        .run();
    } catch {
      // Zero-downtime fallback before migration 0005 is applied on remote D1
      await db
        .prepare(
          `UPDATE elevated_latches
           SET max_probability = ?, last_probability = ?, model_version = ?, alert_status = ?, last_checked_ms = ?
           WHERE sequence_id = ?`
        )
        .bind(nextMax, probability, modelVersion, nextStatus, nowMs, sequenceId)
        .run();
    }
    return {
      latched: !expired,
      activeUntilMs: nextUntilMs,
      firstElevatedAtMs: existing.first_elevated_at_ms,
      maxProbability: nextMax,
      latchHours: nextLatchHours,
      reason: nextReason || null,
    };
  }

  if (level === 'ELEVATED' && withinWindow) {
    const untilMs = computeUntilMs(latchHours);
    try {
      await db
        .prepare(
          `INSERT OR IGNORE INTO elevated_latches
           (sequence_id, first_elevated_at_ms, elevated_until_ms, max_probability, last_probability, model_version, alert_status, last_checked_ms, alert_tier, latch_hours, reason)
           VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`
        )
        .bind(sequenceId, nowMs, untilMs, probability, probability, modelVersion, nowMs, alertTier, latchHours, reason)
        .run();
    } catch {
      await db
        .prepare(
          `INSERT OR IGNORE INTO elevated_latches
           (sequence_id, first_elevated_at_ms, elevated_until_ms, max_probability, last_probability, model_version, alert_status, last_checked_ms)
           VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
        )
        .bind(sequenceId, nowMs, untilMs, probability, probability, modelVersion, nowMs)
        .run();
    }
    return {
      latched: true,
      activeUntilMs: untilMs,
      firstElevatedAtMs: nowMs,
      maxProbability: probability,
      latchHours,
      reason: reason || null,
    };
  }

  return {
    latched: false,
    activeUntilMs: null,
    firstElevatedAtMs: null,
    maxProbability: null,
    latchHours: null,
    reason: null,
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
