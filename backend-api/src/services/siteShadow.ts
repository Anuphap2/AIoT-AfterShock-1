import type { PredictionResult } from '../types';
import { computeSiteImpact, haversineKm, lookupVs30AndBasin, type Vs30GridData } from './seismic';
import { outOfReach, REFERENCE_SITES, siteHazardAt, THAI_SITES, type SiteRegion } from './siteHazard';

export type SiteDecision = { name: string; region: SiteRegion; p3: number; p4: number; tier: 'SOUND' | 'WATCH' | 'NONE'; v8: boolean };

/**
 * Score every reference site once per sequence and checkpoint, next to what V8 would have done
 * there. Returns only sites where either policy reacts (absent = both silent), or null when the
 * forecast cannot be scored. The stored row doubles as a cache, so the 62-site calculation runs
 * at most nine times per sequence instead of every cron minute.
 */
export async function recordSiteDecisions(
  db: D1Database, forecast: PredictionResult, v8Elevated: boolean, grid: Vs30GridData, nowMs: number
): Promise<SiteDecision[] | null> {
  const { event: ev, siteHazard, mlComparison: ml } = forecast;
  if (!siteHazard || ml.stale || ml.checkpointHours === null) return null;
  const minute = Math.round(ml.checkpointHours * 60);
  const saved = await db.prepare('SELECT sites_json FROM site_alert_shadow WHERE sequence_id = ? AND checkpoint_min = ?')
    .bind(ev.id, minute).first<{ sites_json: string }>();
  if (saved) return JSON.parse(saved.sites_json) as SiteDecision[];

  const sites: SiteDecision[] = [];
  for (const { name, region, lat, lon } of REFERENCE_SITES) {
    const soil = lookupVs30AndBasin(grid, lat, lon);
    const offset = soil.siteAmpMmi + soil.basinOffsetMmi;
    const dist = haversineKm(ev.lat, ev.lon, lat, lon);
    const v8 = v8Elevated && (dist <= 300 || mainshockImpact(ev, lat, lon, grid, nowMs).estimatedMmi >= 3);
    if (!v8 && outOfReach(siteHazard.expectedM4, ev.mag, ev.depth, dist, offset)) continue;
    const { p3, p4, tier } = siteHazardAt(siteHazard.expectedM4, ev.mag, ev.depth, dist, offset);
    if (v8 || tier !== 'NONE') sites.push({ name, region, p3: Number(p3.toFixed(5)), p4: Number(p4.toFixed(5)), tier, v8 });
  }
  await db.prepare(
    `INSERT OR IGNORE INTO site_alert_shadow
     (sequence_id, checkpoint_min, origin_ms, computed_ms, mag, expected_m4, sites_json) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(ev.id, minute, ev.timeMs, nowMs, ev.mag, siteHazard.expectedM4, JSON.stringify(sites)).run();
  return sites;
}

function mainshockImpact(
  ev: { lat: number; lon: number; depth: number; mag: number; timeMs: number },
  lat: number, lon: number, grid: Vs30GridData, nowMs: number
) {
  return computeSiteImpact({
    eventLat: ev.lat, eventLon: ev.lon, eventDepthKm: ev.depth, eventMag: ev.mag, eventTimeMs: ev.timeMs,
    nowMs, userLat: lat, userLon: lon, vs30Grid: grid,
  });
}

/** Will the event itself plausibly be felt (MMI >= 3) at any reference site in Thailand? */
export function feltInThailand(
  ev: { lat: number; lon: number; depth: number; mag: number; originMs: number }, grid: Vs30GridData, nowMs: number
): boolean {
  return THAI_SITES.some((s) => mainshockImpact({ ...ev, timeMs: ev.originMs }, s.lat, s.lon, grid, nowMs).estimatedMmiUpper >= 3);
}

/**
 * Push text for the Thai sites that crossed the sound threshold, most exposed first.
 * No percentages: P4 has not been calibrated against measured shaking. It is 1.9x the count of
 * median-MMI exceedances but 0.74x once the reference includes the same intensity scatter.
 */
export function siteAlertText(ev: { magType: string; mag: number; place: string }, sites: string[]) {
  return {
    title: 'อาฟเตอร์ช็อกอาจสั่นถึงประเทศไทย',
    summary: `หลังเหตุ ${ev.magType} ${ev.mag.toFixed(1)} ที่ ${ev.place} จุดที่อาจรู้สึกชัดใน 24 ชม.: ${sites.slice(0, 5).join(', ')}`,
  };
}

/** Sites allowed to trigger a push: Thailand only, sound level only, most exposed first. */
export function pushSites(sites: SiteDecision[]): string[] {
  return sites.filter((s) => s.region === 'th' && s.tier === 'SOUND').sort((a, b) => b.p4 - a.p4).map((s) => s.name);
}

export type ShadowRow = { sequence_id: string; origin_ms: number; mag: number; checkpoint_min: number; sites_json: string };

/** One sound per site and sequence, the same unit as the back-test. 'asean' includes Thailand. */
export function summarizeShadow(rows: ShadowRow[]) {
  const count = () => ({ siteSounds: 0, v8Sounds: 0 });
  const total = { thailand: count(), asean: count() };
  const seen = new Set<string>();
  const add = (kind: 'siteSounds' | 'v8Sounds', id: string, s: SiteDecision) => {
    const key = `${kind}|${id}|${s.name}`;
    if (seen.has(key)) return;
    seen.add(key);
    total.asean[kind]++;
    if (s.region === 'th') total.thailand[kind]++;
  };
  for (const row of rows) {
    for (const s of JSON.parse(row.sites_json) as SiteDecision[]) {
      if (s.tier === 'SOUND') add('siteSounds', row.sequence_id, s);
      if (s.v8) add('v8Sounds', row.sequence_id, s);
    }
  }
  return { sequences: new Set(rows.map((r) => r.sequence_id)).size, ...total };
}
