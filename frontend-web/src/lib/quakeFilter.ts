import type { StoredQuake } from '../types';
import { detectRegion } from './flags';
import { haversineKmClient } from './humanize';

export type DateFilterMode = 'today' | 'all' | '24h' | 'single' | 'range';
export type DepthFilter = 'all' | 'shallow' | 'medium' | 'deep';

export interface QuakeFilterState {
  dateMode: DateFilterMode;
  singleDate: string; // YYYY-MM-DD (local)
  rangeStart: string; // YYYY-MM-DD (local)
  rangeEnd: string;   // YYYY-MM-DD (local)
  timeStart: string;  // HH:MM (local, default '00:00')
  timeEnd: string;    // HH:MM (local, default '23:59')
  minMag: number;
  maxDistKm: number;
  depthFilter: DepthFilter;
  placeQuery: string;
  anchorPlace: { name: string; lat: number; lon: number } | null;
}

export function formatLocalDateInput(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatLocalTimeInput(d: Date = new Date()): string {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function createDefaultQuakeFilter(): QuakeFilterState {
  const now = new Date();
  const todayStr = formatLocalDateInput(now);
  const weekAgo = new Date(now);
  weekAgo.setDate(weekAgo.getDate() - 7);
  return {
    dateMode: 'today',
    singleDate: todayStr,
    rangeStart: formatLocalDateInput(weekAgo),
    rangeEnd: todayStr,
    timeStart: '00:00',
    timeEnd: formatLocalTimeInput(now),
    minMag: 0,
    maxDistKm: 0,
    depthFilter: 'all',
    placeQuery: '',
    anchorPlace: null,
  };
}

function localDayStartMs(dateStr: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0).getTime();
}

function localDayEndMs(dateStr: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999).getTime();
}

export function isTodayLocal(timeMs: number, now: Date = new Date()): boolean {
  const d = new Date(timeMs);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function countTodayEvents(events: StoredQuake[]): number {
  const now = new Date();
  let c = 0;
  for (const ev of events) {
    if (isTodayLocal(ev.timeMs, now)) c++;
  }
  return c;
}

function parseTimeMinutes(hhmm: string): number | null {
  if (!hhmm) return null;
  const parts = hhmm.split(':').map(Number);
  if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
  return parts[0] * 60 + parts[1];
}

export function filterQuakeEvents(
  events: StoredQuake[],
  filter: QuakeFilterState,
  userLat: number,
  userLon: number
): StoredQuake[] {
  const now = new Date();
  const nowMs = now.getTime();
  const refLat = filter.anchorPlace?.lat ?? userLat;
  const refLon = filter.anchorPlace?.lon ?? userLon;
  const q = filter.placeQuery.trim().toLowerCase();

  const isCustomTimeOfDay =
    filter.timeStart !== '00:00' ||
    (filter.timeEnd !== '23:59' &&
      !(filter.dateMode === 'today' && filter.timeEnd === formatLocalTimeInput(now)));
  const startMin = parseTimeMinutes(filter.timeStart) ?? 0;
  const endMin = parseTimeMinutes(filter.timeEnd) ?? 1439;

  let rangeMinMs: number | null = null;
  let rangeMaxMs: number | null = null;
  if (filter.dateMode === 'single') {
    rangeMinMs = localDayStartMs(filter.singleDate);
    rangeMaxMs = localDayEndMs(filter.singleDate);
  } else if (filter.dateMode === 'range') {
    const s = localDayStartMs(filter.rangeStart);
    const e = localDayEndMs(filter.rangeEnd);
    if (s !== null && e !== null && s > e) {
      rangeMinMs = localDayStartMs(filter.rangeEnd);
      rangeMaxMs = localDayEndMs(filter.rangeStart);
    } else {
      rangeMinMs = s;
      rangeMaxMs = e;
    }
  }

  return events.filter((ev) => {
    // 1. Date / Time filter
    if (filter.dateMode === 'today') {
      if (!isTodayLocal(ev.timeMs, now)) return false;
    } else if (filter.dateMode === '24h') {
      if (nowMs - ev.timeMs > 24 * 3600_000) return false;
    } else if (filter.dateMode === 'single' || filter.dateMode === 'range') {
      if (rangeMinMs !== null && ev.timeMs < rangeMinMs) return false;
      if (rangeMaxMs !== null && ev.timeMs > rangeMaxMs) return false;
    }

    // 1b. Time-of-day window filter (e.g. 06:00–12:00 or overnight 22:00–04:00)
    if (isCustomTimeOfDay) {
      const evDate = new Date(ev.timeMs);
      const evMin = evDate.getHours() * 60 + evDate.getMinutes();
      if (startMin <= endMin) {
        if (evMin < startMin || evMin > endMin) return false;
      } else {
        // Overnight wrap-around window
        if (evMin < startMin && evMin > endMin) return false;
      }
    }

    // 2. Magnitude
    if (filter.minMag > 0 && ev.mag < filter.minMag) return false;

    // 3. Depth
    if (filter.depthFilter === 'shallow' && ev.depth > 70) return false;
    if (filter.depthFilter === 'medium' && (ev.depth <= 70 || ev.depth > 300)) return false;
    if (filter.depthFilter === 'deep' && ev.depth <= 300) return false;

    // 4. Distance
    const dist = haversineKmClient(refLat, refLon, ev.lat, ev.lon);
    if (filter.maxDistKm > 0 && dist > filter.maxDistKm) return false;

    // 5. Place text query (when not using geocoded anchor pin)
    if (!filter.anchorPlace && q) {
      const reg = detectRegion(ev.place, ev.lat, ev.lon);
      if (!ev.place.toLowerCase().includes(q) && !reg.countryTh.toLowerCase().includes(q)) {
        return false;
      }
    }

    return true;
  });
}

export function countActiveSecondaryFilters(filter: QuakeFilterState): number {
  const nowStr = formatLocalTimeInput(new Date());
  const hasCustomTime =
    filter.timeStart !== '00:00' ||
    (filter.timeEnd !== '23:59' && !(filter.dateMode === 'today' && filter.timeEnd === nowStr));
  return (
    (filter.minMag > 0 ? 1 : 0) +
    (filter.maxDistKm > 0 ? 1 : 0) +
    (filter.depthFilter !== 'all' ? 1 : 0) +
    (hasCustomTime ? 1 : 0) +
    (filter.dateMode === 'single' || filter.dateMode === 'range' || filter.dateMode === '24h' ? 1 : 0) +
    (filter.anchorPlace || filter.placeQuery.trim().length > 0 ? 1 : 0)
  );
}
