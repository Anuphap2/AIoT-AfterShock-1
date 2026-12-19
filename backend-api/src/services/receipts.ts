import type { FetchAllResult } from './fetcher';

export const BACKFILL_CUTOFF_MS = 2 * 3_600_000; // Exclude initial >2h catalog imports
export const LATENCY_WARN_SEC = 300; // 5 min (WATCH miss rate nears 5%)
export const LATENCY_CRITICAL_SEC = 600; // 10 min (WATCH miss rate >7%)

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
  excludedBackfillCount: number;
  p50Sec: number | null;
  p95Sec: number | null;
  maxSec: number | null;
  publishP50Sec: number | null;
  publishToReceiptP50Sec: number | null;
  slaStatus: 'ok' | 'warn' | 'critical' | 'no_data';
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

/**
 * Summarize per-source origin-to-Worker-receipt latency while filtering out
 * initial backfill items (>2h old on first receipt) and negative clock skew.
 * Also separates origin->publish and publish->receipt medians when published_ms exists.
 */
export function summarizeFeedLatency(rows: ReceiptLatencyRow[]): SourceLatencySummary[] {
  const sources = ['USGS', 'TMD', 'EMSC'];
  const grouped = new Map<
    string,
    { live: number[]; pub: number[]; pubToRec: number[]; excluded: number }
  >();
  for (const s of sources) grouped.set(s, { live: [], pub: [], pubToRec: [], excluded: 0 });

  for (const row of rows) {
    const key = String(row.source || '').toUpperCase();
    if (!grouped.has(key)) grouped.set(key, { live: [], pub: [], pubToRec: [], excluded: 0 });
    const bucket = grouped.get(key)!;
    const ms = Number(row.origin_to_receipt_ms);
    if (!Number.isFinite(ms) || ms < -60_000 || ms > BACKFILL_CUTOFF_MS) {
      bucket.excluded++;
      continue;
    }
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
    if (sorted.length === 0) {
      return {
        source,
        sampleCount: 0,
        excludedBackfillCount: bucket.excluded,
        p50Sec: null,
        p95Sec: null,
        maxSec: null,
        publishP50Sec: null,
        publishToReceiptP50Sec: null,
        slaStatus: 'no_data' as const,
      };
    }
    const p50Sec = Number(percentile(sorted, 50).toFixed(1));
    const p95Sec = Number(percentile(sorted, 95).toFixed(1));
    const maxSec = Number(sorted[sorted.length - 1].toFixed(1));
    const pubSorted = bucket.pub.sort((a, b) => a - b);
    const ptrSorted = bucket.pubToRec.sort((a, b) => a - b);
    const publishP50Sec = pubSorted.length ? Number(percentile(pubSorted, 50).toFixed(1)) : null;
    const publishToReceiptP50Sec = ptrSorted.length ? Number(percentile(ptrSorted, 50).toFixed(1)) : null;
    const slaStatus: SourceLatencySummary['slaStatus'] =
      p95Sec <= LATENCY_WARN_SEC ? 'ok' : p95Sec <= LATENCY_CRITICAL_SEC ? 'warn' : 'critical';
    return {
      source,
      sampleCount: sorted.length,
      excludedBackfillCount: bucket.excluded,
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
  const rows = batch.events.map(e => [
    e.source, e.id, e.timeMs, batch.completed[e.source.toLowerCase() as typeof keys[number]],
    e.publishedMs ?? null, e.sourceUpdatedMs ?? null,
  ]);
  // Keep D1 queries bounded, including on initial sync.
  for (let i = 0; i < rows.length; i += 150) {
    statements.push(db.prepare(
      `INSERT INTO feed_receipts
       SELECT value->>0, value->>1, value->>2, value->>3, value->>4, value->>5
       FROM json_each(?) WHERE true
       ON CONFLICT(source, source_id) DO UPDATE SET first_received_ms=excluded.first_received_ms
       WHERE excluded.first_received_ms < feed_receipts.first_received_ms`
    ).bind(JSON.stringify(rows.slice(i, i + 150))));
  }
  await db.batch(statements);
}
