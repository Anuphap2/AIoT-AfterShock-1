import type { EscalationEntry, QuakeRole, RawQuakeEvent, SequenceRecord, StoredQuake } from '../types';
import { classifyRegime, haversineKm, wellsCoppersmithRadii } from './seismic';

const DEDUP_MAX_TIME_MS = 60_000; // 60 seconds
const DEDUP_MAX_DIST_KM = 50.0; // 50 km
const DEFAULT_WATCH_DAYS = 14;
const DAY_MS = 86_400_000;

export const SOURCE_PRIORITY: Record<string, number> = {
  USGS: 0,
  TMD: 1,
  EMSC: 2,
  SIM: 3,
};

export function shouldReplaceDuplicateFields(
  existing: Pick<StoredQuake, 'source' | 'mag' | 'magType' | 'lat' | 'lon' | 'depth' | 'place' | 'timeMs' | 'updatedMs' | 'detailUrl'>,
  incoming: Pick<StoredQuake, 'source' | 'mag' | 'magType' | 'lat' | 'lon' | 'depth' | 'place' | 'timeMs' | 'sourceUpdatedMs' | 'updatedMs' | 'detailUrl'>
): boolean {
  const existingPri = SOURCE_PRIORITY[existing.source] ?? 9;
  const incomingPri = SOURCE_PRIORITY[incoming.source] ?? 9;
  if (incomingPri < existingPri) return true;
  if (incomingPri > existingPri) return false;

  const incomingRevMs = incoming.sourceUpdatedMs ?? 0;
  if (incomingRevMs <= existing.updatedMs) return false;

  return (
    incoming.mag !== existing.mag ||
    incoming.magType !== existing.magType ||
    incoming.lat !== existing.lat ||
    incoming.lon !== existing.lon ||
    incoming.depth !== existing.depth ||
    incoming.place !== existing.place ||
    incoming.timeMs !== existing.timeMs ||
    (incoming.detailUrl !== undefined && incoming.detailUrl !== existing.detailUrl)
  );
}

export function isDuplicateEvent(a: Pick<RawQuakeEvent, 'timeMs' | 'lat' | 'lon'>, b: Pick<RawQuakeEvent, 'timeMs' | 'lat' | 'lon'>): boolean {
  if (Math.abs(a.timeMs - b.timeMs) > DEDUP_MAX_TIME_MS) return false;
  return haversineKm(a.lat, a.lon, b.lat, b.lon) <= DEDUP_MAX_DIST_KM;
}

/**
 * Deduplicate an incoming batch from USGS, EMSC, and TMD before D1 persistence.
 * Priority: USGS > TMD > EMSC, preserving all agency names in mergedSources.
 */
export function deduplicateIncoming(rawEvents: RawQuakeEvent[]): StoredQuake[] {
  const sorted = [...rawEvents].sort((a, b) => {
    const pDiff = (SOURCE_PRIORITY[a.source] ?? 9) - (SOURCE_PRIORITY[b.source] ?? 9);
    if (pDiff !== 0) return pDiff;
    const revDiff = (b.sourceUpdatedMs ?? 0) - (a.sourceUpdatedMs ?? 0);
    if (revDiff !== 0) return revDiff;
    return a.timeMs - b.timeMs;
  });

  const canonical: StoredQuake[] = [];
  for (const ev of sorted) {
    const existing = canonical.find((c) => isDuplicateEvent(c, ev));
    if (existing) {
      if (!existing.mergedSources.includes(ev.source)) {
        existing.mergedSources.push(ev.source);
      }
      if (ev.updatedMs > existing.updatedMs) {
        existing.updatedMs = ev.updatedMs;
      }
      continue;
    }

    canonical.push({
      ...ev,
      mergedSources: [ev.source],
      clusterId: null,
      role: 'unclassified',
      isProvisional: true,
    });
  }

  return canonical.sort((a, b) => a.timeMs - b.timeMs);
}

export interface ClusterDecision {
  clusterId: string;
  role: QuakeRole;
  escalatedSequence: SequenceRecord | null;
  newSequence: SequenceRecord | null;
  reclassifyClusterToForeshock: boolean;
}

/**
 * Classify a newly ingested event against active sequences:
 * - If inside active sequence's aftershock zone & watch window:
 *   - Strictly larger (> mainMag + 0.1) -> Escalate to provisional mainshock; prior events become foreshocks.
 *   - Within uncertainty band (|mag - mainMag| <= 0.1) -> Mark 'unclassified' rather than forcing a label.
 *   - Strictly smaller (< mainMag - 0.1) -> Mark 'aftershock'.
 * - Otherwise if M >= 4.0 -> Open a new provisional mainshock sequence.
 */
