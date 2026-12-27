import { parseMotion, type MotionEnv } from './services/motion';
export { MotionStream } from './services/motion';
import {
  DEFAULT_SAFETY_MARGIN_SEC,
  ELEVATED_FRESH_MS,
  FALLBACK_DOWNSTREAM_LATENCY_SEC,
  FELT_MMI,
  buildElevatedAlert,
  buildIngestionAlerts,
  compareIoTCandidateRanks,
  evaluateIoTAlert,
  rankIoTCandidate,
  recordAlertEvents,
  upsertElevatedLatch,
  type AlertEventRecord,
  type IngestionAlertCandidate,
} from './services/alertEngine';
import {
  dispatchAlertNotifications,
  getNotificationChannelStatus,
  type NotificationEnv,
} from './services/notifier';
import { DELIVERY_KEEP_MS, handleLineEvents, lineConfigured, pushLineAlerts, verifyLineSignature, type LineEnv, type LineWebhookEvent } from './services/lineBot';
import {
  MAX_TEST_DELAY_SEC,
  isPushEndpoint,
  parseSubscription,
  pushWebAlerts,
  removeSubscription,
  replaceSubscription,
  saveSubscription,
  sendTestPush,
  webPushConfigured,
  type WebPushEnv,
} from './services/webPush';
import {
  MIN_P95_SAMPLES,
  classifyReceipt,
  estimateDownstreamLatencyP95Sec,
  estimateSourceLatencySec,
  recordReceipts,
  summarizeFeedLatency,
  type ReceiptLatencyRow,
} from './services/receipts';
import {
  recordProspectiveMtObservations,
  type MtObservationRecord,
} from './services/momentTensorLog';
import { primaryModelName } from './services/watch';
import { catalogEnd, historyStart, HOUR, inTrainingCatalog, localHistory, observationWindow, type HistoryRow } from './services/forecastContext';
import { feltInThailand, pushSites, recordSiteDecisions, siteAlertText, summarizeShadow, type ShadowRow } from './services/siteShadow';
import { classifyRegime, haversineKm, computeSiteImpact } from './services/seismic';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  assignClusterAndRole,
  deduplicateIncoming,
  isDuplicateEvent,
  shouldReplaceDuplicateFields,
} from './services/dedup';
import { fetchAllFeeds, isInAseanRegion } from './services/fetcher';
import { backtestMetrics, modelParams, runHybridPrediction, vs30Grid } from './services/mlInference';
import type { QuakeSource, SequenceRecord, StoredQuake, TectonicRegime } from './types';

const app = new Hono<{ Bindings: Env }>();

app.use(
  '/api/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
  })
);

function logJson(level: 'info' | 'error', payload: Record<string, unknown>): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, ...payload });
  if (level === 'error') console.error(line);
  else console.log(line);
}

function validateLatLon(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return 'Latitude must be between -90 and 90';
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) return 'Longitude must be between -180 and 180';
  return null;
}

/** Number() turns null and '' into 0, which silently means "0°N 0°E", so treat blanks as invalid. */
function toNumber(value: unknown, fallback = NaN): number {
  if (value === undefined) return fallback;
  if (typeof value === 'number') return value;
  return typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
}

/** Clamped numeric query value, or null when the caller sent something that is not a number. */
function queryNumber(raw: string | undefined, fallback: number, min: number, max: number): number | null {
  const value = toNumber(raw, fallback);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : null;
}

interface QuakeRow {
  id: string;
  source: string;
  merged_sources: string;
  mag: number;
  mag_type: string;
  lat: number;
  lon: number;
  depth: number;
  place: string;
  time_ms: number;
  updated_ms: number;
  cluster_id: string | null;
  role: string;
  is_provisional: number;
  detail_url: string | null;
}

interface SequenceRow {
  cluster_id: string;
  mainshock_id: string;
  main_mag: number;
  lat: number;
  lon: number;
  depth: number;
  tectonic_regime: string;
  watch_until_ms: number;
  updated_ms: number;
  escalation_history: string;
}

function rowToQuake(row: QuakeRow): StoredQuake {
  let merged: string[] = [row.source];
  try {
    const parsed = JSON.parse(row.merged_sources);
    if (Array.isArray(parsed) && parsed.length > 0) merged = parsed;
  } catch {
    // keep default
  }
  return {
    id: row.id,
    source: row.source as QuakeSource,
    mergedSources: merged,
    mag: row.mag,
    magType: row.mag_type,
    lat: row.lat,
    lon: row.lon,
    depth: row.depth,
    place: row.place,
    timeMs: row.time_ms,
    updatedMs: row.updated_ms,
    clusterId: row.cluster_id,
    role: row.role as StoredQuake['role'],
    isProvisional: row.is_provisional === 1,
    detailUrl: row.detail_url ?? undefined,
  };
}

function rowToSequence(row: SequenceRow): SequenceRecord {
  let history = [];
  try {
    history = JSON.parse(row.escalation_history);
  } catch {
    history = [];
  }
  return {
    clusterId: row.cluster_id,
    mainshockId: row.mainshock_id,
    mainMag: row.main_mag,
    lat: row.lat,
    lon: row.lon,
    depth: row.depth,
    tectonicRegime: row.tectonic_regime as TectonicRegime,
    watchUntilMs: row.watch_until_ms,
    updatedMs: row.updated_ms,
    escalationHistory: Array.isArray(history) ? history : [],
  };
}

/** The key a browser needs to subscribe; null while web push is not set up on this Worker. */
app.get('/api/push/config', (c) => {
  const env = c.env as unknown as WebPushEnv;
  return c.json({ publicKey: webPushConfigured(env) ? env.VAPID_PUBLIC_KEY!.trim() : null });
});

app.post('/api/push/subscribe', async (c) => {
  if (!webPushConfigured(c.env as unknown as WebPushEnv)) return c.json({ error: 'Web push is not configured' }, 503);
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const sub = parseSubscription(body?.subscription);
  if (!body || !sub) return c.json({ error: 'Invalid push subscription' }, 400);
  if (body.oldEndpoint !== undefined) {
    // Sent by the service worker, which does not know the location.
    const moved = isPushEndpoint(body.oldEndpoint) && await replaceSubscription(c.env.DB, body.oldEndpoint, sub, Date.now());
    return moved ? c.json({ ok: true }) : c.json({ error: 'Unknown subscription' }, 404);
  }
  const lat = toNumber(body.lat);
  const lon = toNumber(body.lon);
  const error = validateLatLon(lat, lon);
  if (error) return c.json({ error }, 400);
  const lang = body.lang === 'en' || body.lang === 'zh' ? body.lang : 'th';
  await saveSubscription(c.env.DB, sub, lat, lon, lang, Date.now());
  return c.json({ ok: true });
});

app.post('/api/push/unsubscribe', async (c) => {
  const body = await c.req.json().catch(() => null) as { endpoint?: unknown } | null;
  if (!isPushEndpoint(body?.endpoint)) return c.json({ error: 'Invalid endpoint' }, 400);
  await removeSubscription(c.env.DB, body.endpoint);
  return c.json({ ok: true });
});

/** Notifies the browser that asks. delaySec leaves time to close the page first. */
app.post('/api/push/test', async (c) => {
  const env = c.env as unknown as WebPushEnv;
  if (!webPushConfigured(env)) return c.json({ error: 'Web push is not configured' }, 503);
  const body = await c.req.json().catch(() => null) as { subscription?: unknown; delaySec?: unknown } | null;
  const sub = parseSubscription(body?.subscription);
  const delaySec = toNumber(body?.delaySec, 0);
  if (!sub || !(delaySec >= 0 && delaySec <= MAX_TEST_DELAY_SEC)) {
    return c.json({ error: `A subscription and a delaySec from 0 to ${MAX_TEST_DELAY_SEC} are required` }, 400);
  }
  const test = await sendTestPush(c.env.DB, sub.endpoint, sub.auth, env, Date.now(), delaySec);
  if (test.status === 'unknown') return c.json({ error: 'This browser is not subscribed' }, 404);
  if (test.status === 'too_soon') return c.json({ error: 'Wait a few seconds before testing again' }, 429);
  if (delaySec > 0) {
    c.executionCtx.waitUntil(test.run.then((res) => {
      if (res.result !== 'sent') logJson('error', { message: 'web_push_test_failed', ...res });
    }));
    return c.json({ ok: true, delaySec }, 202);
  }
  const res = await test.run;
  return res.result === 'sent' ? c.json({ ok: true }) : c.json({ error: `Push service refused: ${res.error}` }, 502);
});

const LATENCY_WINDOW_DAYS = 7;

type AckStatus = 'received' | 'accepted' | 'buzzer_fired' | 'muted';
const VALID_ACK_STATUSES = new Set<AckStatus>(['received', 'accepted', 'buzzer_fired', 'muted']);

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function getTrackingStartBySource(db: D1Database): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  try {
    const res = await db
      .prepare(
        `SELECT source, MIN(first_received_ms) AS tracking_start_ms
         FROM feed_receipts
         GROUP BY source`
      )
      .all<{ source: string; tracking_start_ms: number | null }>();
    for (const row of res.results ?? []) {
      const key = String(row.source || '').toUpperCase();
      const val = Number(row.tracking_start_ms);
      if (key && Number.isFinite(val)) out[key] = val;
    }
  } catch {
    // Table may not exist in older mocks
  }
  return out;
}

/**
 * Measure downstream Worker -> ESP32 delivery latency (p95) from alert_acks.
 * Upstream source latency (origin -> Worker receipt) is returned separately for SLA
 * monitoring ONLY and MUST NOT be subtracted from remainingSSec (already elapsed).
 */
