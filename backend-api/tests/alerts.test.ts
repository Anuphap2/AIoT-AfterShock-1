import { describe, expect, it } from 'vitest';
import { app, runIngestionCycle } from '../src/index';
import { summarizeFeedLatency } from '../src/services/receipts';
import {
  buildIngestionAlerts,
  evaluateIoTAlert,
  rankIoTCandidate,
} from '../src/services/alertEngine';
import type { StoredQuake } from '../src/types';

const NOW = Date.UTC(2026, 11, 18, 0, 0, 0);

function makeQuake(overrides: Partial<StoredQuake> = {}): StoredQuake {
  return {
    id: 'eq_test_1',
    source: 'USGS',
    mergedSources: ['USGS'],
    mag: 6.0,
    magType: 'mww',
    lat: 19.75,
    lon: 99.72,
    depth: 10,
    place: 'Chiang Rai, Thailand',
    timeMs: NOW - 5 * 60_000,
    updatedMs: NOW - 4 * 60_000,
    clusterId: 'eq_test_1',
    role: 'mainshock',
    isProvisional: true,
    ...overrides,
  };
}

describe('Core Level-1 Alert Engine policy', () => {
  it('stays silent and enters fail-safe when feed is stale or missing', () => {
    const staleRes = evaluateIoTAlert({
      event: makeQuake(),
      estimatedMmi: 6.2,
      epicentralDistKm: 20,
      watchLevel: 'ELEVATED',
      stale: true,
      nowMs: NOW,
    });
    expect(staleRes).toMatchObject({
      alertId: null,
      shouldAlert: false,
      buzzer: 0,
      alertReason: 'STALE_OR_NO_DATA',
    });

    const emptyRes = evaluateIoTAlert({
      event: null,
      estimatedMmi: 0,
      epicentralDistKm: 0,
      watchLevel: null,
      stale: false,
      nowMs: NOW,
    });
    expect(emptyRes.shouldAlert).toBe(false);
    expect(emptyRes.buzzer).toBe(0);
  });

  it('never fires mainshock buzzer on historical/backfilled events older than 30 minutes', () => {
    const oldQuake = makeQuake({ id: 'old_m75', mag: 7.5, timeMs: NOW - 2 * 3_600_000 });
    const res = evaluateIoTAlert({
      event: oldQuake,
      estimatedMmi: 6.5,
      epicentralDistKm: 50,
      watchLevel: 'MONITOR',
      stale: false,
      nowMs: NOW,
    });
    expect(res).toMatchObject({
      alertId: null,
      shouldAlert: false,
      buzzer: 0,
      alertReason: 'HISTORICAL_SILENT',
      fresh: false,
    });
  });

  it('triggers critical and alert one-shot buzzer with deterministic alertId on fresh felt shaking', () => {
    const fresh = makeQuake({ id: 'fresh_m62', mag: 6.2, timeMs: NOW - 4 * 60_000 });
    const crit = evaluateIoTAlert({
      event: fresh,
      estimatedMmi: 5.4,
      epicentralDistKm: 40,
      watchLevel: null,
      stale: false,
      nowMs: NOW,
    });
    expect(crit).toMatchObject({
      alertId: 'shake:fresh_m62',
      shouldAlert: true,
      buzzer: 3,
      alertReason: 'SHAKE_CRITICAL',
      fresh: true,
    });

    const alert = evaluateIoTAlert({
      event: fresh,
      estimatedMmi: 4.2,
      epicentralDistKm: 120,
      watchLevel: 'WATCH',
      stale: false,
      nowMs: NOW,
    });
    expect(alert).toMatchObject({
      alertId: 'shake:fresh_m62',
      shouldAlert: true,
      buzzer: 2,
      alertReason: 'SHAKE_ALERT',
    });
  });

  it('keeps WATCH silent and fires ELEVATED only when nearby/felt within 48h', () => {
    const active = makeQuake({ id: 'seq_1', mag: 5.6, timeMs: NOW - 2 * 3_600_000 });

    const watchOnly = evaluateIoTAlert({
      event: active,
      estimatedMmi: 2.5,
      epicentralDistKm: 80,
      watchLevel: 'WATCH',
      stale: false,
      nowMs: NOW,
    });
    expect(watchOnly).toMatchObject({ shouldAlert: false, buzzer: 0, alertId: null, alertReason: 'WATCH_SILENT' });

    const elevNear = evaluateIoTAlert({
      event: active,
      estimatedMmi: 2.8,
      epicentralDistKm: 150,
      watchLevel: 'ELEVATED',
      stale: false,
      nowMs: NOW,
    });
    expect(elevNear).toMatchObject({
      shouldAlert: true,
      buzzer: 2,
      alertId: 'elevated:seq_1',
      alertReason: 'AFTERSHOCK_ELEVATED',
    });

    const elevFar = evaluateIoTAlert({
      event: active,
      estimatedMmi: 1.2,
      epicentralDistKm: 950,
      watchLevel: 'ELEVATED',
      stale: false,
      nowMs: NOW,
    });
    expect(elevFar.shouldAlert).toBe(false);
    expect(elevFar.buzzer).toBe(0);
  });

  it('builds deduplicated ingestion alerts only for fresh major mainshocks and escalations', () => {
    const alerts = buildIngestionAlerts(
      [
        { event: makeQuake({ id: 'fresh_m58', mag: 5.8, timeMs: NOW - 6 * 60_000 }), escalated: false },
        { event: makeQuake({ id: 'fresh_esc', mag: 6.4, clusterId: 'c1', timeMs: NOW - 12 * 60_000 }), escalated: true, previousMainMag: 5.2 },
        { event: makeQuake({ id: 'small_m45', mag: 4.5, timeMs: NOW - 2 * 60_000 }), escalated: false },
        { event: makeQuake({ id: 'backfill_m72', mag: 7.2, timeMs: NOW - 3 * 3_600_000 }), escalated: false },
      ],
      NOW
    );
    const keys = alerts.map((a) => a.alertKey);
    expect(keys).toEqual([
      'mainshock:fresh_m58',
      'escalation:c1:fresh_esc',
      'mainshock:fresh_esc',
    ]);
    expect(alerts[1].severity).toBe(3);
  });

  it('serves GET /api/alerts enriched with site distance and MMI', async () => {
    const row = {
      alert_key: 'mainshock:eq_live',
      event_id: 'eq_live',
      cluster_id: 'eq_live',
      alert_type: 'MAINSHOCK_MAJOR',
      severity: 3,
      title: 'แผ่นดินไหวขนาดใหญ่ mww 6.6',
      summary: 'ตรวจพบเหตุสด',
      mag: 6.6,
      mag_type: 'mww',
      lat: 19.75,
      lon: 99.72,
      depth: 10,
      place: 'Northern Thailand',
      origin_ms: Date.now() - 5 * 60_000,
      created_ms: Date.now() - 4 * 60_000,
      expires_ms: Date.now() + 6 * 3_600_000,
      dispatched_channels: '[]',
    };
    const DB = {
      prepare() {
        return {
          bind() {
            return { all: async () => ({ results: [row] }) };
          },
        };
      },
    };
    const res = await app.request('/api/alerts?activeOnly=1&lat=13.7563&lon=100.5018', {}, { DB });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { alerts: Array<{ alertKey: string; active: boolean; distKm: number; estimatedMmi: number }>; activeCount: number };
    expect(body.activeCount).toBe(1);
    expect(body.alerts[0].alertKey).toBe('mainshock:eq_live');
    expect(body.alerts[0].active).toBe(true);
    expect(body.alerts[0].distKm).toBeGreaterThan(600);
    expect(body.alerts[0].estimatedMmi).toBeGreaterThan(1);

    const bad = await app.request('/api/alerts?lat=999&lon=100', {}, { DB });
    expect(bad.status).toBe(400);
  });

  it('prioritizes fresh actionable shaking alerts over older higher-MMI events when selecting IoT event', () => {
    const freshAlertRank = rankIoTCandidate({
      mag: 5.7,
      timeMs: NOW - 4 * 60_000,
      estimatedMmi: 4.1,
      epicentralDistKm: 180,
      nowMs: NOW,
    });
    const oldStrongerRank = rankIoTCandidate({
      mag: 7.2,
      timeMs: NOW - 24 * 3_600_000,
      estimatedMmi: 4.8,
      epicentralDistKm: 400,
      nowMs: NOW,
    });
    const freshCritRank = rankIoTCandidate({
      mag: 6.6,
      timeMs: NOW - 2 * 60_000,
      estimatedMmi: 5.2,
      epicentralDistKm: 120,
      nowMs: NOW,
    });

    expect(freshAlertRank.tier).toBeGreaterThan(oldStrongerRank.tier);
    expect(freshCritRank.tier).toBeGreaterThan(freshAlertRank.tier);
  });

  it('GET /api/iot/status picks a fresh local quake even when 10+ larger distant quakes exist in 72h', async () => {
    const now = Date.now();
    const distantLarge = Array.from({ length: 12 }, (_, i) => ({
      id: `distant_${i}`,
      source: 'USGS',
      merged_sources: '["USGS"]',
      mag: 6.2 + i * 0.05,
      mag_type: 'mww',
      lat: -6.5,
      lon: 129.0,
      depth: 80,
      place: 'Banda Sea',
      time_ms: now - (i + 5) * 3_600_000,
      updated_ms: now - (i + 5) * 3_600_000,
      cluster_id: `distant_${i}`,
      role: 'mainshock',
      is_provisional: 1,
      detail_url: null,
    }));
    const freshLocal = {
      id: 'local_fresh',
      source: 'TMD',
      merged_sources: '["TMD"]',
      mag: 5.2,
      mag_type: 'ML',
      lat: 18.85,
      lon: 99.05,
      depth: 5,
      place: 'Chiang Mai, Thailand',
      time_ms: now - 3 * 60_000,
      updated_ms: now - 2 * 60_000,
      cluster_id: 'local_fresh',
      role: 'mainshock',
      is_provisional: 1,
      detail_url: null,
    };

    const DB = {
      prepare(sql: string) {
        const firstImpl = async () => {
          if (sql.includes('ingestion_runs')) {
            return { ran_at_ms: now - 15_000, status: 'ok' };
          }
          return null;
        };
        return {
          first: firstImpl,
          bind(..._args: unknown[]) {
            return {
              all: async () => {
                if (sql.includes('ORDER BY mag DESC')) {
                  return { results: distantLarge.slice(0, 10) };
                }
                if (sql.includes('ORDER BY time_ms DESC')) {
                  return { results: [freshLocal, ...distantLarge.slice(0, 5)] };
                }
                return { results: [] };
              },
              first: firstImpl,
              run: async () => ({ meta: { changes: 0 } }),
            };
          },
        };
      },
    };

    const res = await app.request('/api/iot/status?lat=18.7883&lon=98.9853', {}, { DB });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      eventId: string;
      shouldAlert: boolean;
      alertReason: string;
      buzzer: number;
    };
    expect(body.eventId).toBe('local_fresh');
    expect(body.shouldAlert).toBe(true);
    expect(body.alertReason).toMatch(/^SHAKE_/);
    expect(body.buzzer).toBeGreaterThanOrEqual(2);
  });

  it('runIngestionCycle updates preliminary event fields and emits alert when authoritative revision crosses M5.5', async () => {
    const now = Date.now();
    const origin = now - 4 * 60_000;
    const stored = {
      id: 'emsc_prelim_1',
      source: 'EMSC',
      merged_sources: '["EMSC"]',
      mag: 5.1,
      mag_type: 'mb',
      lat: 19.72,
      lon: 99.71,
      depth: 10,
      place: 'Northern Thailand',
      time_ms: origin,
      updated_ms: origin + 30_000,
      cluster_id: 'seq_emsc_prelim_1',
      role: 'mainshock',
      is_provisional: 1,
      detail_url: null as string | null,
    };
    const sequence = {
      cluster_id: 'seq_emsc_prelim_1',
      mainshock_id: 'emsc_prelim_1',
      main_mag: 5.1,
      lat: 19.72,
      lon: 99.71,
      depth: 10,
      tectonic_regime: 'crustal',
      watch_until_ms: origin + 14 * 86_400_000,
      updated_ms: origin,
      escalation_history: '[]',
    };
    const insertedAlerts: unknown[][] = [];
    const DB = {
      batch: async () => [],
      prepare(sql: string) {
        const exec = {
          all: async () => {
            if (sql.includes('FROM earthquakes WHERE time_ms >=')) return { results: [stored] };
            if (sql.includes('FROM sequences')) return { results: [sequence] };
            return { results: [] };
          },
          first: async () => (sql.includes('ingestion_runs') ? { ran_at_ms: now, status: 'ok' } : null),
          run: async () => ({ meta: { changes: 1 } }),
        };
        return {
          ...exec,
          bind(...args: unknown[]) {
            if (sql.includes('UPDATE earthquakes') && sql.includes('mag = ?')) {
              stored.source = String(args[0]);
              stored.merged_sources = String(args[1]);
              stored.mag = Number(args[2]);
              stored.mag_type = String(args[3]);
              stored.lat = Number(args[4]);
              stored.lon = Number(args[5]);
              stored.depth = Number(args[6]);
              stored.place = String(args[7]);
              stored.time_ms = Number(args[8]);
              stored.updated_ms = Number(args[9]);
              stored.detail_url = args[10] as string | null;
            } else if (sql.includes('UPDATE sequences')) {
              sequence.main_mag = Number(args[0]);
              sequence.depth = Number(args[3]);
            } else if (sql.includes('INSERT OR IGNORE INTO alert_events')) {
              insertedAlerts.push(args);
            }
            return exec;
          },
        };
      },
    };

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('usgs.gov')) {
        return new Response(
          JSON.stringify({
            features: [
              {
                id: 'rev1',
                properties: {
                  mag: 6.2,
                  magType: 'mww',
                  place: 'Mae Lao, Chiang Rai',
                  time: origin + 5_000,
                  updated: origin + 120_000,
                  url: 'https://earthquake.usgs.gov/earthquakes/eventpage/rev1',
                },
                geometry: { coordinates: [99.74, 19.75, 7.0] },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('seismicportal.eu')) {
        return new Response(JSON.stringify({ features: [] }), { status: 200 });
      }
      return new Response('<rss><channel></channel></rss>', { status: 200 });
    }) as typeof fetch;

    try {
      const result = await runIngestionCycle({ DB } as unknown as Env);
      expect(result.merged).toBe(1);
      expect(stored.source).toBe('USGS');
      expect(stored.mag).toBeCloseTo(6.2, 2);
      expect(stored.depth).toBeCloseTo(7.0, 2);
      expect(sequence.main_mag).toBeCloseTo(6.2, 2);
      expect(JSON.parse(stored.merged_sources)).toEqual(['EMSC', 'USGS']);
      expect(insertedAlerts.some((a) => a[0] === 'mainshock:emsc_prelim_1' && a[3] === 'MAINSHOCK_MAJOR')).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('summarizes per-source feed latency SLA while excluding initial backfill spikes', () => {
    const summary = summarizeFeedLatency([
      { source: 'USGS', origin_to_receipt_ms: 120_000 },
      { source: 'USGS', origin_to_receipt_ms: 180_000 },
      { source: 'USGS', origin_to_receipt_ms: 240_000 },
      { source: 'USGS', origin_to_receipt_ms: 18 * 3_600_000 }, // backfill -> excluded
      { source: 'EMSC', origin_to_receipt_ms: 420_000 }, // 7 min -> warn
      { source: 'TMD', origin_to_receipt_ms: 720_000 }, // 12 min -> critical
    ]);
    const bySource = Object.fromEntries(summary.map((s) => [s.source, s]));
    expect(bySource.USGS).toMatchObject({
      sampleCount: 3,
      excludedBackfillCount: 1,
      p50Sec: 180,
      p95Sec: 240,
      slaStatus: 'ok',
    });
    expect(bySource.EMSC.slaStatus).toBe('warn');
    expect(bySource.TMD.slaStatus).toBe('critical');
  });
});
