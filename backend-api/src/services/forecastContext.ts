import { watchHours, type Prior } from './watch';
import context from '../model/context.json';
import params from '../model/modelParams.json';
import { haversineKm } from './seismic';

export const HOUR = 3_600_000;
export const catalogEnd = context.endMs;
export { watchHours as checkpoints } from './watch';

export function observationWindow(age: number): number | null {
  if (age >= 48) return null;
  return watchHours.filter((hour) => hour <= age).pop() ?? null;
}

// UTC calendar years, clamping Feb 29 to Feb 28 as in pandas DateOffset.
export function historyStart(origin: number): number {
  const date = new Date(origin);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() - params.historyYears);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return date.getTime();
}

export type HistoryRow = {
  time_ms: number; lat: number; lon: number; mag: number; depth: number;
  source?: string; merged_sources?: string;
};

/**
 * LogReg-55 and the V8 sub-event gates were trained and tested on the USGS catalogue only.
 * EMSC/TMD list many extra small events, which would inflate counts the model never saw.
 * Keep USGS-confirmed rows, plus M>=4.5 (above USGS completeness) so that a slow USGS
 * solution does not hide a clearly significant aftershock.
 */
export function inTrainingCatalog(row: HistoryRow): boolean {
  if (row.mag >= 4.5 || row.source === 'USGS') return true;
  return row.merged_sources?.includes('"USGS"') ?? false;
}
const cells: Record<string, number[][]> = context.cells;

export function localHistory(lat: number, lon: number, origin: number, extra: HistoryRow[] = []) {
  const start = historyStart(origin);
  let count = 0;
  let maxMag = 0;
  const prior: Prior[] = [];
  const prior250: Prior[] = [];
  function add(time: number, y: number, x: number, mag: number, depth: number) {
    if (time < start || time >= origin || mag < 4) return;
    const distanceKm = haversineKm(lat, lon, y, x);
    if (distanceKm > 250) return;
    const row: Prior = { daysAgo: (origin - time) / 86_400_000, distanceKm, mag, depth };
    prior250.push(row);
    if (distanceKm > params.historyRadiusKm) return;
    prior.push(row);
    if (mag < params.minHistoryMag) return;
    count++;
    maxMag = Math.max(maxMag, mag);
  }
  // 250 km fits inside ±3 degrees latitude and ±3 longitude in the ASEAN grid (-11..29).
  for (let y = Math.floor(lat) - 3; y <= Math.floor(lat) + 3; y++) {
    for (let x = Math.floor(lon) - 3; x <= Math.floor(lon) + 3; x++) {
      for (const [time, a, b, mag, depth] of cells[y + ',' + x] ?? []) add(time, a, b, mag, depth);
    }
  }
  for (const row of extra) {
    if (row.time_ms >= catalogEnd && inTrainingCatalog(row)) add(row.time_ms, row.lat, row.lon, row.mag, row.depth);
  }
  return { prior, prior250, count, maxMag, startMs: start, endMs: origin, available: start >= context.startMs };
}

// Match Python's nearest fault vertex on the unit sphere.
export function nearestFaultKm(lat: number, lon: number) {
  const y = lat * Math.PI / 180;
  const x = lon * Math.PI / 180;
  const q = [Math.cos(y) * Math.cos(x), Math.cos(y) * Math.sin(x), Math.sin(y)];
  let best = 4;
  function visit(lo: number, hi: number, axis: number) {
    if (lo >= hi) return;
    const mid = (lo + hi) >>> 1;
    const point = context.faultXYZ[mid];
    const delta = q[axis] - point[axis];
    best = Math.min(best, (q[0]-point[0])**2 + (q[1]-point[1])**2 + (q[2]-point[2])**2);
    const next = (axis + 1) % 3;
    if (delta < 0) visit(lo, mid, next);
    else visit(mid + 1, hi, next);
    if (delta * delta < best) {
      if (delta < 0) visit(mid + 1, hi, next);
      else visit(lo, mid, next);
    }
  }
  visit(0, context.faultXYZ.length, 0);
  return 12742 * Math.asin(Math.sqrt(best) / 2);
}