async function getLatencySnapshot(db: D1Database, nowMs: number): Promise<{
  downstreamLatencySec: number;
  downstreamLatencySource: 'measured_ack_p95' | 'fallback_poll_20s';
  sourceLatencyP50Sec: number | null;
  sourceLatencyP95Sec: number | null;
  summary: ReturnType<typeof summarizeFeedLatency>;
}> {
  const sinceMs = nowMs - LATENCY_WINDOW_DAYS * 86_400_000;
  let summary: ReturnType<typeof summarizeFeedLatency> = [];
  let sourceLatencyP50Sec: number | null = null;
  let sourceLatencyP95Sec: number | null = null;
  try {
    const trackingStartBySource = await getTrackingStartBySource(db);
    const res = await db
      .prepare(
        `SELECT source, origin_ms, first_received_ms, published_ms,
                first_received_ms - origin_ms AS origin_to_receipt_ms
         FROM feed_receipts
         WHERE first_received_ms >= ?
         ORDER BY first_received_ms DESC, origin_ms DESC
         LIMIT 2000`
      )
      .bind(sinceMs)
      .all<ReceiptLatencyRow>();
    summary = summarizeFeedLatency(res.results ?? [], {
      trackingStartBySource,
      minP95Samples: MIN_P95_SAMPLES,
    });
    sourceLatencyP50Sec = estimateSourceLatencySec(summary, 'p50Sec', 3);
    sourceLatencyP95Sec = estimateSourceLatencySec(summary, 'p95Sec', MIN_P95_SAMPLES);
  } catch {
    // Keep empty summary in mock/read-only DBs
  }

  let ackP95Sec: number | null = null;
  try {
    const ackRes = await db
      .prepare(
        `SELECT delivery_lag_ms FROM alert_acks
         WHERE server_received_ms >= ? AND ack_status = 'received' AND delivery_lag_ms IS NOT NULL
         ORDER BY server_received_ms DESC LIMIT 500`
      )
      .bind(sinceMs)
      .all<{ delivery_lag_ms: number }>();
    ackP95Sec = estimateDownstreamLatencyP95Sec(
      (ackRes.results ?? []).map((r) => Number(r.delivery_lag_ms)),
      3
    );
  } catch {
    // Table may not exist in older mocks
  }

  if (ackP95Sec !== null) {
    return {
      downstreamLatencySec: ackP95Sec,
      downstreamLatencySource: 'measured_ack_p95',
      sourceLatencyP50Sec,
      sourceLatencyP95Sec,
      summary,
    };
  }
  return {
    downstreamLatencySec: FALLBACK_DOWNSTREAM_LATENCY_SEC,
    downstreamLatencySource: 'fallback_poll_20s',
    sourceLatencyP50Sec,
    sourceLatencyP95Sec,
    summary,
  };
}

function effectiveWatchLevel(
  prediction: Awaited<ReturnType<typeof liveForecast>>
): 'MONITOR' | 'WATCH' | 'ELEVATED' | null {
  if (prediction.mlComparison.stale) return null;
  const policy = prediction.mlComparison.alertPolicy;
  if (policy) {
    return policy.tier === 'NORMAL' ? 'MONITOR' : policy.tier;
  }
  return prediction.mlComparison.watch?.level ?? null;
}

/** 'shadow' (default): V8 decides and the site policy is only recorded. 'active': site policy decides. */
function sitePolicyActive(env: Env): boolean {
  return (env.SITE_ALERT_MODE as string | undefined) === 'active';
}

function decideIoTAlert(
  event: StoredQuake,
  forecast: Awaited<ReturnType<typeof liveForecast>>,
  latched: boolean, downstreamLatencySec: number, nowMs: number, active: boolean
) {
  const { siteImpact: site, siteHazard } = forecast;
  const useSite = active && siteHazard !== null; // outside the forecast window V8 stays in charge
  return evaluateIoTAlert({
    event,
    estimatedMmi: site.estimatedMmi,
    watchLevel: useSite
      ? siteHazard.tier === 'SOUND' ? 'ELEVATED' : siteHazard.tier === 'WATCH' ? 'WATCH' : 'MONITOR'
      : effectiveWatchLevel(forecast),
    stale: forecast.mlComparison.stale,
    nowMs,
    remainingSSec: site.remainingSSec,
    blindZone: site.blindZone,
    downstreamLatencySec,
    safetyMarginSec: DEFAULT_SAFETY_MARGIN_SEC,
    elevatedLatched: useSite ? false : latched,
    siteMmiOnly: useSite ? site.estimatedMmiUpper : undefined,
  });
}

async function runLatchCheck(
  db: D1Database,
  prediction: Awaited<ReturnType<typeof liveForecast>>,
  nowMs: number
) {
  const level = effectiveWatchLevel(prediction);
  const policy = prediction.mlComparison.alertPolicy;
  const latchHours = policy && policy.tier === 'ELEVATED' ? policy.latchHours : 48;
  try {
    return await upsertElevatedLatch(db, {
      sequenceId: prediction.event.id,
      originMs: prediction.event.timeMs,
      level,
      probability: prediction.mlComparison.watch?.probability ?? 0,
      modelVersion: primaryModelName,
      nowMs,
      latchHours,
      alertTier: policy?.tier ?? (level === 'ELEVATED' ? 'ELEVATED' : level === 'WATCH' ? 'WATCH' : 'NORMAL'),
      reason: policy?.reason ?? '',
    });
  } catch {
    return {
      latched: level === 'ELEVATED',
      activeUntilMs: null,
      firstElevatedAtMs: null,
      maxProbability: null,
      latchHours: level === 'ELEVATED' ? latchHours : null,
      reason: policy?.reason ?? null,
    };
  }
}

const FULL_RECHECK_INTERVAL_MS = 5 * 60_000;

interface IngestionCycleCache {
  fingerprint: string;
  status: string;
  lastFullRunMs: number;
}

const ingestionCacheByDb = new WeakMap<object, IngestionCycleCache>();

