import type { FetchAllResult } from './fetcher';

export const BACKFILL_CUTOFF_MS = 2 * 3_600_000; // Exclude late >2h historical imports from live stats
export const DEPLOY_BACKFILL_GRACE_MS = 5_000; // Same initial sync batch window per source
export const MIN_P95_SAMPLES = 5; // Minimum live samples required before reporting a P95 statistic
export const LATENCY_WARN_SEC = 300; // 5 min (WATCH miss rate nears 5%)
export const LATENCY_CRITICAL_SEC = 600; // 10 min (WATCH miss rate >7%)

export type ReceiptClassification =
  | 'live_ingestion'
  | 'deploy_backfill'
  | 'historical_update'
  | 'invalid_clock';

export interface ReceiptLatencyRow {
  source: string;
  origin_to_receipt_ms: number;
  published_ms?: number | null;
  origin_ms?: number;
  first_received_ms?: number;
}

export interface SourceLatencySummary {
  source: string;
  sampleCount: number;
  liveCount: number;
  excludedBackfillCount: number;
  deployBackfillCount: number;
  historicalUpdateCount: number;
  invalidClockCount: number;
  trackingStartMs: number | null;
  minP95Samples: number;
  insufficientSample: boolean;
  p50Sec: number | null;
  p95Sec: number | null;
  maxSec: number | null;
  publishP50Sec: number | null;
  publishToReceiptP50Sec: number | null;
  slaStatus: 'ok' | 'warn' | 'critical' | 'insufficient_sample' | 'no_data';
}

export interface SummarizeLatencyOptions {
  /** Earliest recorded first_received_ms per source (UPPERCASE). Rows in that initial poll are deploy_backfill. */
  trackingStartBySource?: Record<string, number>;
  /** Minimum live samples required before computing p95Sec / SLA status. */
  minP95Samples?: number;
}

/**
 * Classify a feed receipt into live_ingestion, deploy_backfill, historical_update, or invalid_clock.
 * Uses the source's earliest recorded ingestion timestamp (`trackingStartMs`) rather than relying
 * solely on `origin_to_receipt_ms <= 2h`, preventing pre-deploy events from leaking into live stats.
 */
