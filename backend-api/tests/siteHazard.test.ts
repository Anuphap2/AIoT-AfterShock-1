import { afterEach, describe, expect, it, vi } from 'vitest';
import samples from '../../ml-pipeline/output/site_hazard_samples.json';
import { app } from '../src/index';
import { evaluateIoTAlert } from '../src/services/alertEngine';
import { catalogEnd, HOUR } from '../src/services/forecastContext';
import { modelParams, runHybridPrediction, vs30Grid } from '../src/services/mlInference';
import { expectedM4Next24h, outOfReach, REFERENCE_SITES, SITE_SOUND_P4, siteHazardAt, siteShares, THAI_SITES } from '../src/services/siteHazard';
import { feltInThailand, pushSites, recordSiteDecisions, siteAlertText, summarizeShadow, type ShadowRow } from '../src/services/siteShadow';

afterEach(() => { vi.useRealTimers(); });

const parents = [1, 2, 3, 4].map((h) => ({ minutes: h * 60, mag: 4.4, distanceKm: 5 }));
const predict = (userLat: number, over = {}) => runHybridPrediction({
  mode: 'live', id: 'm63', mag: 6.3, lat: 19.75, lon: 99.72, depth: 7, place: 'Test', timeMs: catalogEnd + HOUR,
  nowMs: catalogEnd + 7 * HOUR, observationHours: 6, observedAftershocksCount: 4, observedMaxAftershockMag: 4.4,
  parents, userLat, userLon: 99.72, ...over,
});

