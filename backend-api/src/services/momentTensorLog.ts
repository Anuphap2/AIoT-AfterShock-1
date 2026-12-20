/**
 * Append-only prospective Moment Tensor observation logger for M >= 5.6 events.
 *
 * Strictly observational — NEVER modifies ML features, forecasts, thresholds, or alert logic.
 * Records BOTH `mt_found` and `mt_not_found` (plus `fetch_error` and `no_usgs_id`) so future
 * availability-latency analysis has zero selection bias.
 */

export const MT_MIN_MAG = 5.6;
export const MT_TRACK_WINDOW_MS = 48 * 3_600_000;
export const MT_RECHECK_MISSING_MS = 5 * 60_000;
export const MT_RECHECK_FOUND_MS = 30 * 60_000;
export const MT_FETCH_TIMEOUT_MS = 5_000;
export const MT_MAX_CHECKS_PER_CYCLE = 2;

export type MtFetchStatus = 'mt_found' | 'mt_not_found' | 'fetch_error' | 'no_usgs_id';

export interface MtCandidateEvent {
  id: string;
  source: string;
  mag: number;
  timeMs: number;
  detailUrl?: string | null;
}

export interface ParsedMtProduct {
  fetchStatus: 'mt_found' | 'mt_not_found';
  mtProductId: string | null;
  mtType: string | null;
  mtUpdateTimeMs: number | null;
  mtParams: Record<string, unknown> | null;
}

export interface MtObservationRecord {
  eventId: string;
  source: string;
  usgsEventId: string | null;
  originTimeMs: number;
  firstSeenAtMs: number | null;
  checkedAtMs: number;
  firstMtSeenAtMs: number | null;
  mtUpdateTimeMs: number | null;
  fetchStatus: MtFetchStatus;
  mtProductId: string | null;
  mtType: string | null;
  mtParamsJson: string | null;
  errorMessage: string | null;
  observationHash: string;
  isProspective: 1;
}