export function assignClusterAndRole(
  ev: StoredQuake,
  activeSequences: SequenceRecord[]
): ClusterDecision {
  // Evaluate ALL matching active sequences instead of taking the first (largest-mag) row.
  // Rank by normalized distance (dist / aftershockZoneKm) -> raw distKm -> recency -> mainMag.
  const candidates: Array<{
    seq: SequenceRecord;
    distKm: number;
    normDist: number;
  }> = [];

  for (const seq of activeSequences) {
    if (ev.timeMs < seq.updatedMs - 30 * DAY_MS || ev.timeMs > seq.watchUntilMs) {
      continue;
    }
    const { aftershockZoneKm } = wellsCoppersmithRadii(seq.mainMag);
    const distKm = haversineKm(ev.lat, ev.lon, seq.lat, seq.lon);
    if (distKm > aftershockZoneKm) continue;
    candidates.push({ seq, distKm, normDist: distKm / Math.max(1, aftershockZoneKm) });
  }

  candidates.sort((a, b) => {
    if (Math.abs(a.normDist - b.normDist) > 1e-6) return a.normDist - b.normDist;
    if (Math.abs(a.distKm - b.distKm) > 1e-6) return a.distKm - b.distKm;
    if (a.seq.updatedMs !== b.seq.updatedMs) return b.seq.updatedMs - a.seq.updatedMs;
    return b.seq.mainMag - a.seq.mainMag;
  });

  if (candidates.length > 0) {
    const { seq, distKm } = candidates[0];

    if (ev.mag > seq.mainMag + 0.1) {
      const entry: EscalationEntry = {
        atMs: Date.now(),
        previousMainshockId: seq.mainshockId,
        previousMag: seq.mainMag,
        newMainshockId: ev.id,
        newMag: ev.mag,
        reason: `Larger event (${ev.mag.toFixed(1)}) occurred within ${distKm.toFixed(1)} km of provisional M${seq.mainMag.toFixed(1)} mainshock`,
      };
      const updatedSeq: SequenceRecord = {
        ...seq,
        mainshockId: ev.id,
        mainMag: ev.mag,
        lat: ev.lat,
        lon: ev.lon,
        depth: ev.depth,
        tectonicRegime: classifyRegime(ev.lat, ev.lon, ev.depth),
        watchUntilMs: ev.timeMs + DEFAULT_WATCH_DAYS * DAY_MS,
        updatedMs: ev.timeMs,
        escalationHistory: [...seq.escalationHistory, entry],
      };
      return {
        clusterId: seq.clusterId,
        role: 'mainshock',
        escalatedSequence: updatedSeq,
        newSequence: null,
        reclassifyClusterToForeshock: true,
      };
    }

    if (Math.abs(ev.mag - seq.mainMag) <= 0.1) {
      return {
        clusterId: seq.clusterId,
        role: 'unclassified',
        escalatedSequence: null,
        newSequence: null,
        reclassifyClusterToForeshock: false,
      };
    }

    return {
      clusterId: seq.clusterId,
      role: 'aftershock',
      escalatedSequence: null,
      newSequence: null,
      reclassifyClusterToForeshock: false,
    };
  }

  // Standalone / new mainshock sequence for significant regional events
  if (ev.mag >= 4.0) {
    const clusterId = `seq_${ev.id}`;
    const newSeq: SequenceRecord = {
      clusterId,
      mainshockId: ev.id,
      mainMag: ev.mag,
      lat: ev.lat,
      lon: ev.lon,
      depth: ev.depth,
      tectonicRegime: classifyRegime(ev.lat, ev.lon, ev.depth),
      watchUntilMs: ev.timeMs + DEFAULT_WATCH_DAYS * DAY_MS,
      updatedMs: ev.timeMs,
      escalationHistory: [],
    };
    return {
      clusterId,
      role: 'mainshock',
      escalatedSequence: null,
      newSequence: newSeq,
      reclassifyClusterToForeshock: false,
    };
  }

  return {
    clusterId: `solo_${ev.id}`,
    role: 'unclassified',
    escalatedSequence: null,
    newSequence: null,
    reclassifyClusterToForeshock: false,
  };
}