describe('Site hazard', () => {
  it('matches Python to 1e-6', () => {
    for (const s of samples.shares) {
      siteShares(s.mag, s.depth, s.dist, s.offset).forEach((v, i) => expect(Math.abs(v - s.shares[i])).toBeLessThan(1e-6));
    }
    for (const s of samples.counts) {
      const prior = modelParams.regimes[s.subduction ? 'subduction' : 'crustal'];
      expect(Math.abs(expectedM4Next24h(s.mag, s.minute / 1440, s.p48, s.n, prior) - s.expected)).toBeLessThan(1e-6);
    }
  });

  it('sounds beside a dangerous sequence but stays silent 280 km away under both policies', () => {
    const near = predict(19.75);
    const far = predict(19.75 - 280 / 111.2);
    expect(near.siteHazard!.tier).toBe('SOUND');
    expect(far.siteImpact.epicentralDistKm).toBeGreaterThan(275);
    expect(far.siteHazard!.p4).toBeLessThan(SITE_SOUND_P4);
    const ask = (site: boolean, at = far) => evaluateIoTAlert({
      event: { id: 'm63', mag: 6.3, timeMs: 0 }, nowMs: 7 * HOUR, stale: false,
      estimatedMmi: at.siteImpact.estimatedMmi,
      watchLevel: site ? 'WATCH' : 'ELEVATED', siteMmiOnly: site ? at.siteImpact.estimatedMmiUpper : undefined,
    });
    expect(ask(false, near).shouldAlert).toBe(true);
    expect(ask(false).shouldAlert).toBe(false);
    expect(ask(true)).toMatchObject({ shouldAlert: false, buzzer: 0 });
  });

  it('never skips a site that the full calculation would flag', () => {
    let skipped = 0;
    for (const mag of [4.8, 5.5, 6.3, 7, 7.7, 8.6]) for (const depth of [0, 10, 40, 120, 300])
      for (const n of [0.03, 0.5, 3, 20, 100]) for (const offset of [-0.25, 0, 0.9])
        for (let dist = 0; dist <= 3000; dist += 50) {
          if (!outOfReach(n, mag, depth, dist, offset)) continue;
          skipped++;
          if (siteHazardAt(n, mag, depth, dist, offset).tier !== 'NONE') throw new Error([mag, depth, n, offset, dist].join());
        }
    expect(skipped).toBeGreaterThan(5000);
  });

  it('is null without a valid checkpoint and falls with distance', () => {
    expect(predict(19.75, { stale: true }).siteHazard).toBeNull();
    const p = [0, 50, 150, 400, 1000].map((d) => siteHazardAt(2, 6, 10, d, 0).p4);
    expect([...p].sort((a, b) => b - a)).toEqual(p);
  });

  it('records each checkpoint once and keeps only sites that react', async () => {
    const rows = new Map<string, ShadowRow>();
    const DB = { prepare: (sql: string) => ({ bind: (...a: unknown[]) => ({
      first: async () => rows.get(`${a[0]}:${a[1]}`) ?? null,
      run: async () => {
        expect(sql).toContain('INSERT OR IGNORE INTO site_alert_shadow');
        rows.set(`${a[0]}:${a[1]}`, { sequence_id: a[0], checkpoint_min: a[1], origin_ms: a[2], mag: a[4], sites_json: a[6] } as ShadowRow);
      },
    }) }) } as unknown as D1Database;
    const first = (await recordSiteDecisions(DB, predict(19.75), true, vs30Grid, catalogEnd + 7 * HOUR))!;
    expect(await recordSiteDecisions(DB, predict(19.75), false, vs30Grid, catalogEnd + 7 * HOUR)).toEqual(first);
    expect([REFERENCE_SITES.length, THAI_SITES.length]).toEqual([62, 25]);
    expect(rows.size).toBe(1);
    expect(first.find((s) => s.name === 'Chiang Rai')).toMatchObject({ tier: 'SOUND', v8: true });
    expect(first.find((s) => s.name === 'Hat Yai')).toBeUndefined();
    expect(await recordSiteDecisions(DB, predict(19.75, { stale: true }), true, vs30Grid, 0)).toBeNull();
    const sum = summarizeShadow([...rows.values(), ...rows.values()]);
    expect(sum.sequences).toBe(1);
    expect(sum.thailand.siteSounds).toBeGreaterThan(0);
    expect(sum.thailand.siteSounds).toBeLessThan(sum.thailand.v8Sounds);
    expect(sum.asean.v8Sounds).toBeGreaterThanOrEqual(sum.thailand.v8Sounds);
  });

  it('logs an Indonesian sequence for ASEAN but never pushes it', async () => {
    const DB = { prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({}) }) }) } as unknown as D1Database;
    const palu = predict(-0.9, { id: 'palu', lat: -0.9, lon: 119.88, userLon: 119.88 });
    const sites = (await recordSiteDecisions(DB, palu, true, vs30Grid, catalogEnd + 7 * HOUR))!;
    expect(sites.find((s) => s.name === 'Palu')).toMatchObject({ region: 'asean', tier: 'SOUND' });
    expect(pushSites(sites)).toEqual([]);
    const sum = summarizeShadow([{ sequence_id: 'palu', sites_json: JSON.stringify(sites) } as ShadowRow]);
    expect(sum.asean.siteSounds).toBeGreaterThan(0);
    expect(sum.thailand).toEqual({ siteSounds: 0, v8Sounds: 0 });
    // Mixed list: only Thai SOUND sites survive.
    const thai = { name: 'Phayao', region: 'th' as const, p3: 0.2, p4: 0.1, tier: 'SOUND' as const, v8: true };
    expect(pushSites([...sites, thai, { ...thai, name: 'Nan', tier: 'WATCH' }])).toEqual(['Phayao']);
  });

  it('names exposed sites in the push without a percentage', () => {
    const { title, summary } = siteAlertText({ magType: 'Mw', mag: 6.3, place: 'Mae Lao' }, ['Chiang Rai', 'Phayao']);
    expect(summary).toContain('Chiang Rai, Phayao');
    expect(title + summary).not.toContain('%');
  });

  it('only calls an event felt in Thailand when shaking can reach it', () => {
    const at = { depth: 10, originMs: 0 };
    expect(feltInThailand({ ...at, lat: 22.0, lon: 95.9, mag: 7.7 }, vs30Grid, HOUR)).toBe(true);
    expect(feltInThailand({ ...at, lat: 7, lon: 126.5, mag: 6.8 }, vs30Grid, HOUR)).toBe(false);
  });

  it('switches the device decision only when SITE_ALERT_MODE is active', async () => {
    const time = catalogEnd + HOUR;
    vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(time + 7 * HOUR);
    const row = { id: 'm63', lat: 19.75, lon: 99.72, time_ms: time, mag: 6.3, mag_type: 'Mw',
      role: 'mainshock', source: 'USGS', depth: 7, place: 'Test', cluster_id: 'm63' };
    const DB = { prepare: (sql: string) => ({
      bind: () => ({
        first: async () => sql.includes('earthquakes') ? row : null,
        all: async () => ({ results: sql.includes('mag >= 3.5')
          ? parents.map((p) => ({ ...row, mag: p.mag, time_ms: time + p.minutes * 60_000 })) : [] }),
        run: async () => ({ meta: { changes: 1 } }),
      }),
      first: async () => ({ ran_at_ms: Date.now(), status: 'ok' }),
    }) };
    const get = async (mode: string, lat: number) => (await app.request(
      `/api/iot/status?eventId=m63&lat=${lat}&lon=99.72`, {}, { DB, SITE_ALERT_MODE: mode })).json() as Promise<Record<string, unknown>>;
    const farLat = 19.75 - 280 / 111.2;
    // Not clearly felt 280 km away, so silent there; the sequence itself is still ELEVATED.
    expect(await get('shadow', farLat)).toMatchObject({ shouldAlert: false, buzzer: 0, tier: 'ELEVATED', siteTier: expect.any(String) });
    expect(await get('shadow', 19.75)).toMatchObject({ shouldAlert: true, buzzer: 2, alertReason: 'AFTERSHOCK_ELEVATED' });
    const far = await get('active', farLat);
    expect(far).toMatchObject({ shouldAlert: false, buzzer: 0, elevatedLatched: false });
    expect(far.tier).not.toBe('ELEVATED');
    expect(await get('active', 19.75)).toMatchObject({ shouldAlert: true, buzzer: 2, tier: 'ELEVATED' });
  });
});