export function extractUsgsEventId(
  event: Pick<MtCandidateEvent, 'id' | 'detailUrl'>
): string | null {
  if (event.id.startsWith('usgs_') && event.id.length > 5) {
    return event.id.slice(5);
  }
  const url = event.detailUrl ?? '';
  const match = url.match(/earthquake\.usgs\.gov\/earthquakes\/eventpage\/([^/?#]+)/i);
  return match?.[1] ?? null;
}

function parseFiniteNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

interface UsgsMtProduct {
  id?: string;
  type?: string;
  updateTime?: number;
  properties?: Record<string, unknown>;
}

/**
 * Extract the latest moment-tensor (or focal-mechanism fallback) product from USGS event GeoJSON.
 * Never fabricates missing nodal planes or timestamps.
 */
export function parseUsgsMomentTensorPayload(payload: unknown): ParsedMtProduct {
  const root = payload as {
    properties?: {
      products?: Record<string, UsgsMtProduct[] | undefined>;
    };
  };
  const products = root?.properties?.products;
  if (!products || typeof products !== 'object') {
    return {
      fetchStatus: 'mt_not_found',
      mtProductId: null,
      mtType: null,
      mtUpdateTimeMs: null,
      mtParams: null,
    };
  }

  for (const kind of ['moment-tensor', 'focal-mechanism'] as const) {
    const list = products[kind];
    if (!Array.isArray(list) || list.length === 0) continue;
    // Prefer the most recently updated product of this type
    const sorted = [...list].sort(
      (a, b) => Number(b?.updateTime ?? 0) - Number(a?.updateTime ?? 0)
    );
    const prod = sorted[0];
    const props = prod?.properties ?? {};
    const updateMs = parseFiniteNum(prod?.updateTime);
    const mtParams: Record<string, unknown> = {
      nodalPlane1Strike: parseFiniteNum(props['nodal-plane-1-strike']),
      nodalPlane1Dip: parseFiniteNum(props['nodal-plane-1-dip']),
      nodalPlane1Rake: parseFiniteNum(props['nodal-plane-1-rake']),
      nodalPlane2Strike: parseFiniteNum(props['nodal-plane-2-strike']),
      nodalPlane2Dip: parseFiniteNum(props['nodal-plane-2-dip']),
      nodalPlane2Rake: parseFiniteNum(props['nodal-plane-2-rake']),
      scalarMoment: parseFiniteNum(props['scalar-moment']),
      derivedMagnitude: parseFiniteNum(props['derived-magnitude']),
      derivedDepth: parseFiniteNum(props['derived-depth']),
      percentDoubleCouple: parseFiniteNum(props['percent-double-couple']),
      tensorMrr: parseFiniteNum(props['tensor-mrr']),
      tensorMtt: parseFiniteNum(props['tensor-mtt']),
      tensorMpp: parseFiniteNum(props['tensor-mpp']),
      tensorMrt: parseFiniteNum(props['tensor-mrt']),
      tensorMrp: parseFiniteNum(props['tensor-mrp']),
      tensorMtp: parseFiniteNum(props['tensor-mtp']),
      source: typeof props['eventsource'] === 'string' ? props['eventsource'] : null,
      evaluationStatus:
        typeof props['evaluation-status'] === 'string' ? props['evaluation-status'] : null,
    };
    return {
      fetchStatus: 'mt_found',
      mtProductId: prod?.id ?? null,
      mtType: prod?.type ?? kind,
      mtUpdateTimeMs: updateMs,
      mtParams,
    };
  }

  return {
    fetchStatus: 'mt_not_found',
    mtProductId: null,
    mtType: null,
    mtUpdateTimeMs: null,
    mtParams: null,
  };
}

/** Deterministic non-crypto hash (FNV-1a 32-bit hex) for retry deduplication. */
export function computeObservationHash(parts: {
  fetchStatus: MtFetchStatus;
  mtProductId: string | null;
  mtUpdateTimeMs: number | null;
  mtParamsJson: string | null;
  errorMessage: string | null;
}): string {
  const raw = JSON.stringify([
    parts.fetchStatus,
    parts.mtProductId,
    parts.mtUpdateTimeMs,
    parts.mtParamsJson,
    parts.errorMessage,
  ]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function shouldCheckMtEvent(
  lastState: { lastCheckedAtMs: number; latestStatus: string } | null,
  nowMs: number
): boolean {
  if (!lastState) return true;
  const elapsed = nowMs - lastState.lastCheckedAtMs;
  const minInterval =
    lastState.latestStatus === 'mt_found' ? MT_RECHECK_FOUND_MS : MT_RECHECK_MISSING_MS;
  return elapsed >= minInterval;
}

export async function appendMtObservation(
  db: D1Database,
  obs: MtObservationRecord
): Promise<{ inserted: boolean }> {
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO mt_observations
       (event_id, source, usgs_event_id, origin_time_ms, first_seen_at_ms, checked_at_ms,
        first_mt_seen_at_ms, mt_update_time_ms, fetch_status, mt_product_id, mt_type,
        mt_params_json, error_message, observation_hash, is_prospective)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      obs.eventId,
      obs.source,
      obs.usgsEventId,
      obs.originTimeMs,
      obs.firstSeenAtMs,
      obs.checkedAtMs,
      obs.firstMtSeenAtMs,
      obs.mtUpdateTimeMs,
      obs.fetchStatus,
      obs.mtProductId,
      obs.mtType,
      obs.mtParamsJson,
      obs.errorMessage,
      obs.observationHash,
      obs.isProspective
    )
    .run();
  return { inserted: (res.meta?.changes ?? 0) > 0 };
}

/**
 * Check up to MT_MAX_CHECKS_PER_CYCLE recent M>=5.6 events and append prospective MT observations.
 * Completely isolated from alerting/forecasting; swallows errors per event and logs status.
 */
export async function recordProspectiveMtObservations(
  db: D1Database,
  candidates: MtCandidateEvent[],
  nowMs: number,
  fetchImpl: typeof fetch = fetch
): Promise<{ checked: number; inserted: number; errors: number }> {
  const eligible = candidates
    .filter(
      (c) =>
        Number.isFinite(c.mag) &&
        c.mag >= MT_MIN_MAG &&
        c.timeMs >= nowMs - MT_TRACK_WINDOW_MS &&
        c.timeMs <= nowMs + 60_000
    )
    .sort((a, b) => b.timeMs - a.timeMs);

  let checked = 0;
  let inserted = 0;
  let errors = 0;

  for (const ev of eligible) {
    if (checked >= MT_MAX_CHECKS_PER_CYCLE) break;

    let lastState: { lastCheckedAtMs: number; latestStatus: string } | null = null;
    try {
      const latest = await db
        .prepare(
          `SELECT checked_at_ms, fetch_status FROM mt_observations
           WHERE event_id = ? ORDER BY checked_at_ms DESC LIMIT 1`
        )
        .bind(ev.id)
        .first<{ checked_at_ms: number; fetch_status: string }>();
      if (latest) {
        lastState = { lastCheckedAtMs: latest.checked_at_ms, latestStatus: latest.fetch_status };
      }
    } catch {
      // Table may not exist on older mocks; abort cleanly
      break;
    }

    // Check recheck interval BEFORE querying MIN(first_mt_seen_at_ms) to avoid wasted D1 reads.
    if (!shouldCheckMtEvent(lastState, nowMs)) continue;
    checked++;

    let earliestMtSeenMs: number | null = null;
    try {
      const firstMt = await db
        .prepare(
          `SELECT MIN(first_mt_seen_at_ms) AS first_mt_ms FROM mt_observations
           WHERE event_id = ? AND first_mt_seen_at_ms IS NOT NULL`
        )
        .bind(ev.id)
        .first<{ first_mt_ms: number | null }>();
      if (firstMt?.first_mt_ms != null && Number.isFinite(firstMt.first_mt_ms)) {
        earliestMtSeenMs = Number(firstMt.first_mt_ms);
      }
    } catch {
      // Ignore missing column/table edge cases; keep earliestMtSeenMs null
    }

    // Never fabricate first_seen_at_ms: read only real feed_receipts timestamp (or null if absent)
    let firstSeenAtMs: number | null = null;
    try {
      const rec = await db
        .prepare(
          `SELECT MIN(first_received_ms) AS first_rx FROM feed_receipts
           WHERE source_id = ?`
        )
        .bind(ev.id)
        .first<{ first_rx: number | null }>();
      if (rec?.first_rx != null && Number.isFinite(rec.first_rx)) {
        firstSeenAtMs = Number(rec.first_rx);
      }
    } catch {
      firstSeenAtMs = null;
    }

    const usgsId = extractUsgsEventId(ev);
    let fetchStatus: MtFetchStatus = 'no_usgs_id';
    let mtProductId: string | null = null;
    let mtType: string | null = null;
    let mtUpdateTimeMs: number | null = null;
    let mtParamsJson: string | null = null;
    let errorMessage: string | null = null;

    if (usgsId) {
      const url = `https://earthquake.usgs.gov/fdsnws/event/1/query?eventid=${encodeURIComponent(usgsId)}&format=geojson`;
      try {
        const resp = await fetchImpl(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'ASEAN-Aftershock-AIoT/1.0 (+https://github.com/Anuphap2/AIoT-AfterShock-1)',
          },
          signal: AbortSignal.timeout(MT_FETCH_TIMEOUT_MS),
        });
        if (!resp.ok) {
          fetchStatus = 'fetch_error';
          errorMessage = `HTTP ${resp.status}`;
          errors++;
        } else {
          const parsed = parseUsgsMomentTensorPayload(await resp.json());
          fetchStatus = parsed.fetchStatus;
          mtProductId = parsed.mtProductId;
          mtType = parsed.mtType;
          mtUpdateTimeMs = parsed.mtUpdateTimeMs;
          mtParamsJson = parsed.mtParams ? JSON.stringify(parsed.mtParams) : null;
        }
      } catch (err) {
        fetchStatus = 'fetch_error';
        errorMessage = (err instanceof Error ? err.message : String(err)).slice(0, 200);
        errors++;
      }
    }

    const firstMtSeenAtMs =
      fetchStatus === 'mt_found' ? (earliestMtSeenMs ?? nowMs) : earliestMtSeenMs;
    const observationHash = computeObservationHash({
      fetchStatus,
      mtProductId,
      mtUpdateTimeMs,
      mtParamsJson,
      errorMessage,
    });

    const res = await appendMtObservation(db, {
      eventId: ev.id,
      source: ev.source,
      usgsEventId: usgsId,
      originTimeMs: ev.timeMs,
      firstSeenAtMs,
      checkedAtMs: nowMs,
      firstMtSeenAtMs,
      mtUpdateTimeMs,
      fetchStatus,
      mtProductId,
      mtType,
      mtParamsJson,
      errorMessage,
      observationHash,
      isProspective: 1,
    });
    if (res.inserted) inserted++;
  }

  return { checked, inserted, errors };
}