export function classifyReceipt(
  row: ReceiptLatencyRow,
  trackingStartMs?: number | null
): ReceiptClassification {
  const ms = Number(row.origin_to_receipt_ms);
  if (!Number.isFinite(ms) || ms < -60_000) {
    return 'invalid_clock';
  }
  if (
    trackingStartMs != null &&
    Number.isFinite(trackingStartMs) &&
    row.first_received_ms != null &&
    Number.isFinite(Number(row.first_received_ms)) &&
    Number(row.first_received_ms) <= trackingStartMs + DEPLOY_BACKFILL_GRACE_MS
  ) {
    return 'deploy_backfill';
  }
  if (ms > BACKFILL_CUTOFF_MS) {
    return 'historical_update';
  }
  return 'live_ingestion';
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

/**
 * Summarize per-source origin-to-Worker-receipt latency strictly over `live_ingestion` rows.
 * Separately counts `deploy_backfill`, `historical_update`, and `invalid_clock` rows.
 * Returns `p95Sec: null` and `slaStatus: 'insufficient_sample'` when `sampleCount < minP95Samples`.
 */
export function summarizeFeedLatency(
  rows: ReceiptLatencyRow[],
  options: SummarizeLatencyOptions = {}
): SourceLatencySummary[] {
  const minP95Samples = options.minP95Samples ?? MIN_P95_SAMPLES;
  const trackingStart = options.trackingStartBySource ?? {};
  const sources = ['USGS', 'TMD', 'EMSC'];
  const grouped = new Map<
    string,
    {
      live: number[];
      pub: number[];
      pubToRec: number[];
      deployBackfill: number;
      historicalUpdate: number;
      invalidClock: number;
    }
  >();
  for (const s of sources) {
    grouped.set(s, {
      live: [],
      pub: [],
      pubToRec: [],
      deployBackfill: 0,
      historicalUpdate: 0,
      invalidClock: 0,
    });
  }

  for (const row of rows) {
    const key = String(row.source || '').toUpperCase();
    if (!grouped.has(key)) {
      grouped.set(key, {
        live: [],
        pub: [],
        pubToRec: [],
        deployBackfill: 0,
        historicalUpdate: 0,
        invalidClock: 0,
      });
    }
    const bucket = grouped.get(key)!;
    const cls = classifyReceipt(row, trackingStart[key] ?? null);
    if (cls === 'invalid_clock') {
      bucket.invalidClock++;
      continue;
    }
    if (cls === 'deploy_backfill') {
      bucket.deployBackfill++;
      continue;
    }
    if (cls === 'historical_update') {
      bucket.historicalUpdate++;
      continue;
    }
    const ms = Number(row.origin_to_receipt_ms);
    bucket.live.push(Math.max(0, ms) / 1000);
    if (
      row.published_ms != null &&
      row.origin_ms != null &&
      row.first_received_ms != null &&
      Number.isFinite(row.published_ms)
    ) {
      const originToPub = row.published_ms - row.origin_ms;
      const pubToRec = row.first_received_ms - row.published_ms;
      if (originToPub >= -60_000 && originToPub <= BACKFILL_CUTOFF_MS) {
        bucket.pub.push(Math.max(0, originToPub) / 1000);
      }
      if (pubToRec >= -60_000 && pubToRec <= BACKFILL_CUTOFF_MS) {
        bucket.pubToRec.push(Math.max(0, pubToRec) / 1000);
      }
    }
  }

  return Array.from(grouped.entries()).map(([source, bucket]) => {
    const sorted = bucket.live.sort((a, b) => a - b);
    const excluded = bucket.deployBackfill + bucket.historicalUpdate + bucket.invalidClock;
    const tStart = trackingStart[source] ?? null;
    if (sorted.length === 0) {
      return {
        source,
        sampleCount: 0,
        liveCount: 0,
        excludedBackfillCount: excluded,
        deployBackfillCount: bucket.deployBackfill,
        historicalUpdateCount: bucket.historicalUpdate,
        invalidClockCount: bucket.invalidClock,
        trackingStartMs: tStart,
        minP95Samples,
        insufficientSample: true,
        p50Sec: null,
        p95Sec: null,
        maxSec: null,
        publishP50Sec: null,
        publishToReceiptP50Sec: null,
        slaStatus: 'no_data' as const,
      };
    }
    const insufficientSample = sorted.length < minP95Samples;
    const p50Sec = Number(percentile(sorted, 50).toFixed(1));
    const p95Sec = insufficientSample ? null : Number(percentile(sorted, 95).toFixed(1));
    const maxSec = Number(sorted[sorted.length - 1].toFixed(1));
    const pubSorted = bucket.pub.sort((a, b) => a - b);
    const ptrSorted = bucket.pubToRec.sort((a, b) => a - b);
    const publishP50Sec = pubSorted.length ? Number(percentile(pubSorted, 50).toFixed(1)) : null;
    const publishToReceiptP50Sec = ptrSorted.length ? Number(percentile(ptrSorted, 50).toFixed(1)) : null;
    const slaStatus: SourceLatencySummary['slaStatus'] = insufficientSample
      ? 'insufficient_sample'
      : p95Sec! <= LATENCY_WARN_SEC
        ? 'ok'
        : p95Sec! <= LATENCY_CRITICAL_SEC
          ? 'warn'
          : 'critical';
    return {
      source,
      sampleCount: sorted.length,
      liveCount: sorted.length,
      excludedBackfillCount: excluded,
      deployBackfillCount: bucket.deployBackfill,
      historicalUpdateCount: bucket.historicalUpdate,
      invalidClockCount: bucket.invalidClock,
      trackingStartMs: tStart,
      minP95Samples,
      insufficientSample,
      p50Sec,
      p95Sec,
      maxSec,
      publishP50Sec,
      publishToReceiptP50Sec,
      slaStatus,
    };
  });
}

/**
 * Derive upstream source latency (origin -> Worker receipt) in seconds across sources
 * with >= minSamples live events. Used for SLA monitoring & back-testing ONLY —
 * never subtract this from remainingSSec (which already includes elapsed time since origin).
 */
export function estimateSourceLatencySec(
  summary: SourceLatencySummary[],
  metric: 'p50Sec' | 'p95Sec' = 'p95Sec',
  minSamples = 3
): number | null {
  const candidates = summary
    .filter((s) => s.sampleCount >= minSamples && s[metric] !== null)
    .map((s) => s[metric]!)
    .sort((a, b) => a - b);
  if (candidates.length === 0) return null;
  return Number(percentile(candidates, 50).toFixed(1));
}

/**
 * Derive downstream Worker -> ESP32 delivery latency (p95 seconds) from real alert_acks.
 * Returns null when fewer than minSamples valid delivery lag measurements exist.
 */
export function estimateDownstreamLatencyP95Sec(
  deliveryLagMsList: number[],
  minSamples = 3
): number | null {
  const valid = deliveryLagMsList
    .filter((ms) => Number.isFinite(ms) && ms >= 0 && ms <= 600_000)
    .sort((a, b) => a - b);
  if (valid.length < minSamples) return null;
  return Number((percentile(valid, 95) / 1000).toFixed(1));
}

/** @deprecated Use estimateSourceLatencySec(summary, 'p50Sec', minSamples). */
export function estimateMeasuredSystemLatencySec(
  summary: SourceLatencySummary[],
  minSamples = 3
): number | null {
  return estimateSourceLatencySec(summary, 'p50Sec', minSamples);
}

const MAX_SEEN_RECEIPTS_PER_DB = 2_000;
const seenReceiptsByDb = new WeakMap<object, Map<string, number>>();

function getSeenReceiptsMap(db: D1Database): Map<string, number> {
  let map = seenReceiptsByDb.get(db as unknown as object);
  if (!map) {
    map = new Map<string, number>();
    seenReceiptsByDb.set(db as unknown as object, map);
  }
  return map;
}

// Log before cross-agency deduplication, preserving independently observed delays.
export async function recordReceipts(db: D1Database, batch: FetchAllResult, startedMs: number) {
  const keys = ['usgs', 'emsc', 'tmd'] as const;
  const statements = keys.map(key => db.prepare(
    `INSERT INTO feed_polls(source, started_ms, completed_ms, status, event_count)
     VALUES(?, ?, ?, ?, ?)
     ON CONFLICT(source) DO UPDATE SET started_ms=excluded.started_ms,
     completed_ms=excluded.completed_ms, status=excluded.status, event_count=excluded.event_count
     WHERE excluded.completed_ms >= feed_polls.completed_ms`
  ).bind(key.toUpperCase(), startedMs, batch.completed[key], batch.errors[key] ? 'error' : 'ok', batch.counts[key]));

  // Skip events already persisted in this isolate with an equal-or-earlier receipt time,
  // avoiding redundant json_each + PK lookups on every idle minute.
  const seen = getSeenReceiptsMap(db);
  const newEntries: Array<{ key: string; completedMs: number; row: (string | number | null)[] }> = [];
  for (const e of batch.events) {
    const completedMs = batch.completed[e.source.toLowerCase() as typeof keys[number]];
    const cacheKey = `${e.source}:${e.id}`;
    const prevMs = seen.get(cacheKey);
    if (prevMs !== undefined && completedMs >= prevMs) continue;
    newEntries.push({
      key: cacheKey,
      completedMs,
      row: [e.source, e.id, e.timeMs, completedMs, e.publishedMs ?? null, e.sourceUpdatedMs ?? null],
    });
  }

  // Keep D1 queries bounded, including on initial sync.
  for (let i = 0; i < newEntries.length; i += 150) {
    const chunk = newEntries.slice(i, i + 150).map((entry) => entry.row);
    statements.push(db.prepare(
      `INSERT INTO feed_receipts
       SELECT value->>0, value->>1, value->>2, value->>3, value->>4, value->>5
       FROM json_each(?) WHERE true
       ON CONFLICT(source, source_id) DO UPDATE SET first_received_ms=excluded.first_received_ms
       WHERE excluded.first_received_ms < feed_receipts.first_received_ms`
    ).bind(JSON.stringify(chunk)));
  }
  await db.batch(statements);

  // Record in isolate cache only after D1 batch succeeds.
  for (const entry of newEntries) {
    const prevMs = seen.get(entry.key);
    if (prevMs === undefined || entry.completedMs < prevMs) {
      seen.set(entry.key, entry.completedMs);
    }
  }
  if (seen.size > MAX_SEEN_RECEIPTS_PER_DB) {
    const overflow = seen.size - MAX_SEEN_RECEIPTS_PER_DB;
    let removed = 0;
    for (const oldKey of seen.keys()) {
      seen.delete(oldKey);
      if (++removed >= overflow) break;
    }
  }
}
