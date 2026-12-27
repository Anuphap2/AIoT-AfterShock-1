import { describe, expect, it } from 'vitest';
import { app, runIngestionCycle } from '../src/index';
import {
  classifyReceipt,
  estimateDownstreamLatencyP95Sec,
  estimateSourceLatencySec,
  recordReceipts,
  summarizeFeedLatency,
} from '../src/services/receipts';
import {
  buildIngestionAlerts,
  evaluateAlertTier,
  evaluateIoTAlert,
  rankIoTCandidate,
  recordAlertEvents,
  upsertElevatedLatch,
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

  it('triggers PRE_ARRIVAL buzzer only when S-wave remains beyond latency + margin and encodes severity in alertId', () => {
    const fresh = makeQuake({ id: 'fresh_m62', mag: 6.2, timeMs: NOW - 4 * 60_000 });
    const crit = evaluateIoTAlert({
      event: fresh,
      estimatedMmi: 5.4,
      watchLevel: null,
      stale: false,
      nowMs: NOW,
      remainingSSec: 60,
      blindZone: false,
      downstreamLatencySec: 20,
      safetyMarginSec: 5,
    });
    expect(crit).toMatchObject({
      alertId: 'shake:fresh_m62:s3',
      shouldAlert: true,
      buzzer: 3,
      alertReason: 'SHAKE_CRITICAL',
      deliveryPhase: 'PRE_ARRIVAL',
      preArrivalWarning: true,
      fresh: true,
    });

    const alert = evaluateIoTAlert({
      event: fresh,
      estimatedMmi: 4.2,
      watchLevel: 'WATCH',
      stale: false,
      nowMs: NOW,
      remainingSSec: 45,
      blindZone: false,
      downstreamLatencySec: 20,
      safetyMarginSec: 5,
    });
    expect(alert).toMatchObject({
      alertId: 'shake:fresh_m62:s2',
      shouldAlert: true,
      buzzer: 2,
      alertReason: 'SHAKE_ALERT',
      deliveryPhase: 'PRE_ARRIVAL',
      preArrivalWarning: true,
    });
    expect(crit.alertId).not.toBe(alert.alertId);

    // Too late to warn: a clearly felt M5+ still sounds once, but never as a pre-arrival warning
    const late = evaluateIoTAlert({
      event: fresh,
      estimatedMmi: 5.4,
      watchLevel: null,
      stale: false,
      nowMs: NOW,
      remainingSSec: 15,
      blindZone: false,
      downstreamLatencySec: 20,
      safetyMarginSec: 5,
    });
    expect(late).toMatchObject({
      alertId: crit.alertId, // same id, so a device that already warned stays quiet
      shouldAlert: true,
      buzzer: 3,
      alertReason: 'SHAKE_POST_ARRIVAL',
      deliveryPhase: 'POST_ARRIVAL',
      preArrivalWarning: false,
      fresh: true,
    });

    // Blind zone: the same
    const blind = evaluateIoTAlert({
      event: fresh,
      estimatedMmi: 5.8,
      watchLevel: null,
      stale: false,
      nowMs: NOW,
      remainingSSec: 40,
      blindZone: true,
      downstreamLatencySec: 10,
      safetyMarginSec: 5,
    });
    expect(blind).toMatchObject({
      shouldAlert: true,
      buzzer: 3,
      alertReason: 'SHAKE_POST_ARRIVAL',
      deliveryPhase: 'POST_ARRIVAL',
      preArrivalWarning: false,
    });
  });

  it('sounds a mainshock only where it is clearly felt, and after the shaking only from M5', () => {
    const at = (mag: number, estimatedMmi: number, remainingSSec = 0) => evaluateIoTAlert({
      event: makeQuake({ id: 'q', mag, timeMs: NOW - 4 * 60_000 }),
      estimatedMmi, watchLevel: 'MONITOR', stale: false, nowMs: NOW, remainingSSec, blindZone: false,
    });
    expect(at(5.0, 4.0)).toMatchObject({ shouldAlert: true, buzzer: 2, alertId: 'shake:q:s2', preArrivalWarning: false });
    expect(at(5.0, 3.9)).toMatchObject({ shouldAlert: false, buzzer: 0, alertReason: 'NORMAL' });
    expect(at(4.9, 4.4)).toMatchObject({ shouldAlert: false, buzzer: 0, alertId: 'impact:q:s2' });
    // Size and distance alone used to sound here: M5.5+ within 300 km, M6.5+ within 500 km.
    expect(at(5.6, 2.9, 60)).toMatchObject({ shouldAlert: false, buzzer: 0 });
    expect(at(6.6, 3.8, 90)).toMatchObject({ shouldAlert: false, buzzer: 0 });
    expect(at(7.7, 4.2, 90)).toMatchObject({ shouldAlert: true, buzzer: 2, preArrivalWarning: true });
  });

  it('still sounds the aftershock alert right after a strong local mainshock has passed', () => {
    const base = {
      event: makeQuake({ id: 'near_m60', mag: 6.0, timeMs: NOW - 4 * 60_000 }),
      estimatedMmi: 6.1, stale: false, nowMs: NOW,
      remainingSSec: 0, blindZone: false,
    };
    expect(evaluateIoTAlert({ ...base, watchLevel: 'ELEVATED' })).toMatchObject({
      shouldAlert: true, alertId: 'elevated:near_m60', deliveryPhase: 'SEQUENCE_FORECAST', mainshockPhase: 'PASSED',
    });
    expect(evaluateIoTAlert({ ...base, watchLevel: 'WATCH' })).toMatchObject({
      shouldAlert: true, alertReason: 'SHAKE_POST_ARRIVAL',
    });
    // A usable countdown still wins over the sequence forecast.
    expect(evaluateIoTAlert({ ...base, watchLevel: 'ELEVATED', remainingSSec: 60 }).deliveryPhase).toBe('PRE_ARRIVAL');
  });

  it('keeps WATCH silent and honors 48h persisted ELEVATED latch even after dipping back to WATCH', () => {
    const active = makeQuake({ id: 'seq_1', mag: 5.6, timeMs: NOW - 2 * 3_600_000 });

    const watchOnly = evaluateIoTAlert({
      event: active,
      estimatedMmi: 2.5,
      watchLevel: 'WATCH',
      stale: false,
      nowMs: NOW,
    });
    expect(watchOnly).toMatchObject({ shouldAlert: false, buzzer: 0, alertId: null, alertReason: 'WATCH_SILENT' });

    const elevNear = evaluateIoTAlert({
      event: active,
      estimatedMmi: 4.1,
      watchLevel: 'ELEVATED',
      stale: false,
      nowMs: NOW,
    });
    expect(elevNear).toMatchObject({
      shouldAlert: true,
      buzzer: 2,
      alertId: 'elevated:seq_1',
      alertReason: 'AFTERSHOCK_ELEVATED',
      deliveryPhase: 'SEQUENCE_FORECAST',
    });

    const dippedButLatched = evaluateIoTAlert({
      event: active,
      estimatedMmi: 4.1,
      watchLevel: 'WATCH',
      elevatedLatched: true,
      stale: false,
      nowMs: NOW,
    });
    expect(dippedButLatched).toMatchObject({
      shouldAlert: true,
      buzzer: 2,
      alertId: 'elevated:seq_1',
      alertReason: 'AFTERSHOCK_ELEVATED',
      latched: true,
    });

    // Within 300 km used to be enough; now the mainshock must have been clearly felt.
    const elevFar = evaluateIoTAlert({
      event: active,
      estimatedMmi: 3.9,
      watchLevel: 'ELEVATED',
      stale: false,
      nowMs: NOW,
    });
    expect(elevFar.shouldAlert).toBe(false);
    expect(elevFar.buzzer).toBe(0);
  });

  it('persists 48h ELEVATED latch in D1 and never clears it when a later round dips to WATCH', async () => {
    let row: Record<string, unknown> | null = null;
    const DB = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              first: async () => (sql.includes('SELECT * FROM elevated_latches') ? row : null),
              run: async () => {
                if (sql.includes('INSERT OR IGNORE INTO elevated_latches')) {
                  if (!row) {
                    row = {
                      sequence_id: args[0],
                      first_elevated_at_ms: args[1],
                      elevated_until_ms: args[2],
                      max_probability: args[3],
                      last_probability: args[4],
                      model_version: args[5],
                      alert_status: 'ACTIVE',
                      last_checked_ms: args[6],
                    };
                  }
                } else if (sql.includes('UPDATE elevated_latches') && row) {
                  row.max_probability = args[0];
                  row.last_probability = args[1];
                  row.model_version = args[2];
                  row.alert_status = args[3];
                  row.last_checked_ms = args[4];
                }
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    const origin = NOW - 60_000;
    const first = await upsertElevatedLatch(DB, {
      sequenceId: 'seq_latch',
      originMs: origin,
      level: 'ELEVATED',
      probability: 0.72,
      modelVersion: 'LogReg-55',
      nowMs: NOW,
    });
    expect(first.latched).toBe(true);
    expect(first.maxProbability).toBeCloseTo(0.72, 4);

    // Later round dips back to WATCH — latch MUST remain ACTIVE and preserve maxProbability
    const dipped = await upsertElevatedLatch(DB, {
      sequenceId: 'seq_latch',
      originMs: origin,
      level: 'WATCH',
      probability: 0.31,
      modelVersion: 'LogReg-55',
      nowMs: NOW + 15 * 60_000,
    });
    expect(dipped.latched).toBe(true);
    expect(dipped.maxProbability).toBeCloseTo(0.72, 4);
    expect((row as { alert_status?: string } | null)?.alert_status).toBe('ACTIVE');

    // Past 48h — expires cleanly
    const expired = await upsertElevatedLatch(DB, {
      sequenceId: 'seq_latch',
      originMs: origin,
      level: 'WATCH',
      probability: 0.12,
      modelVersion: 'LogReg-55',
      nowMs: origin + 49 * 3_600_000,
    });
    expect(expired.latched).toBe(false);
    expect((row as { alert_status?: string } | null)?.alert_status).toBe('EXPIRED');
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
      timeMs: NOW - 4 * 60_000,
      estimatedMmi: 4.1,
      nowMs: NOW,
    });
    const oldStrongerRank = rankIoTCandidate({
      timeMs: NOW - 24 * 3_600_000,
      estimatedMmi: 4.8,
      nowMs: NOW,
    });
    const freshCritRank = rankIoTCandidate({
      timeMs: NOW - 2 * 60_000,
      estimatedMmi: 5.2,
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
      deliveryPhase: string;
      preArrivalWarning: boolean;
      buzzer: number;
    };
    expect(body.eventId).toBe('local_fresh');
    // Origin is 3 min ago and epicentral distance is ~10 km -> S-wave already arrived (POST_ARRIVAL)
    expect(body.alertReason).toBe('SHAKE_POST_ARRIVAL');
    expect(body.deliveryPhase).toBe('POST_ARRIVAL');
    expect(body.preArrivalWarning).toBe(false);
    // M5.2 about 10 km away is clearly felt, so the device sounds even though the shaking came first.
    expect(body.shouldAlert).toBe(true);
    expect(body.buzzer).toBeGreaterThan(0);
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
            } else if (sql.includes('INSERT INTO alert_events')) {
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

  it('classifies deploy backfill, historical updates, invalid clock, and suppresses P95 under minP95Samples', () => {
    const t0 = 1_797_702_106_469; // initial tracking poll timestamp
    // Regression test for exact production deploy-backfill leak (origin < 2h before deploy poll!)
    expect(
      classifyReceipt(
        { source: 'EMSC', origin_to_receipt_ms: 6_101_469, origin_ms: t0 - 6_101_469, first_received_ms: t0 },
        t0
      )
    ).toBe('deploy_backfill');
    expect(
      classifyReceipt(
        { source: 'TMD', origin_to_receipt_ms: 4_248_100, origin_ms: t0 - 4_248_100, first_received_ms: t0 + 1_200 },
        t0
      )
    ).toBe('deploy_backfill');
    expect(
      classifyReceipt(
        { source: 'EMSC', origin_to_receipt_ms: 489_382, origin_ms: t0 + 60_000, first_received_ms: t0 + 549_382 },
        t0
      )
    ).toBe('live_ingestion');
    expect(
      classifyReceipt(
        { source: 'EMSC', origin_to_receipt_ms: 3 * 3_600_000, origin_ms: t0 - 1_000_000, first_received_ms: t0 + 9_800_000 },
        t0
      )
    ).toBe('historical_update');
    expect(
      classifyReceipt({ source: 'EMSC', origin_to_receipt_ms: -120_000, first_received_ms: t0 + 60_000 }, t0)
    ).toBe('invalid_clock');

    const summary = summarizeFeedLatency(
      [
        // 5 live USGS samples (meets minP95Samples=5)
        { source: 'USGS', origin_to_receipt_ms: 120_000, origin_ms: t0 + 10_000, published_ms: t0 + 100_000, first_received_ms: t0 + 130_000 },
        { source: 'USGS', origin_to_receipt_ms: 150_000, origin_ms: t0 + 20_000, published_ms: t0 + 140_000, first_received_ms: t0 + 170_000 },
        { source: 'USGS', origin_to_receipt_ms: 180_000, origin_ms: t0 + 30_000, published_ms: t0 + 170_000, first_received_ms: t0 + 210_000 },
        { source: 'USGS', origin_to_receipt_ms: 210_000, origin_ms: t0 + 40_000, published_ms: t0 + 200_000, first_received_ms: t0 + 250_000 },
        { source: 'USGS', origin_to_receipt_ms: 240_000, origin_ms: t0 + 50_000, published_ms: t0 + 240_000, first_received_ms: t0 + 290_000 },
        // Initial deploy backfill (<2h old) -> MUST be deploy_backfill, NOT live
        { source: 'USGS', origin_to_receipt_ms: 4_500_000, origin_ms: t0 - 4_500_000, first_received_ms: t0 },
        // Post-deploy >2h late import -> historical_update
        { source: 'USGS', origin_to_receipt_ms: 18 * 3_600_000, first_received_ms: t0 + 120_000 },
        // Missing published_ms & only 1 live sample -> p50 kept, p95 MUST be null
        { source: 'TMD', origin_to_receipt_ms: 441_400, origin_ms: t0 + 10_000, published_ms: null, first_received_ms: t0 + 451_400 },
        // Initial TMD backfill leaked previously
        { source: 'TMD', origin_to_receipt_ms: 4_248_100, origin_ms: t0 - 4_248_100, first_received_ms: t0 },
        // 0 live EMSC, only invalid clock
        { source: 'EMSC', origin_to_receipt_ms: -90_000, first_received_ms: t0 + 60_000 },
      ],
      { trackingStartBySource: { USGS: t0, TMD: t0, EMSC: t0 }, minP95Samples: 5 }
    );
    const bySource = Object.fromEntries(summary.map((s) => [s.source, s]));
    expect(bySource.USGS).toMatchObject({
      sampleCount: 5,
      liveCount: 5,
      deployBackfillCount: 1,
      historicalUpdateCount: 1,
      invalidClockCount: 0,
      excludedBackfillCount: 2,
      insufficientSample: false,
      p50Sec: 180,
      p95Sec: 240,
      publishP50Sec: 140,
      publishToReceiptP50Sec: 40,
      slaStatus: 'ok',
    });
    expect(bySource.TMD).toMatchObject({
      sampleCount: 1,
      deployBackfillCount: 1,
      insufficientSample: true,
      p50Sec: 441.4,
      p95Sec: null,
      publishP50Sec: null,
      publishToReceiptP50Sec: null,
      slaStatus: 'insufficient_sample',
    });
    expect(bySource.EMSC).toMatchObject({
      sampleCount: 0,
      invalidClockCount: 1,
      p50Sec: null,
      p95Sec: null,
      slaStatus: 'no_data',
    });
    expect(estimateSourceLatencySec(summary, 'p50Sec', 3)).toBe(180);
    expect(estimateSourceLatencySec(summary, 'p95Sec', 5)).toBe(240);
    expect(estimateDownstreamLatencyP95Sec([4000, 12000], 5)).toBeNull();
    expect(estimateDownstreamLatencyP95Sec([4000, 6000, 8000, 15000, 18000], 5)).toBe(18);
  });

  it('GET /api/latency returns population definitions, trackingStartBySource, and per-receipt classification', async () => {
    const t0 = 1_797_702_106_469;
    const DB = {
      prepare(sql: string) {
        const exec = {
          all: async () => {
            if (sql.includes('MIN(first_received_ms)')) {
              return { results: [{ source: 'EMSC', tracking_start_ms: t0 }] };
            }
            if (sql.includes('FROM feed_polls')) {
              return { results: [{ source: 'EMSC', started_ms: t0, completed_ms: t0 + 300, status: 'ok', event_count: 2, fetch_ms: 300 }] };
            }
            if (sql.includes('FROM feed_receipts')) {
              return {
                results: [
                  { source: 'EMSC', source_id: 'live_1', origin_ms: t0 + 10_000, first_received_ms: t0 + 400_000, published_ms: null, source_updated_ms: null, origin_to_receipt_ms: 390_000 },
                  { source: 'EMSC', source_id: 'bf_1', origin_ms: t0 - 3_600_000, first_received_ms: t0, published_ms: null, source_updated_ms: null, origin_to_receipt_ms: 3_600_000 },
                ],
              };
            }
            if (sql.includes('FROM alert_acks')) {
              return {
                results: [
                  { ack_status: 'received', device_received_ms: t0 + 1000, server_received_ms: t0 + 1500, delivery_lag_ms: 2000, buzzer_fired: 0 },
                ],
              };
            }
            return { results: [] };
          },
        };
        return { ...exec, bind: () => exec };
      },
    };
    const res = await app.request('/api/latency', {}, { DB });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      minP95Samples: number;
      populationDefinition: Record<string, string>;
      trackingStartBySource: Record<string, number>;
      summary: Array<{ source: string; sampleCount: number; deployBackfillCount: number; p95Sec: number | null; slaStatus: string }>;
      deviceAcks: { count: number; p95DeliveryLagMs: number | null };
      receipts: Array<{ source_id: string; classification: string }>;
    };
    expect(body.minP95Samples).toBe(5);
    expect(body.populationDefinition.deploy_backfill).toBeTruthy();
    expect(body.trackingStartBySource.EMSC).toBe(t0);
    const emsc = body.summary.find((s) => s.source === 'EMSC')!;
    expect(emsc.sampleCount).toBe(1);
    expect(emsc.deployBackfillCount).toBe(1);
    expect(emsc.p95Sec).toBeNull();
    expect(emsc.slaStatus).toBe('insufficient_sample');
    expect(body.deviceAcks.count).toBe(1);
    expect(body.deviceAcks.p95DeliveryLagMs).toBeNull();
    expect(body.receipts.find((r) => r.source_id === 'bf_1')?.classification).toBe('deploy_backfill');
    expect(body.receipts.find((r) => r.source_id === 'live_1')?.classification).toBe('live_ingestion');
  });

  it('recordAlertEvents checks lat/lon coordinates in revision upsert WHERE clause', async () => {
    let capturedSql = '';
    const DB = {
      prepare(sql: string) {
        capturedSql = sql;
        return {
          bind() {
            return { run: async () => ({ meta: { changes: 1 } }) };
          },
        };
      },
    } as unknown as D1Database;
    await recordAlertEvents(DB, [
      {
        alertKey: 'mainshock:eq_loc',
        eventId: 'eq_loc',
        clusterId: 'eq_loc',
        alertType: 'MAINSHOCK_MAJOR',
        severity: 2,
        title: 'Test',
        summary: 'Test',
        mag: 5.8,
        magType: 'mww',
        lat: 19.75,
        lon: 99.72,
        depth: 10,
        place: 'Chiang Rai',
        originMs: NOW - 60_000,
        createdMs: NOW,
        expiresMs: NOW + 3_600_000,
        dispatchedChannels: [],
      },
    ]);
    expect(capturedSql).toContain('ABS(excluded.lat - alert_events.lat) >= 0.01');
    expect(capturedSql).toContain('ABS(excluded.lon - alert_events.lon) >= 0.01');
  });

  it('GET /api/health returns structured model registry with LogReg-55 as primary watch model', async () => {
    const DB = {
      prepare() {
        return {
          first: async () => ({ total: 42 }),
        };
      },
    };
    const res = await app.request('/api/health', {}, { DB });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      model: string;
      models: { aftershockWatch: string; legacyMlComparison: string; travelTimeModel: string };
    };
    expect(body.model).toBe('LogReg-55 + Spatial ETAS + b-positive');
    expect(body.models.aftershockWatch).toBe('LogReg-55 + Spatial ETAS + b-positive');
    expect(body.models.legacyMlComparison).toContain('RandomForest');
    expect(body.models.travelTimeModel).toContain('0-700km');
  });

  it('POST /api/iot/ack validates payload, computes delivery lag, deduplicates retries, and requires a device token', async () => {
    const seen = new Set<string>();
    let saved: unknown[] | null = null;
    const DB = {
      prepare() {
        return {
          bind(...args: unknown[]) {
            return {
              run: async () => {
                const key = `${String(args[1])}|${String(args[0])}|${String(args[3])}`;
                if (seen.has(key)) {
                  return { meta: { changes: 0 } };
                }
                seen.add(key);
                saved = args;
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    };
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer test-secret-token' };
    const env = { DB, IOT_DEVICE_TOKEN: 'test-secret-token' };
    const bad = await app.request('/api/iot/ack', { method: 'POST', headers, body: JSON.stringify({}) }, env);
    expect(bad.status).toBe(400);

    const payload = JSON.stringify({
      alertId: 'shake:eq1:s3',
      deviceId: 'esp32-bkk-01',
      eventId: 'eq1',
      ackStatus: 'buzzer_fired',
      serverSentMs: NOW - 4500,
      deviceReceivedMs: NOW,
      buzzerFired: true,
    });
    const ok = await app.request(
      '/api/iot/ack',
      { method: 'POST', headers, body: payload },
      env
    );
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { deduplicated: boolean }).deduplicated).toBe(false);
    expect(saved?.[0]).toBe('shake:eq1:s3');
    expect(saved?.[1]).toBe('esp32-bkk-01');
    expect(saved?.[3]).toBe('buzzer_fired');
    expect(saved?.[6]).toBe(4500);
    expect(saved?.[7]).toBe(1);

    // Retry of the exact same (deviceId, alertId, ackStatus) must be idempotently deduplicated
    const retry = await app.request(
      '/api/iot/ack',
      { method: 'POST', headers, body: payload },
      env
    );
    expect(retry.status).toBe(200);
    expect(((await retry.json()) as { deduplicated: boolean }).deduplicated).toBe(true);
    expect(seen.size).toBe(1);

    // Without any configured secret nobody may write ACKs
    const disabled = await app.request('/api/iot/ack', { method: 'POST', headers, body: payload }, { DB });
    expect(disabled.status).toBe(503);

    // The board's existing motion token is accepted too
    const motion = await app.request('/api/iot/ack', { method: 'POST', headers, body: payload }, { DB, MOTION_DEVICE_TOKEN: 'test-secret-token' });
    expect(motion.status).toBe(200);

    const unauth = await app.request(
      '/api/iot/ack',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload },
      { DB, IOT_DEVICE_TOKEN: 'test-secret-token' }
    );
    expect(unauth.status).toBe(401);

    const authOk = await app.request(
      '/api/iot/ack',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-secret-token' },
        body: payload,
      },
      { DB, IOT_DEVICE_TOKEN: 'test-secret-token' }
    );
    expect(authOk.status).toBe(200);
  });

  it('evaluates V8 3-tier policy (Safety Net, Small-Event Gate, Two-Stage Upgrade, Quiet Advisory)', () => {
    // 1. Safety Net: M >= 5.8 and depth < 40 km -> ELEVATED (48h) regardless of low ML prob
    const safety = evaluateAlertTier({
      mag: 5.9,
      depthKm: 15,
      prob48h: 0.28,
      lowThreshold: 0.038,
      highThreshold: 0.58,
      hoursSinceMainshock: 0.05,
      subEventsCount: 0,
    });
    expect(safety).toMatchObject({
      tier: 'ELEVATED',
      triggerCode: 'SAFETY_NET_SHALLOW_MAJOR',
      latchHours: 48,
      quietAdvisory: false,
    });

    // Deep M5.9 (>= 40 km) must NOT trip Safety Net
    const deepMajor = evaluateAlertTier({
      mag: 5.9,
      depthKm: 120,
      prob48h: 0.28,
      lowThreshold: 0.038,
      highThreshold: 0.58,
      hoursSinceMainshock: 0.5,
      subEventsCount: 0,
    });
    expect(deepMajor.tier).toBe('WATCH');

    // 2. Small-event gate (M < 5.3) holds single shock in WATCH until 1 sub-event confirms
    const smallGated = evaluateAlertTier({
      mag: 5.0,
      depthKm: 10,
      prob48h: 0.65,
      lowThreshold: 0.038,
      highThreshold: 0.58,
      hoursSinceMainshock: 0.1,
      subEventsCount: 0,
    });
    expect(smallGated).toMatchObject({
      tier: 'WATCH',
      triggerCode: 'WATCH_SMALL_AWAITING_SUBEVENT',
      latchHours: 6,
    });

    const smallConfirmed = evaluateAlertTier({
      mag: 5.0,
      depthKm: 10,
      prob48h: 0.65,
      lowThreshold: 0.038,
      highThreshold: 0.58,
      hoursSinceMainshock: 0.5,
      subEventsCount: 1,
    });
    expect(smallConfirmed).toMatchObject({
      tier: 'ELEVATED',
      triggerCode: 'ML_HIGH_CONFIDENCE',
      latchHours: 48,
    });

    // 3. Two-Stage upgrade: WATCH zone + >= 2 sub-events -> ELEVATED with 24h dynamic latch
    const upgraded = evaluateAlertTier({
      mag: 5.4,
      depthKm: 18,
      prob48h: 0.35,
      lowThreshold: 0.035,
      highThreshold: 0.54,
      hoursSinceMainshock: 1.5,
      subEventsCount: 2,
    });
    expect(upgraded).toMatchObject({
      tier: 'ELEVATED',
      triggerCode: 'TWO_STAGE_SUBEVENT_UPGRADE',
      latchHours: 24,
    });

    // 4. Quiet advisory in WATCH when >= 3h elapsed with 0 sub-events
    const quietWatch = evaluateAlertTier({
      mag: 5.4,
      depthKm: 25,
      prob48h: 0.2,
      lowThreshold: 0.026,
      highThreshold: 0.5,
      hoursSinceMainshock: 4.0,
      subEventsCount: 0,
    });
    expect(quietWatch).toMatchObject({
      tier: 'WATCH',
      triggerCode: 'WATCH_QUIET_ADVISORY',
      latchHours: 6,
      quietAdvisory: true,
    });

    // 5. Below T_low -> NORMAL
    const normal = evaluateAlertTier({
      mag: 4.9,
      depthKm: 80,
      prob48h: 0.01,
      lowThreshold: 0.035,
      highThreshold: 0.58,
      hoursSinceMainshock: 1.0,
      subEventsCount: 0,
    });
    expect(normal).toMatchObject({
      tier: 'NORMAL',
      triggerCode: 'LOW_RISK',
      latchHours: 0,
    });
  });

  it('supports dynamic 24h Two-Stage latch and extends to 48h when later upgraded', async () => {
    let row: Record<string, unknown> | null = null;
    const DB = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              first: async () => (sql.includes('SELECT * FROM elevated_latches') ? row : null),
              run: async () => {
                if (sql.includes('INSERT OR IGNORE INTO elevated_latches')) {
                  row = {
                    sequence_id: args[0],
                    first_elevated_at_ms: args[1],
                    elevated_until_ms: args[2],
                    max_probability: args[3],
                    last_probability: args[4],
                    model_version: args[5],
                    alert_status: 'ACTIVE',
                    last_checked_ms: args[6],
                    alert_tier: args[7],
                    latch_hours: args[8],
                    reason: args[9],
                  };
                } else if (sql.includes('UPDATE elevated_latches') && row) {
                  row.max_probability = args[0];
                  row.last_probability = args[1];
                  row.model_version = args[2];
                  row.alert_status = args[3];
                  row.last_checked_ms = args[4];
                  row.elevated_until_ms = args[5];
                  row.alert_tier = args[6];
                  row.latch_hours = args[7];
                  row.reason = args[8];
                }
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    const origin = NOW - 2 * 3_600_000;
    const first24 = await upsertElevatedLatch(DB, {
      sequenceId: 'seq_dyn',
      originMs: origin,
      level: 'ELEVATED',
      probability: 0.42,
      modelVersion: 'LogReg-55',
      nowMs: NOW,
      latchHours: 24,
      alertTier: 'ELEVATED',
      reason: 'พบกลุ่มเหตุย่อยตามมา 2 ครั้ง',
    });
    expect(first24.latched).toBe(true);
    expect(first24.latchHours).toBe(24);
    expect(first24.activeUntilMs).toBe(NOW + 24 * 3_600_000);

    // Later checkpoint hits ML High (48h) -> extends latch to origin + 48h
    const extended48 = await upsertElevatedLatch(DB, {
      sequenceId: 'seq_dyn',
      originMs: origin,
      level: 'ELEVATED',
      probability: 0.78,
      modelVersion: 'LogReg-55',
      nowMs: NOW + 3_600_000,
      latchHours: 48,
      alertTier: 'ELEVATED',
      reason: 'ความเสี่ยงอาฟเตอร์ช็อกสูง (78%)',
    });
    expect(extended48.latched).toBe(true);
    expect(extended48.latchHours).toBe(48);
    expect(extended48.activeUntilMs).toBe(origin + 48 * 3_600_000);
  });

  it('recordReceipts skips redundant feed_receipts upserts in-isolate while keeping feed_polls fresh', async () => {
    const batchSqls: string[][] = [];
    const DB = {
      prepare(sql: string) {
        return {
          bind: () => ({ sql }),
        };
      },
      async batch(stmts: Array<{ sql: string }>) {
        batchSqls.push(stmts.map((s) => s.sql));
        return [];
      },
    } as unknown as D1Database;

    const baseEvent = {
      id: 'usgs_r1',
      source: 'USGS' as const,
      mag: 4.5,
      magType: 'mb',
      lat: 18.0,
      lon: 99.0,
      depth: 10,
      place: 'Test',
      timeMs: NOW - 60_000,
      updatedMs: NOW,
    };

    // 1st call writes 3 feed_polls + 1 feed_receipts batch
    await recordReceipts(
      DB,
      {
        completed: { usgs: NOW + 1000, emsc: NOW + 1000, tmd: NOW + 1000 },
        events: [baseEvent],
        counts: { usgs: 1, emsc: 0, tmd: 0 },
        errors: {},
      },
      NOW
    );
    expect(batchSqls[0].filter((s) => s.includes('INSERT INTO feed_receipts'))).toHaveLength(1);
    expect(batchSqls[0].filter((s) => s.includes('INSERT INTO feed_polls'))).toHaveLength(3);

    // 2nd call with same event at later timestamp skips feed_receipts, keeps feed_polls
    await recordReceipts(
      DB,
      {
        completed: { usgs: NOW + 61_000, emsc: NOW + 61_000, tmd: NOW + 61_000 },
        events: [baseEvent],
        counts: { usgs: 1, emsc: 0, tmd: 0 },
        errors: {},
      },
      NOW + 60_000
    );
    expect(batchSqls[1].filter((s) => s.includes('INSERT INTO feed_receipts'))).toHaveLength(0);
    expect(batchSqls[1].filter((s) => s.includes('INSERT INTO feed_polls'))).toHaveLength(3);

    // 3rd call with an earlier completed_ms MUST still write feed_receipts
    await recordReceipts(
      DB,
      {
        completed: { usgs: NOW + 500, emsc: NOW + 500, tmd: NOW + 500 },
        events: [baseEvent],
        counts: { usgs: 1, emsc: 0, tmd: 0 },
        errors: {},
      },
      NOW
    );
    expect(batchSqls[2].filter((s) => s.includes('INSERT INTO feed_receipts'))).toHaveLength(1);
  });

  it('runIngestionCycle skips heavy earthquakes/sequences reads when feeds are unchanged', async () => {
    const originalFetch = globalThis.fetch;
    const queries: string[] = [];
    const now = Date.now();
    let mag = 4.2;

    const DB = {
      prepare(sql: string) {
        const exec = {
          sql,
          first: async () => (sql.includes('ingestion_runs') ? { ran_at_ms: now, status: 'ok' } : null),
          all: async () => {
            queries.push(sql);
            return { results: [] };
          },
          run: async () => {
            queries.push(sql);
            return { meta: { changes: 0 } };
          },
        };
        return { ...exec, bind: () => exec };
      },
      async batch(stmts: Array<{ sql: string }>) {
        queries.push(...stmts.map((s) => s.sql));
        return [];
      },
    } as unknown as D1Database;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('usgs.gov')) {
        return new Response(
          JSON.stringify({
            features: [
              {
                id: 'us_idle_1',
                properties: {
                  mag,
                  magType: 'mb',
                  place: 'Test Region',
                  time: now - 300_000,
                  updated: now - 200_000,
                },
                geometry: { coordinates: [99.5, 19.0, 10] },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('seismicportal')) {
        return new Response(JSON.stringify({ features: [] }), { status: 200 });
      }
      return new Response('<rss></rss>', { status: 200 });
    }) as typeof fetch;

    try {
      // 1st run performs full scan
      const r1 = await runIngestionCycle({ DB } as unknown as Env);
      expect(r1.skippedUnchanged).toBe(false);
      expect(queries.some((q) => q.includes('SELECT * FROM earthquakes'))).toBe(true);
      expect(queries.some((q) => q.includes('SELECT * FROM sequences'))).toBe(true);

      // 2nd run with identical feed skips heavy reads while writing heartbeat
      queries.length = 0;
      const r2 = await runIngestionCycle({ DB } as unknown as Env);
      expect(r2.skippedUnchanged).toBe(true);
      expect(queries.some((q) => q.includes('SELECT * FROM earthquakes'))).toBe(false);
      expect(queries.some((q) => q.includes('SELECT * FROM sequences'))).toBe(false);
      expect(queries.some((q) => q.includes('INSERT INTO feed_receipts'))).toBe(false);
      expect(queries.some((q) => q.includes('INSERT INTO ingestion_runs'))).toBe(true);

      // Force sync bypasses the fast path
      queries.length = 0;
      const rForce = await runIngestionCycle({ DB } as unknown as Env, { force: true });
      expect(rForce.skippedUnchanged).toBe(false);
      expect(queries.some((q) => q.includes('SELECT * FROM earthquakes'))).toBe(true);

      // Any magnitude revision immediately triggers a full scan without force
      mag = 4.6;
      queries.length = 0;
      const rChanged = await runIngestionCycle({ DB } as unknown as Env);
      expect(rChanged.skippedUnchanged).toBe(false);
      expect(queries.some((q) => q.includes('SELECT * FROM earthquakes'))).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