function computeFeedFingerprint(
  fetched: Awaited<ReturnType<typeof fetchAllFeeds>>,
  status: string
): string {
  // Exclude synthetic Date.now() updatedMs values (e.g., TMD RSS) so identical feeds hash identically.
  const parts = fetched.events
    .map((e) =>
      [
        e.source,
        e.id,
        e.mag,
        e.magType,
        e.lat,
        e.lon,
        e.depth,
        e.timeMs,
        e.sourceUpdatedMs ?? 0,
        e.publishedMs ?? 0,
        e.place,
        e.detailUrl ?? '',
      ].join('|')
    )
    .sort();
  const errKeys = Object.keys(fetched.errors).sort().join(',');
  const canonical = `${status}#${errKeys}#${parts.join('\n')}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + (i & 0xff)), 0x85ebca6b);
  }
  return `${canonical.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

async function writeIngestionRunHeartbeat(
  db: D1Database,
  nowMs: number,
  fetched: Awaited<ReturnType<typeof fetchAllFeeds>>,
  inserted: number,
  merged: number,
  status: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO ingestion_runs
       (ran_at_ms, usgs_count, emsc_count, tmd_count, inserted_count, merged_count, status, error_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      nowMs,
      fetched.counts.usgs,
      fetched.counts.emsc,
      fetched.counts.tmd,
      inserted,
      merged,
      status,
      Object.keys(fetched.errors).length ? JSON.stringify(fetched.errors) : null
    )
    .run();

  const nowUtc = new Date(nowMs);
  // The privacy notice promises delivery history is kept 7 days, so check every hour.
  if (nowUtc.getUTCMinutes() === 0) {
    try {
      await db.prepare('DELETE FROM line_deliveries WHERE sent_ms < ?').bind(nowMs - DELIVERY_KEEP_MS).run();
      await db.prepare('DELETE FROM push_deliveries WHERE sent_ms < ?').bind(nowMs - DELIVERY_KEEP_MS).run();
    } catch (err) {
      logJson('error', { message: 'deliveries_prune_failed', error: err instanceof Error ? err.message : String(err) });
    }
  }
  // Keep ingestion_runs bounded (30-day retention) once daily at 03:00 UTC.
  if (nowUtc.getUTCHours() === 3 && nowUtc.getUTCMinutes() === 0) {
    try {
      await db
        .prepare('DELETE FROM ingestion_runs WHERE ran_at_ms < ?')
        .bind(nowMs - 30 * 86_400_000)
        .run();
    } catch (err) {
      logJson('error', {
        message: 'ingestion_runs_prune_failed',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export async function runIngestionCycle(
  env: Env,
  options: { force?: boolean } = {}
): Promise<{
  inserted: number;
  merged: number;
  alertsCreated: number;
  skippedUnchanged?: boolean;
  counts: { usgs: number; emsc: number; tmd: number };
  errors: Record<string, string>;
}> {
  const nowMs = Date.now();
  const fetched = await fetchAllFeeds();
  const status =
    Object.keys(fetched.errors).length === 0
      ? 'ok'
      : fetched.events.length > 0
        ? 'partial'
        : 'fallback_cached';
  const fingerprint = computeFeedFingerprint(fetched, status);
  const prevCache = ingestionCacheByDb.get(env.DB as unknown as object);
  const shouldSkipFullScan =
    !options.force &&
    prevCache !== undefined &&
    prevCache.fingerprint === fingerprint &&
    prevCache.status === status &&
    nowMs - prevCache.lastFullRunMs < FULL_RECHECK_INTERVAL_MS;

  await recordReceipts(env.DB, fetched, nowMs);

  // Fast path: when feeds are unchanged within the isolate and a full check ran <5 min ago,
  // skip heavy earthquakes/sequences/liveForecast D1 reads while keeping freshness heartbeats live.
  if (shouldSkipFullScan) {
    await writeIngestionRunHeartbeat(env.DB, nowMs, fetched, 0, 0, status);
    logJson('info', {
      message: 'ingestion_cycle_skipped_unchanged',
      status,
      counts: fetched.counts,
      errors: fetched.errors,
    });
    return {
      inserted: 0,
      merged: 0,
      alertsCreated: 0,
      skippedUnchanged: true,
      counts: fetched.counts,
      errors: fetched.errors,
    };
  }

  const dedupedBatch = deduplicateIncoming(fetched.events);

  // Cover the full source batch so an older EMSC/TMD item cannot reopen a sequence.
  const recentRows = await env.DB.prepare(
    'SELECT * FROM earthquakes WHERE time_ms >= ? ORDER BY time_ms DESC'
  )
    .bind((dedupedBatch[0]?.timeMs ?? nowMs) - 60_000)
    .all<QuakeRow>();
  const existingRecent = (recentRows.results ?? []).map(rowToQuake);

  const seqRows = await env.DB.prepare(
    'SELECT * FROM sequences WHERE watch_until_ms >= ? ORDER BY main_mag DESC LIMIT 100'
  )
    .bind(nowMs - 7 * 86_400_000)
    .all<SequenceRow>();
  const activeSequences = (seqRows.results ?? []).map(rowToSequence);

  let inserted = 0;
  let merged = 0;
  const alertCandidates: IngestionAlertCandidate[] = [];

  for (const ev of dedupedBatch) {
    const dup = existingRecent.find((ex) => ex.id === ev.id || isDuplicateEvent(ex, ev));
    if (dup) {
      const unionSources = Array.from(new Set([...dup.mergedSources, ...ev.mergedSources]));
      const replaceFields = shouldReplaceDuplicateFields(dup, ev);
      const nextUpdatedMs = Math.max(dup.updatedMs, ev.updatedMs);
      if (replaceFields) {
        const nextDetailUrl = ev.detailUrl ?? dup.detailUrl ?? null;
        await env.DB.prepare(
          `UPDATE earthquakes
           SET source = ?, merged_sources = ?, mag = ?, mag_type = ?, lat = ?, lon = ?,
               depth = ?, place = ?, time_ms = ?, updated_ms = ?, detail_url = ?
           WHERE id = ?`
        )
          .bind(
            ev.source,
            JSON.stringify(unionSources),
            ev.mag,
            ev.magType,
            ev.lat,
            ev.lon,
            ev.depth,
            ev.place,
            ev.timeMs,
            nextUpdatedMs,
            nextDetailUrl,
            dup.id
          )
          .run();

        dup.source = ev.source;
        dup.mergedSources = unionSources;
        dup.mag = ev.mag;
        dup.magType = ev.magType;
        dup.lat = ev.lat;
        dup.lon = ev.lon;
        dup.depth = ev.depth;
        dup.place = ev.place;
        dup.timeMs = ev.timeMs;
        dup.updatedMs = nextUpdatedMs;
        dup.detailUrl = nextDetailUrl ?? undefined;

        const ownSeq = activeSequences.find((s) => s.mainshockId === dup.id);
        if (ownSeq) {
          const nextRegime = classifyRegime(dup.lat, dup.lon, dup.depth);
          await env.DB.prepare(
            `UPDATE sequences
             SET main_mag = ?, lat = ?, lon = ?, depth = ?, tectonic_regime = ?, updated_ms = ?
             WHERE cluster_id = ?`
          )
            .bind(dup.mag, dup.lat, dup.lon, dup.depth, nextRegime, Math.max(ownSeq.updatedMs, dup.timeMs), ownSeq.clusterId)
            .run();
          ownSeq.mainMag = dup.mag;
          ownSeq.lat = dup.lat;
          ownSeq.lon = dup.lon;
          ownSeq.depth = dup.depth;
          ownSeq.tectonicRegime = nextRegime;
          ownSeq.updatedMs = Math.max(ownSeq.updatedMs, dup.timeMs);
        }

        alertCandidates.push({ event: { ...dup }, escalated: false });
        merged++;
      } else if (unionSources.length !== dup.mergedSources.length || (ev.sourceUpdatedMs ?? 0) > dup.updatedMs) {
        await env.DB.prepare(
          'UPDATE earthquakes SET merged_sources = ?, updated_ms = ? WHERE id = ?'
        )
          .bind(JSON.stringify(unionSources), nextUpdatedMs, dup.id)
          .run();
        dup.mergedSources = unionSources;
        dup.updatedMs = nextUpdatedMs;
        merged++;
      }
      continue;
    }

    const decision = assignClusterAndRole(ev, activeSequences);
    ev.clusterId = decision.clusterId;
    ev.role = decision.role;

    if (decision.reclassifyClusterToForeshock && decision.escalatedSequence) {
      const prevSeq = activeSequences.find((s) => s.clusterId === decision.escalatedSequence!.clusterId);
      alertCandidates.push({ event: ev, escalated: true, previousMainMag: prevSeq?.mainMag });
      await env.DB.prepare(
        "UPDATE earthquakes SET role = 'foreshock' WHERE cluster_id = ? AND time_ms < ?"
      )
        .bind(decision.clusterId, ev.timeMs)
        .run();

      const seq = decision.escalatedSequence;
      await env.DB.prepare(
        `UPDATE sequences
         SET mainshock_id = ?, main_mag = ?, lat = ?, lon = ?, depth = ?,
             tectonic_regime = ?, watch_until_ms = ?, updated_ms = ?, escalation_history = ?
         WHERE cluster_id = ?`
      )
        .bind(
          seq.mainshockId,
          seq.mainMag,
          seq.lat,
          seq.lon,
          seq.depth,
          seq.tectonicRegime,
          seq.watchUntilMs,
          seq.updatedMs,
          JSON.stringify(seq.escalationHistory),
          seq.clusterId
        )
        .run();

      const idx = activeSequences.findIndex((s) => s.clusterId === seq.clusterId);
      if (idx >= 0) activeSequences[idx] = seq;
    } else if (decision.newSequence) {
      const seq = decision.newSequence;
      await env.DB.prepare(
        `INSERT OR REPLACE INTO sequences
         (cluster_id, mainshock_id, main_mag, lat, lon, depth, tectonic_regime, watch_until_ms, updated_ms, escalation_history)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          seq.clusterId,
          seq.mainshockId,
          seq.mainMag,
          seq.lat,
          seq.lon,
          seq.depth,
          seq.tectonicRegime,
          seq.watchUntilMs,
          seq.updatedMs,
          JSON.stringify(seq.escalationHistory)
        )
        .run();
      activeSequences.push(seq);
    }

    await env.DB.prepare(
      `INSERT OR IGNORE INTO earthquakes
       (id, source, merged_sources, mag, mag_type, lat, lon, depth, place, time_ms, updated_ms, cluster_id, role, is_provisional, detail_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        ev.id,
        ev.source,
        JSON.stringify(ev.mergedSources),
        ev.mag,
        ev.magType,
        ev.lat,
        ev.lon,
        ev.depth,
        ev.place,
        ev.timeMs,
        ev.updatedMs,
        ev.clusterId,
        ev.role,
        ev.isProvisional ? 1 : 0,
        ev.detailUrl ?? null
      )
      .run();

    existingRecent.push(ev);
    if (!decision.reclassifyClusterToForeshock) {
      alertCandidates.push({ event: ev, escalated: false });
    }
    inserted++;
  }

  let alertsCreated = 0;
  const alertsToDispatch: AlertEventRecord[] = [];
  const active = sitePolicyActive(env);
  try {
    const newAlerts = buildIngestionAlerts(alertCandidates, nowMs);
    alertsCreated = await recordAlertEvents(env.DB, newAlerts);
    alertsToDispatch.push(...(active ? newAlerts.filter((a) => feltInThailand(a, vs30Grid, nowMs)) : newAlerts));
  } catch (err) {
    logJson('error', { message: 'alert_record_failed', error: err instanceof Error ? err.message : String(err) });
  }

  // Record ELEVATED aftershock alerts for up to 3 active major mainshocks even if no IoT device polls.
  try {
    const activeMajor = existingRecent
      .filter((q) => q.role === 'mainshock' && q.mag >= 4.8 && nowMs - q.timeMs <= ELEVATED_FRESH_MS && nowMs >= q.timeMs)
      .sort((a, b) => b.mag - a.mag || b.timeMs - a.timeMs)
      .slice(0, 3);
    if (activeMajor.length > 0) {
      const lastRun = await getLastIngestionRun(env.DB);
      for (const q of activeMajor) {
        const forecast = await liveForecast(env.DB, q, q.lat, q.lon, lastRun);
        const latchState = await runLatchCheck(env.DB, forecast, nowMs);
        const elevated = buildElevatedAlert(forecast, nowMs, {
          latched: latchState.latched,
          maxProbability: latchState.maxProbability ?? undefined,
          latchHours: latchState.latchHours ?? undefined,
          activeUntilMs: latchState.activeUntilMs,
          reason: latchState.reason,
        });
        let sites: Awaited<ReturnType<typeof recordSiteDecisions>> = null;
        try {
          sites = await recordSiteDecisions(env.DB, forecast, latchState.latched, vs30Grid, nowMs);
        } catch (err) {
          logJson('error', { message: 'site_shadow_failed', error: err instanceof Error ? err.message : String(err) });
        }
        if (active && sites !== null) {
          // Thailand-only push: stay quiet unless a reference site crosses the sound threshold.
          const loud = pushSites(sites);
          const alert = loud.length > 0
            ? buildElevatedAlert(forecast, nowMs, { latched: true, latchHours: 24 }) : null;
          if (alert) {
            Object.assign(alert, siteAlertText(alert, loud));
            alertsCreated += await recordAlertEvents(env.DB, [alert]);
            alertsToDispatch.push(alert);
          }
        } else if (elevated) {
          alertsCreated += await recordAlertEvents(env.DB, [elevated]);
          alertsToDispatch.push(elevated);
        }
      }
    }
  } catch (err) {
    logJson('error', { message: 'elevated_alert_check_failed', error: err instanceof Error ? err.message : String(err) });
  }

  // Idempotent external push dispatch (Discord / LINE); zero-op when secrets are unset.
  if (alertsToDispatch.length > 0) {
    try {
      const dispatchRes = await dispatchAlertNotifications(
        env.DB,
        alertsToDispatch,
        env as unknown as NotificationEnv
      );
      if (dispatchRes.sent > 0 || dispatchRes.failed > 0) {
        logJson('info', { message: 'notification_dispatch', ...dispatchRes });
      }
    } catch (err) {
      logJson('error', { message: 'notification_dispatch_failed', error: err instanceof Error ? err.message : String(err) });
    }
  }

  // Per-user LINE messages, judged by shaking at each subscriber's own location.
  let lineFailed = false;
  try {
    const line = await pushLineAlerts(
      env.DB, existingRecent, alertsToDispatch.filter((a) => a.alertType === 'AFTERSHOCK_ELEVATED'),
      env as unknown as LineEnv, vs30Grid, nowMs
    );
    lineFailed = line.failed > 0;
    if (line.sent > 0 || lineFailed) logJson(lineFailed ? 'error' : 'info', { message: 'line_push', ...line });
  } catch (err) {
    lineFailed = true;
    logJson('error', { message: 'line_push_failed', error: err instanceof Error ? err.message : String(err) });
  }

  // Browser notifications, judged by shaking at each subscriber's own location.
  let pushUnfinished = false;
  try {
    const push = await pushWebAlerts(
      env.DB, existingRecent, alertsToDispatch.filter((a) => a.alertType === 'AFTERSHOCK_ELEVATED'),
      env as unknown as WebPushEnv, vs30Grid, nowMs
    );
    pushUnfinished = push.remaining > 0;
    if (push.sent || push.removed || push.failed) logJson(push.failed ? 'error' : 'info', { message: 'web_push', ...push });
  } catch (err) {
    pushUnfinished = true;
    logJson('error', { message: 'web_push_failed', error: err instanceof Error ? err.message : String(err) });
  }

  // Prospective append-only Moment Tensor availability logging (M >= 5.6; strictly observational).
  try {
    const mtRes = await recordProspectiveMtObservations(
      env.DB,
      existingRecent.map((q) => ({
        id: q.id,
        source: q.source,
        mag: q.mag,
        timeMs: q.timeMs,
        detailUrl: q.detailUrl ?? null,
      })),
      nowMs
    );
    if (mtRes.checked > 0) {
      logJson('info', { message: 'mt_observation_cycle', ...mtRes });
    }
  } catch (err) {
    logJson('error', {
      message: 'mt_observation_failed',
      error: err instanceof Error ? err.message : String(err),
    });
  }

  await writeIngestionRunHeartbeat(env.DB, nowMs, fetched, inserted, merged, status);
  ingestionCacheByDb.set(env.DB as unknown as object, {
    fingerprint,
    status,
    lastFullRunMs: lineFailed || pushUnfinished ? 0 : nowMs, // a failed or unfinished push continues on the next cycle
  });

  logJson('info', {
    message: 'ingestion_cycle_complete',
    status,
    counts: fetched.counts,
    inserted,
    merged,
    alertsCreated,
    errors: fetched.errors,
  });

  return { inserted, merged, alertsCreated, skippedUnchanged: false, counts: fetched.counts, errors: fetched.errors };
}

interface AlertRow {
  alert_key: string;
  event_id: string;
  cluster_id: string | null;
  alert_type: string;
  severity: number;
  title: string;
  summary: string;
  mag: number;
  mag_type: string;
  lat: number;
  lon: number;
  depth: number;
  place: string;
  origin_ms: number;
  created_ms: number;
  updated_ms?: number;
  revision?: number;
  expires_ms: number;
  dispatched_channels: string;
}

app.get('/api/alerts', async (c) => {
  const activeOnly = c.req.query('activeOnly') === '1' || c.req.query('activeOnly') === 'true';
  const limit = queryNumber(c.req.query('limit'), 25, 1, 100);
  if (limit === null) return c.json({ error: 'limit must be a number' }, 400);
  const latRaw = c.req.query('lat');
  const lonRaw = c.req.query('lon');
  const hasSite = latRaw !== undefined && lonRaw !== undefined;
  const userLat = hasSite ? toNumber(latRaw) : null;
  const userLon = hasSite ? toNumber(lonRaw) : null;
  if (hasSite) {
    const err = validateLatLon(userLat!, userLon!);
    if (err) return c.json({ error: err }, 400);
  }

  const nowMs = Date.now();
  const sql = activeOnly
    ? 'SELECT * FROM alert_events WHERE expires_ms >= ? ORDER BY severity DESC, origin_ms DESC LIMIT ?'
    : 'SELECT * FROM alert_events ORDER BY created_ms DESC LIMIT ?';
  const rows = activeOnly
    ? await c.env.DB.prepare(sql).bind(nowMs, Math.floor(limit)).all<AlertRow>()
    : await c.env.DB.prepare(sql).bind(Math.floor(limit)).all<AlertRow>();

  const alerts = rows.results.map((r) => {
    const site = hasSite
      ? computeSiteImpact({
          eventLat: r.lat,
          eventLon: r.lon,
          eventDepthKm: r.depth,
          eventMag: r.mag,
          eventTimeMs: r.origin_ms,
          nowMs,
          userLat: userLat!,
          userLon: userLon!,
          vs30Grid,
        })
      : null;
    return {
      alertKey: r.alert_key,
      eventId: r.event_id,
      clusterId: r.cluster_id,
      alertType: r.alert_type,
      severity: r.severity,
      active: r.expires_ms >= nowMs,
      title: r.title,
      summary: r.summary,
      mag: r.mag,
      magType: r.mag_type,
      lat: r.lat,
      lon: r.lon,
      depth: r.depth,
      place: r.place,
      originMs: r.origin_ms,
      createdMs: r.created_ms,
      updatedMs: r.updated_ms ?? r.created_ms,
      revision: r.revision ?? 1,
      expiresMs: r.expires_ms,
      distKm: site ? site.epicentralDistKm : null,
      estimatedMmi: site ? site.estimatedMmi : null,
      dispatchedChannels: JSON.parse(r.dispatched_channels || '[]') as string[],
    };
  });

  return c.json({ alerts, activeCount: alerts.filter((a) => a.active).length, nowMs });
});

app.post('/api/line/webhook', async (c) => {
  const env = c.env as unknown as LineEnv;
  if (!lineConfigured(env)) return c.json({ error: 'LINE is not configured' }, 503);
  const raw = await c.req.text();
  if (!(await verifyLineSignature(raw, c.req.header('x-line-signature'), env.LINE_CHANNEL_SECRET!.trim()))) {
    return c.json({ error: 'Invalid signature' }, 401);
  }
  let events: LineWebhookEvent[];
  try {
    const body = JSON.parse(raw) as { events?: LineWebhookEvent[] };
    events = Array.isArray(body.events) ? body.events : [];
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400);
  }
  const errors = await handleLineEvents(c.env.DB, events, env, vs30Grid, Date.now());
  if (errors.length) logJson('error', { message: 'line_webhook_failed', errors });
  return c.json({ ok: true });
});

/** Tells the website whether it can offer LINE, and which account to open. */
app.get('/api/line/config', (c) => {
  const env = c.env as unknown as LineEnv;
  const id = env.LINE_OA_ID?.trim();
  return c.json({ accountId: lineConfigured(env) && id ? `@${id.replace(/^@/, '')}` : null });
});

app.get('/api/latency', async c => {
  const nowMs = Date.now();
  const sinceMs = nowMs - LATENCY_WINDOW_DAYS * 86_400_000;
  const polls = await c.env.DB.prepare(
    'SELECT *, completed_ms - started_ms AS fetch_ms FROM feed_polls ORDER BY source'
  ).all();
  const trackingStartBySource = await getTrackingStartBySource(c.env.DB);
  const receipts = await c.env.DB.prepare(
    `SELECT source, source_id, origin_ms, first_received_ms, published_ms, source_updated_ms,
            first_received_ms - origin_ms AS origin_to_receipt_ms
     FROM feed_receipts
     WHERE first_received_ms >= ?
     ORDER BY first_received_ms DESC, origin_ms DESC LIMIT 2000`
  ).bind(sinceMs).all<ReceiptLatencyRow & Record<string, unknown>>();
  const receiptRows = receipts.results ?? [];
  const summary = summarizeFeedLatency(receiptRows, {
    trackingStartBySource,
    minP95Samples: MIN_P95_SAMPLES,
  });
  const sourceLatencyP50Sec = estimateSourceLatencySec(summary, 'p50Sec', 3);
  const sourceLatencyP95Sec = estimateSourceLatencySec(summary, 'p95Sec', MIN_P95_SAMPLES);

  let downstreamLatencyP95Sec: number | null = null;
  let deviceAcks: {
    count: number;
    receivedCount: number;
    acceptedCount: number;
    buzzerFiredCount: number;
    mutedCount: number;
    p50DeliveryLagMs: number | null;
    p95DeliveryLagMs: number | null;
    medianServerAckLagMs: number | null;
  } = {
    count: 0,
    receivedCount: 0,
    acceptedCount: 0,
    buzzerFiredCount: 0,
    mutedCount: 0,
    p50DeliveryLagMs: null,
    p95DeliveryLagMs: null,
    medianServerAckLagMs: null,
  };
  try {
    const ackRes = await c.env.DB.prepare(
      `SELECT ack_status, device_received_ms, server_received_ms, delivery_lag_ms, buzzer_fired
       FROM alert_acks WHERE server_received_ms >= ?
       ORDER BY server_received_ms DESC LIMIT 500`
    ).bind(sinceMs).all<{
      ack_status?: string;
      device_received_ms: number;
      server_received_ms: number;
      delivery_lag_ms?: number | null;
      buzzer_fired: number;
    }>();
    const ackRows = ackRes.results ?? [];
    const ackLags = ackRows
      .map((r) => r.server_received_ms - r.device_received_ms)
      .filter((ms) => Number.isFinite(ms) && ms >= 0 && ms <= 600_000)
      .sort((a, b) => a - b);
    const delLags = ackRows
      .filter((r) => (r.ack_status ?? 'received') === 'received')
      .map((r) => Number(r.delivery_lag_ms))
      .filter((ms) => Number.isFinite(ms) && ms >= 0 && ms <= 600_000)
      .sort((a, b) => a - b);
    downstreamLatencyP95Sec = estimateDownstreamLatencyP95Sec(delLags, MIN_P95_SAMPLES);
    deviceAcks = {
      count: ackRows.length,
      receivedCount: ackRows.filter((r) => (r.ack_status ?? 'received') === 'received').length,
      acceptedCount: ackRows.filter((r) => r.ack_status === 'accepted').length,
      buzzerFiredCount: ackRows.filter((r) => r.buzzer_fired === 1 || r.ack_status === 'buzzer_fired').length,
      mutedCount: ackRows.filter((r) => r.ack_status === 'muted').length,
      p50DeliveryLagMs: delLags.length ? Math.round(delLags[Math.floor(delLags.length / 2)]) : null,
      p95DeliveryLagMs:
        delLags.length >= MIN_P95_SAMPLES
          ? Math.round(delLags[Math.min(delLags.length - 1, Math.ceil(0.95 * delLags.length) - 1)])
          : null,
      medianServerAckLagMs: ackLags.length ? Math.round(ackLags[Math.floor(ackLags.length / 2)]) : null,
    };
  } catch {
    // Table may not exist on older mocks
  }

  return c.json({
    windowDays: LATENCY_WINDOW_DAYS,
    minP95Samples: MIN_P95_SAMPLES,
    populationDefinition: {
      live_ingestion: 'Received after initial per-source tracking poll (trackingStartMs + 5s) with -60s <= origin_to_receipt_ms <= 2h',
      deploy_backfill: 'Present on the earliest recorded poll for that source (first_received_ms <= trackingStartMs + 5s), excluded regardless of age',
      historical_update: 'Received after initial poll but origin_to_receipt_ms > 2h, excluded from live latency SLA',
      invalid_clock: 'Non-finite latency or origin_to_receipt_ms < -60s',
    },
    trackingStartBySource,
    sourceLatencyP50Sec,
    sourceLatencyP95Sec,
    downstreamLatencyP95Sec,
    downstreamLatencyFallbackSec: FALLBACK_DOWNSTREAM_LATENCY_SEC,
    summary,
    deviceAcks,
    polls: polls.results,
    receipts: receiptRows.slice(0, 100).map((row) => {
      const key = String(row.source || '').toUpperCase();
      return {
        ...row,
        classification: classifyReceipt(row, trackingStartBySource[key] ?? null),
      };
    }),
  });
});

app.get('/api/mt/observations', async (c) => {
  const limit = queryNumber(c.req.query('limit'), 100, 1, 200);
  if (limit === null) return c.json({ error: 'limit must be a number' }, 400);
  const eventId = c.req.query('eventId');
  try {
    const rowsRes = eventId
      ? await c.env.DB.prepare(
          `SELECT * FROM mt_observations WHERE event_id = ? ORDER BY checked_at_ms DESC, id DESC LIMIT ?`
        )
          .bind(eventId, Math.floor(limit))
          .all<Record<string, unknown>>()
      : await c.env.DB.prepare(
          `SELECT * FROM mt_observations ORDER BY checked_at_ms DESC, id DESC LIMIT ?`
        )
          .bind(Math.floor(limit))
          .all<Record<string, unknown>>();
    const rows = rowsRes.results ?? [];

    const summaryByStatus: Record<string, number> = {
      mt_found: 0,
      mt_not_found: 0,
      fetch_error: 0,
      no_usgs_id: 0,
    };
    const eventMap = new Map<
      string,
      {
        eventId: string;
        source: string;
        usgsEventId: string | null;
        originTimeMs: number;
        firstSeenAtMs: number | null;
        firstMtSeenAtMs: number | null;
        lastCheckedAtMs: number;
        latestStatus: string;
        mtUpdateTimeMs: number | null;
        checkCount: number;
        isProspective: boolean;
      }
    >();
    for (const r of rows) {
      const st = String(r.fetch_status ?? '');
      summaryByStatus[st] = (summaryByStatus[st] ?? 0) + 1;
      const eid = String(r.event_id);
      const checkedMs = Number(r.checked_at_ms);
      const existing = eventMap.get(eid);
      if (!existing) {
        eventMap.set(eid, {
          eventId: eid,
          source: String(r.source),
          usgsEventId: (r.usgs_event_id as string | null) ?? null,
          originTimeMs: Number(r.origin_time_ms),
          firstSeenAtMs: r.first_seen_at_ms != null ? Number(r.first_seen_at_ms) : null,
          firstMtSeenAtMs: r.first_mt_seen_at_ms != null ? Number(r.first_mt_seen_at_ms) : null,
          lastCheckedAtMs: checkedMs,
          latestStatus: st,
          mtUpdateTimeMs: r.mt_update_time_ms != null ? Number(r.mt_update_time_ms) : null,
          checkCount: 1,
          isProspective: Number(r.is_prospective ?? 1) === 1,
        });
      } else {
        existing.checkCount++;
        if (r.first_mt_seen_at_ms != null) {
          const fm = Number(r.first_mt_seen_at_ms);
          existing.firstMtSeenAtMs =
            existing.firstMtSeenAtMs == null ? fm : Math.min(existing.firstMtSeenAtMs, fm);
        }
        if (r.first_seen_at_ms != null && existing.firstSeenAtMs == null) {
          existing.firstSeenAtMs = Number(r.first_seen_at_ms);
        }
      }
    }

    return c.json({
      totalObservationsReturned: rows.length,
      totalEventsTracked: eventMap.size,
      summaryByStatus,
      events: Array.from(eventMap.values()).sort((a, b) => b.originTimeMs - a.originTimeMs),
      observations: rows as unknown as MtObservationRecord[],
    });
  } catch (err) {
    return c.json(
      {
        error: 'mt_observations unavailable',
        detail: err instanceof Error ? err.message : String(err),
      },
      500
    );
  }
});

app.get('/api/iot/motion', (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.json({ error: 'WebSocket required' }, 426);
  }
  return c.env.MOTION.getByName('station').fetch(c.req.raw);
});

app.post('/api/iot/motion', async (c) => {
  const env = c.env as MotionEnv;
  const token = env.MOTION_DEVICE_TOKEN || env.IOT_DEVICE_TOKEN;
  if (!token) return c.json({ error: 'Device uploads disabled' }, 503);
  if (!timingSafeEqualStr(c.req.header('Authorization') ?? '', 'Bearer ' + token)) {
    return c.json({ error: 'Unauthorized device' }, 401);
  }
  const sample = parseMotion(await c.req.json().catch(() => null),
    env.IOT_DEVICE_ID || 'esp32-node-01', Date.now());
  if (!sample) return c.json({ error: 'Invalid or expired reading' }, 400);
  return env.MOTION.getByName('station').fetch('https://motion.local/', {
    method: 'POST', body: JSON.stringify(sample),
  });
});

app.post('/api/iot/ack', async (c) => {
  // ACK timings feed the downstream latency used in alert decisions, so only a known device may write them.
  const env = c.env as MotionEnv;
  const tokens = [env.IOT_DEVICE_TOKEN, env.MOTION_DEVICE_TOKEN].filter((token): token is string => Boolean(token));
  if (!tokens.length) return c.json({ error: 'Device acknowledgements disabled' }, 503);
  const auth = c.req.header('Authorization') ?? '';
  if (!tokens.some((token) => timingSafeEqualStr(auth, `Bearer ${token}`))) {
    return c.json({ error: 'Unauthorized device token' }, 401);
  }

  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }
  const alertId = String(body.alertId ?? '').trim();
  const deviceId = String(body.deviceId ?? '').trim();
  const eventId = body.eventId ? String(body.eventId).trim() : null;
  const deviceReceivedMs = Number(body.deviceReceivedMs ?? Date.now());
  const serverSentMs = body.serverSentMs !== undefined ? Number(body.serverSentMs) : null;
  const buzzerFired = body.buzzerFired ? 1 : 0;
  const rawStatus = body.ackStatus ? String(body.ackStatus).trim().toLowerCase() : (buzzerFired ? 'buzzer_fired' : 'received');
  const ackStatus: AckStatus = VALID_ACK_STATUSES.has(rawStatus as AckStatus) ? (rawStatus as AckStatus) : 'received';

  if (!alertId || !deviceId || !Number.isFinite(deviceReceivedMs)) {
    return c.json({ error: 'alertId, deviceId, and valid deviceReceivedMs are required' }, 400);
  }
  const deliveryLagMs =
    serverSentMs !== null && Number.isFinite(serverSentMs) && deviceReceivedMs >= serverSentMs && deviceReceivedMs - serverSentMs <= 600_000
      ? Math.round(deviceReceivedMs - serverSentMs)
      : null;

  const serverReceivedMs = Date.now();
  const res = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO alert_acks (alert_id, device_id, event_id, ack_status, device_received_ms, server_received_ms, delivery_lag_ms, buzzer_fired)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      alertId.slice(0, 128),
      deviceId.slice(0, 64),
      eventId?.slice(0, 128) ?? null,
      ackStatus,
      Math.round(deviceReceivedMs),
      serverReceivedMs,
      deliveryLagMs,
      buzzerFired
    )
    .run();
  const deduplicated = (res.meta?.changes ?? 0) === 0;
  return c.json({
    status: 'ok',
    alertId,
    deviceId,
    ackStatus,
    deliveryLagMs,
    deduplicated,
    authenticated: true,
    serverReceivedMs,
  });
});

app.get('/api/health', async (c) => {
  const countRow = await c.env.DB.prepare('SELECT COUNT(*) as total FROM earthquakes').first<{
    total: number;
  }>();
  const lastRun = await c.env.DB.prepare(
    'SELECT * FROM ingestion_runs ORDER BY ran_at_ms DESC LIMIT 1'
  ).first<{
    ran_at_ms: number;
    status: string;
    usgs_count: number;
    emsc_count: number;
    tmd_count: number;
    error_json: string | null;
  }>();

  return c.json({
    status: 'ok',
    service: 'asean-aftershock-api',
    model: primaryModelName,
    models: {
      aftershockWatch: primaryModelName,
      legacyMlComparison: `${modelParams.selectedModel}-12`,
      physicsModel: 'RJ89-Bayesian',
      spatialModel: 'Spatial-ETAS',
      travelTimeModel: 'AK135-1D (0-6000km, depth 0-700km)',
    },
    mcEstimated: modelParams.mcEstimated,
    notificationChannels: getNotificationChannelStatus(c.env as unknown as NotificationEnv),
    storedEvents: countRow?.total ?? 0,
    lastIngestion: lastRun
      ? {
          ranAtMs: lastRun.ran_at_ms,
          status: lastRun.status,
          counts: {
            usgs: lastRun.usgs_count,
            emsc: lastRun.emsc_count,
            tmd: lastRun.tmd_count,
          },
          errors: lastRun.error_json ? JSON.parse(lastRun.error_json) : {},
        }
      : null,
  });
});

const MANUAL_SYNC_INTERVAL_MS = 60_000;
const lastManualSyncByDb = new WeakMap<object, number>();

app.post('/api/sync', async (c) => {
  // Public endpoint: a run less than a minute old (cron or manual) is already the newest data worth fetching.
  const nowMs = Date.now();
  const last = await getLastIngestionRun(c.env.DB);
  const lastMs = Math.max(last?.ran_at_ms ?? 0, lastManualSyncByDb.get(c.env.DB) ?? 0);
  const waitMs = lastMs + MANUAL_SYNC_INTERVAL_MS - nowMs;
  if (waitMs > 0) {
    return c.json({ status: 'ok', throttled: true, retryAfterSec: Math.ceil(waitMs / 1000), lastSyncedMs: last?.ran_at_ms ?? null });
  }
  lastManualSyncByDb.set(c.env.DB, nowMs);
  try {
    const result = await runIngestionCycle(c.env, { force: true });
    return c.json({ status: 'ok', ...result });
  } catch (err) {
    logJson('error', { message: 'manual_sync_failed', error: String(err) });
    return c.json({ status: 'error', message: 'External feed sync failed; cached D1 data remains available.' }, 502);
  }
});

/** Enough for a full week of regional M2+ events (about 40 a day). */
const MAX_QUAKES = 1000;

app.get('/api/quakes', async (c) => {
  const hours = queryNumber(c.req.query('hours'), 168, 1, 720);
  const minMag = queryNumber(c.req.query('minMag'), 2.0, 0, 10);
  const limit = queryNumber(c.req.query('limit'), MAX_QUAKES, 1, MAX_QUAKES);
  if (hours === null || minMag === null || limit === null) {
    return c.json({ error: 'hours, minMag and limit must be numbers' }, 400);
  }
  const sinceMs = Date.now() - hours * 3_600_000;

  let rows = await c.env.DB.prepare(
    'SELECT * FROM earthquakes WHERE time_ms >= ? AND mag >= ? ORDER BY time_ms DESC LIMIT ?'
  )
    .bind(sinceMs, minMag, Math.floor(limit))
    .all<QuakeRow>();

  // If D1 is completely empty on first startup, trigger a safe live fetch once
  if ((rows.results?.length ?? 0) === 0) {
    const total = await c.env.DB.prepare('SELECT COUNT(*) as total FROM earthquakes').first<{ total: number }>();
    if ((total?.total ?? 0) === 0) {
      try {
        await runIngestionCycle(c.env);
        rows = await c.env.DB.prepare(
          'SELECT * FROM earthquakes WHERE time_ms >= ? AND mag >= ? ORDER BY time_ms DESC LIMIT ?'
        )
          .bind(sinceMs, minMag, Math.floor(limit))
          .all<QuakeRow>();
      } catch (err) {
        logJson('error', { message: 'bootstrap_sync_failed', error: String(err) });
      }
    }
  }

  const events = (rows.results ?? [])
    .map(rowToQuake)
    .filter((e) => isInAseanRegion(e.lat, e.lon, e.place));
  const last24hMs = Date.now() - 24 * 3_600_000;
  const recent24h = events.filter((e) => e.timeMs >= last24hMs);

  const lastRun = await c.env.DB.prepare(
    'SELECT ran_at_ms, status FROM ingestion_runs ORDER BY ran_at_ms DESC LIMIT 1'
  ).first<{ ran_at_ms: number; status: string }>();

  return c.json({
    events,
    stale: !lastRun || Date.now() - lastRun.ran_at_ms > 3 * 60_000 || lastRun.status === 'fallback_cached',
    lastSyncedMs: lastRun?.ran_at_ms ?? null,
    mcEstimated: modelParams.mcEstimated,
    cumulativeCounts24h: {
      note: 'ยอดนับสะสมซ้อนกัน (Cumulative) ห้ามนำแต่ละระดับขนาดมาบวกกัน และสะท้อนเฉพาะเหตุการณ์ที่เครือข่ายตรวจพบ',
      m2Plus: recent24h.filter((e) => e.mag >= 2.0).length,
      m3Plus: recent24h.filter((e) => e.mag >= 3.0).length,
      m4Plus: recent24h.filter((e) => e.mag >= 4.0).length,
      m5Plus: recent24h.filter((e) => e.mag >= 5.0).length,
    },
  });
});

interface LastIngestionRunRow {
  ran_at_ms: number;
  status: string;
}

async function getLastIngestionRun(db: D1Database): Promise<LastIngestionRunRow | null> {
  return db
    .prepare('SELECT ran_at_ms, status FROM ingestion_runs ORDER BY ran_at_ms DESC LIMIT 1')
    .first<LastIngestionRunRow>();
}

async function liveForecast(
  db: D1Database,
  quake: StoredQuake,
  userLat: number,
  userLon: number,
  prefetchedLastRun?: LastIngestionRunRow | null
) {
  const nowMs = Date.now();
  const last = prefetchedLastRun !== undefined ? prefetchedLastRun : await getLastIngestionRun(db);
  const stale = !last || nowMs - last.ran_at_ms > 3 * 60_000 || last.status === 'fallback_cached';
  const age = Math.max(0, (nowMs - quake.timeMs) / HOUR);
  const eligible = quake.role === 'mainshock' && quake.mag >= 4.8 && !stale;
  const hours = (eligible ? observationWindow(age) : null) ?? age;
  const cutoff = Math.min(nowMs, quake.timeMs + hours * HOUR);
  const start = Math.max(catalogEnd, historyStart(quake.timeMs));
  const [observations, recent] = await Promise.all([
    db.prepare(
      'SELECT mag, lat, lon, depth, time_ms, source, merged_sources FROM earthquakes WHERE time_ms > ? AND time_ms <= ? AND mag >= 3.5'
    ).bind(quake.timeMs, cutoff).all<HistoryRow>(),
    start < quake.timeMs ? db.prepare(
      'SELECT mag, lat, lon, depth, time_ms, source, merged_sources FROM earthquakes WHERE time_ms >= ? AND time_ms < ? AND mag >= 4.0 AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?'
    ).bind(start, quake.timeMs, quake.lat - 3, quake.lat + 3, quake.lon - 3, quake.lon + 3)
      .all<HistoryRow>() : { results: [] },
  ]);
  // Exact training-serving parity with ml-pipeline/train_watch.py `sequences(df, origins, min_mag=3.5)`:
  // LogReg-55 trains on the spatiotemporal Wells-Coppersmith disk (dt in (0, 48h], dist <= R_WC, mag >= 3.5)
  // WITHOUT filtering by provisional cluster_id or role. Filtering by mutable roles here would break parity.
  const radius = Math.max(15, 1.5 * 10 ** (-2.44 + 0.59 * quake.mag));
  const early = observations.results.filter(row => inTrainingCatalog(row) &&
    haversineKm(quake.lat, quake.lon, row.lat, row.lon) <= radius
  );
  return runHybridPrediction({
    ...quake, mode: 'live', nowMs, eligible, stale, userLat, userLon,
    observationHours: hours,
    parents: early.map(row => ({ minutes: (row.time_ms - quake.timeMs) / 60_000, mag: row.mag,
      distanceKm: haversineKm(quake.lat, quake.lon, row.lat, row.lon) })),
    observedAftershocksCount: early.length,
    observedMaxAftershockMag: early.reduce((max, row) => Math.max(max, row.mag), 0),
    history: localHistory(quake.lat, quake.lon, quake.timeMs, recent.results),
  });
}

app.get('/api/aftershock/:id', async (c) => {
  const id = c.req.param('id');
  const userLat = toNumber(c.req.query('userLat'), 13.7563);
  const userLon = toNumber(c.req.query('userLon'), 100.5018);
  const latLonErr = validateLatLon(userLat, userLon);
  if (latLonErr) return c.json({ error: latLonErr }, 400);

  const row = await c.env.DB.prepare('SELECT * FROM earthquakes WHERE id = ?').bind(id).first<QuakeRow>();
  if (!row) return c.json({ error: 'Earthquake event not found' }, 404);

  const quake = rowToQuake(row);
  const prediction = await liveForecast(c.env.DB, quake, userLat, userLon);
  const nowMs = Date.now();
  if (!prediction.mlComparison.stale && quake.mag >= 4.8 && nowMs - quake.timeMs <= ELEVATED_FRESH_MS) {
    const latchState = await runLatchCheck(c.env.DB, prediction, nowMs);
    prediction.mlComparison.latch = {
      latched: latchState.latched,
      activeUntilMs: latchState.activeUntilMs,
      latchHours: latchState.latchHours ?? null,
      reason: latchState.reason ?? null,
    };
  }
  return c.json(prediction);
});

app.post('/api/predict', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const mag = toNumber(body.mag);
  const lat = toNumber(body.lat);
  const lon = toNumber(body.lon);
  const depth = toNumber(body.depth, 10);
  const userLat = toNumber(body.userLat, 13.7563);
  const userLon = toNumber(body.userLon, 100.5018);
  const vp = body.vpKmPerSec !== undefined ? toNumber(body.vpKmPerSec) : undefined;
  const vs = body.vsKmPerSec !== undefined ? toNumber(body.vsKmPerSec) : undefined;

  if (!Number.isFinite(mag) || mag < 1.0 || mag > 9.5) {
    return c.json({ error: 'Magnitude must be between 1.0 and 9.5' }, 400);
  }
  if (!Number.isFinite(depth) || depth < 0 || depth > 700) {
    return c.json({ error: 'Depth must be between 0 and 700 km' }, 400);
  }
  const evErr = validateLatLon(lat, lon);
  if (evErr) return c.json({ error: `Event ${evErr}` }, 400);
  const usrErr = validateLatLon(userLat, userLon);
  if (usrErr) return c.json({ error: `User ${usrErr}` }, 400);
  if (vp !== undefined || vs !== undefined) {
    if (vp === undefined || vs === undefined || !Number.isFinite(vp) || !Number.isFinite(vs) || vs <= 0 || vp <= vs) {
      return c.json({ error: 'Wave velocities must satisfy Vp > Vs > 0' }, 400);
    }
  }

  const systemLatencySec = toNumber(body.systemLatencySec, 5.0);
  if (!Number.isFinite(systemLatencySec) || systemLatencySec < 0) {
    return c.json({ error: 'System latency must be non-negative' }, 400);
  }

  const nowMs = Date.now();
  const observationHours = body.observationHours === undefined ? undefined : Number(body.observationHours);
  const timeMs = body.timeMs === undefined ? nowMs - (observationHours ?? 1) * HOUR : Number(body.timeMs);
  const count = Number(body.observedAftershocksCount ?? 0);
  const maxMag = Number(body.observedMaxAftershockMag ?? 0);
  const faultKm = body.distToFaultKm === undefined ? undefined : Number(body.distToFaultKm);
  if (!Number.isFinite(timeMs) || !Number.isFinite(new Date(timeMs).getTime()) ||
      (observationHours !== undefined && (!Number.isFinite(observationHours) || observationHours < 0 || observationHours > 720)) ||
      !Number.isSafeInteger(count) || count < 0 || !Number.isFinite(maxMag) || maxMag < 0 || maxMag > 9.5 ||
      (faultKm !== undefined && (!Number.isFinite(faultKm) || faultKm < 0))) {
    return c.json({ error: 'Invalid observation inputs' }, 400);
  }
  const prediction = runHybridPrediction({
    nowMs,
    mode: body.mode === 'simulation' ? 'simulation' : 'live',
    id: String(body.id ?? `req_${Date.now()}`),
    mag,
    magType: String(body.magType ?? 'Mw'),
    lat,
    lon,
    depth,
    place: String(body.place ?? 'Custom Coordinate'),
    timeMs,
    regime: body.regime === 'crustal' || body.regime === 'subduction' ? body.regime : undefined,
    observedAftershocksCount: count,
    observedMaxAftershockMag: maxMag,
    observationHours,
    distToFaultKm: faultKm,
    userLat,
    userLon,
    vpKmPerSec: vp,
    vsKmPerSec: vs,
    systemLatencySec,
  });

  return c.json(prediction);
});

const MAX_INJECTED_AFTERSHOCKS = 500;

app.post('/api/simulate', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }
  const mag = toNumber(body.mag);
  const lat = toNumber(body.lat);
  const lon = toNumber(body.lon);
  const depth = toNumber(body.depth, 10);
  const userLat = toNumber(body.userLat, 13.7563);
  const userLon = toNumber(body.userLon, 100.5018);
  const vp = body.vpKmPerSec !== undefined ? toNumber(body.vpKmPerSec) : undefined;
  const vs = body.vsKmPerSec !== undefined ? toNumber(body.vsKmPerSec) : undefined;
  const systemLatencySec = toNumber(body.systemLatencySec, 5.0);

  if (!Number.isFinite(mag) || mag < 2.0 || mag > 9.5) {
    return c.json({ error: 'Magnitude must be between 2.0 and 9.5' }, 400);
  }
  if (!Number.isFinite(depth) || depth < 0 || depth > 700) {
    return c.json({ error: 'Depth must be between 0 and 700 km' }, 400);
  }
  const evErr = validateLatLon(lat, lon);
  if (evErr) return c.json({ error: `Event ${evErr}` }, 400);
  const usrErr = validateLatLon(userLat, userLon);
  if (usrErr) return c.json({ error: `User ${usrErr}` }, 400);
  if (vp !== undefined || vs !== undefined) {
    if (vp === undefined || vs === undefined || !Number.isFinite(vp) || !Number.isFinite(vs) || vs <= 0 || vp <= vs) {
      return c.json({ error: 'Wave velocities must satisfy Vp > Vs > 0' }, 400);
    }
  }
  if (!Number.isFinite(systemLatencySec) || systemLatencySec < 0) {
    return c.json({ error: 'System latency must be non-negative' }, 400);
  }

  const obsHours = toNumber(body.observationHours, 6);
  const simElapsedSec = toNumber(body.elapsedSec, 8);
  if (!Number.isFinite(obsHours) || obsHours < 0 || obsHours > 720 ||
      !Number.isFinite(simElapsedSec) || simElapsedSec < 0) {
    return c.json({ error: 'Invalid observation or elapsed time' }, 400);
  }
  if (Array.isArray(body.injectedAftershocks) && body.injectedAftershocks.length > MAX_INJECTED_AFTERSHOCKS) {
    return c.json({ error: `At most ${MAX_INJECTED_AFTERSHOCKS} simulated aftershocks are allowed` }, 400);
  }
  const injected: number[] = Array.isArray(body.injectedAftershocks)
    ? body.injectedAftershocks.map(Number) : [];
  const times: number[] = Array.isArray(body.injectedHours)
    ? body.injectedHours.map(Number) : injected.map(() => obsHours);
  if (times.length !== injected.length || times.some(t => !Number.isFinite(t) || t < 0) ||
      injected.some(m => !Number.isFinite(m) || m < 1 || m > 9.5)) {
    return c.json({ error: 'Invalid simulated aftershocks' }, 400);
  }
  const selected = injected.map((m, i) => ({ m, time: times[i] }))
    .filter(e => e.time > 0 && e.time <= obsHours).sort((a,b) => a.time - b.time);
  let originHour = 0;
  let effectiveMag = mag;
  let escalated = false;
  let escalationNote: string | null = null;
  for (const e of selected) {
    if (e.m > effectiveMag + 0.1) {
      escalated = true;
      effectiveMag = e.m;
      originHour = e.time;
      escalationNote = `เปลี่ยนเหตุหลักจำลองเป็น M${effectiveMag.toFixed(1)} และเริ่มนับเวลาใหม่`;
    }
  }
  const age = obsHours - originHour;
  const hours = (effectiveMag >= 4.8 ? observationWindow(age) : null) ?? age;
  const early = selected.filter(e => e.m >= 3.5 && e.time > originHour && e.time <= originHour + hours);
  const nowMs = Date.now();
  const prediction = runHybridPrediction({
    mode: 'simulation',
    id: String(body.id ?? 'sim_scenario'),
    mag: effectiveMag,
    magType: String(body.magType ?? 'Mw'),
    lat,
    lon,
    depth,
    place: String(body.place ?? 'Simulated Scenario'),
    timeMs: nowMs - simElapsedSec * 1000,
    regime: body.regime === 'crustal' || body.regime === 'subduction' ? body.regime : undefined,
    // The simulator injects aftershocks at the selected epicenter.
    parents: early.map(e => ({ minutes: (e.time - originHour) * 60, mag: e.m, distanceKm: 0 })),
    observedAftershocksCount: early.length,
    observedMaxAftershockMag: early.reduce((max, e) => Math.max(max, e.m), 0),
    observationHours: hours,
    history: localHistory(lat, lon, catalogEnd),
    userLat,
    userLon,
    vpKmPerSec: vp,
    vsKmPerSec: vs,
    systemLatencySec,
    nowMs,
  });

  return c.json({
    ...prediction,
    simulationMeta: {
      injectedCount: selected.length,
      escalated,
      escalationNote,
    },
  });
});

app.get('/api/iot/status', async (c) => {
  const lat = toNumber(c.req.query('lat'), 13.7563);
  const lon = toNumber(c.req.query('lon'), 100.5018);
  const latLonErr = validateLatLon(lat, lon);
  if (latLonErr) return c.json({ error: latLonErr }, 400);

  const eventId = c.req.query('eventId');
  let quake: StoredQuake | undefined;
  let nearbyMainshocks: StoredQuake[] = [];
  if (eventId) {
    const row = await c.env.DB.prepare('SELECT * FROM earthquakes WHERE id = ?').bind(eventId).first<QuakeRow>();
    if (!row) return c.json({ error: 'Earthquake event not found' }, 404);
    quake = rowToQuake(row);
  } else {
    const nowMs = Date.now();
    const sinceMs = nowMs - 72 * HOUR;
    const [recentRes, largestRes] = await Promise.all([
      c.env.DB.prepare(
        'SELECT * FROM earthquakes WHERE time_ms >= ? AND mag >= 3.5 ORDER BY time_ms DESC LIMIT 100'
      ).bind(sinceMs).all<QuakeRow>(),
      c.env.DB.prepare(
        'SELECT * FROM earthquakes WHERE time_ms >= ? AND mag >= 3.5 ORDER BY mag DESC, time_ms DESC LIMIT 25'
      ).bind(sinceMs).all<QuakeRow>(),
    ]);
    const uniqueRows = new Map<string, QuakeRow>();
    for (const row of [...(recentRes.results ?? []), ...(largestRes.results ?? [])]) {
      uniqueRows.set(row.id, row);
    }

    let bestRank: ReturnType<typeof rankIoTCandidate> | null = null;
    const scoredNearbyMainshocks: Array<{ quake: StoredQuake; mmi: number }> = [];
    for (const row of uniqueRows.values()) {
      if (!isInAseanRegion(row.lat, row.lon, row.place)) continue;
      const impact = computeSiteImpact({
        eventLat: row.lat, eventLon: row.lon, eventDepthKm: row.depth, eventMag: row.mag,
        eventTimeMs: row.time_ms, nowMs, userLat: lat, userLon: lon, vs30Grid,
      });
      const rank = rankIoTCandidate({
        timeMs: row.time_ms,
        estimatedMmi: impact.estimatedMmi,
        nowMs,
      });
      if (!bestRank || compareIoTCandidateRanks(rank, bestRank) > 0) {
        bestRank = rank;
        quake = rowToQuake(row);
      }
      if (
        row.role === 'mainshock' &&
        row.mag >= 4.8 &&
        nowMs - row.time_ms <= ELEVATED_FRESH_MS &&
        impact.estimatedMmi >= FELT_MMI
      ) {
        scoredNearbyMainshocks.push({ quake: rowToQuake(row), mmi: impact.estimatedMmi });
      }
    }
    nearbyMainshocks = scoredNearbyMainshocks
      .sort((a, b) => b.mmi - a.mmi || b.quake.timeMs - a.quake.timeMs)
      .map((item) => item.quake)
      .slice(0, 2);
  }
  if (!quake) {
    return c.json({
      label: 'NO_DATA',
      eventId: null,
      alertId: null,
      shouldAlert: false,
      alertReason: 'STALE_OR_NO_DATA',
      buzzer: 0,
      fresh: false,
      stale: true,
    });
  }
  const nowMs = Date.now();
  const [latencyInfo, lastRun] = await Promise.all([
    getLatencySnapshot(c.env.DB, nowMs),
    getLastIngestionRun(c.env.DB),
  ]);
  let top = await liveForecast(c.env.DB, quake, lat, lon, lastRun);
  let latchState = await runLatchCheck(c.env.DB, top, nowMs);
  const active = sitePolicyActive(c.env);
  let decision = decideIoTAlert(quake, top, latchState.latched, latencyInfo.downstreamLatencySec, nowMs, active);

  // If the primary event isn't alerting, check up to 2 nearby active mainshocks so an
  // ELEVATED aftershock warning is never silenced by an unrelated distant historical event.
  if (!eventId && !decision.shouldAlert && !top.mlComparison.stale) {
    for (const candidate of nearbyMainshocks) {
      if (candidate.id === quake.id) continue;
      const candForecast = await liveForecast(c.env.DB, candidate, lat, lon, lastRun);
      const candLatch = await runLatchCheck(c.env.DB, candForecast, nowMs);
      const candDecision = decideIoTAlert(
        candidate, candForecast, candLatch.latched, latencyInfo.downstreamLatencySec, nowMs, active
      );
      if (candDecision.shouldAlert) {
        quake = candidate;
        top = candForecast;
        latchState = candLatch;
        decision = candDecision;
        break;
      }
    }
  }

  const { mlComparison: ml, siteImpact: site, siteHazard } = top;
  const useSite = active && siteHazard !== null;
  // The site policy speaks for this device only, so it never writes the shared alert feed here.
  const elevatedAlert = useSite ? null : buildElevatedAlert(top, nowMs, {
    latched: latchState.latched,
    maxProbability: latchState.maxProbability ?? undefined,
    latchHours: latchState.latchHours ?? undefined,
    activeUntilMs: latchState.activeUntilMs,
    reason: latchState.reason,
  });
  if (elevatedAlert) {
    try {
      await recordAlertEvents(c.env.DB, [elevatedAlert]);
    } catch {
      // Non-fatal in mock/read-only DB contexts
    }
  }
  const siteLevel = siteHazard?.tier === 'SOUND' ? 'ELEVATED' : siteHazard?.tier === 'WATCH' ? 'WATCH' : 'MONITOR';
  const effectiveLvl = useSite && !ml.stale ? siteLevel : effectiveWatchLevel(top);
  const latched = !useSite && latchState.latched;
  const alertTier = ml.stale
    ? 'NORMAL'
    : latched || effectiveLvl === 'ELEVATED'
      ? 'ELEVATED'
      : effectiveLvl === 'WATCH'
        ? 'WATCH'
        : 'NORMAL';
  // Red means danger at this device. A high aftershock chance too far away to alert on is only a watch.
  const led = ml.stale
    ? null
    : site.alertLevel >= 3 || (alertTier === 'ELEVATED' && decision.shouldAlert)
      ? 'RED'
      : site.alertLevel === 2
        ? 'ORANGE'
        : alertTier !== 'NORMAL' || site.alertLevel === 1
          ? 'YELLOW'
          : 'GREEN';
  return c.json({
    level: site.alertLevel, label: ml.stale ? 'STALE' : site.alertLabel,
    led,
    tier: alertTier,
    buzzer: decision.buzzer,
    alertId: decision.alertId,
    shouldAlert: decision.shouldAlert,
    alertReason: decision.alertReason,
    deliveryPhase: decision.deliveryPhase,
    mainshockPhase: decision.mainshockPhase,
    preArrivalWarning: decision.preArrivalWarning,
    remainingSSec: decision.remainingSSec,
    blindZone: decision.blindZone,
    downstreamLatencySec: latencyInfo.downstreamLatencySec,
    elevatedLatched: latched,
    ...(!useSite && latchState.activeUntilMs !== null ? { elevatedUntilMs: latchState.activeUntilMs } : {}),
    fresh: decision.fresh,
    eventId: quake.id, eventTimeMs: quake.timeMs,
    place: Array.from(quake.place).slice(0, 32).join(''),
    mag: top.event.mag, magType: top.event.magType,
    distKm: site.epicentralDistKm, mmi: site.estimatedMmi,
    watchLevel: latched ? 'ELEVATED' : effectiveLvl,
    asProb48hM4: ml.stale || !ml.watch ? null : Number(ml.watch.probability.toFixed(4)),
    probWindowH: ml.watch ? 48 : 24,
    // Strictly 24h Bayesian RJ89 probability (never mirrors the 48h LogReg-55 model).
    asProb24hM4: ml.stale ? null : Number(ml.bayesianProb24hM4.toFixed(4)),
    ensembleProb24hM4: ml.watch?.ensemble != null ? Number(ml.watch.ensemble.toFixed(4)) : null,
    ...(siteHazard && !ml.stale ? {
      siteP3: Number(siteHazard.p3.toFixed(3)), siteP4: Number(siteHazard.p4.toFixed(3)), siteTier: siteHazard.tier,
    } : {}),
    checkpointHours: ml.checkpointHours, stale: ml.stale,
    updatedMs: nowMs,
  });
});

// Site policy versus V8 at the reference sites, last 30 days, Thailand and all ASEAN separately.
app.get('/api/site-alerts/shadow', async (c) => {
  try {
    const rows = await c.env.DB.prepare(
      'SELECT * FROM site_alert_shadow WHERE origin_ms >= ? ORDER BY origin_ms DESC, checkpoint_min LIMIT 1000'
    ).bind(Date.now() - 30 * 24 * HOUR).all<ShadowRow>();
    return c.json({
      mode: sitePolicyActive(c.env) ? 'active' : 'shadow', ...summarizeShadow(rows.results),
      rows: rows.results.slice(0, 200).map(({ sites_json, ...row }) => ({ ...row, sites: JSON.parse(sites_json) })),
    });
  } catch {
    return c.json({ error: 'Shadow log is not available until migration 0006 is applied' }, 503);
  }
});

app.get('/api/metrics/backtest', (c) => {
  return c.json(backtestMetrics);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runIngestionCycle(env).catch((err) => {
        logJson('error', { message: 'cron_ingestion_failed', error: String(err) });
      })
    );
  },
} satisfies ExportedHandler<Env>;

export { app };
