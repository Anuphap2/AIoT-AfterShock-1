import { describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { buildIngestionAlerts, evaluateIoTAlert } from '../src/services/alertEngine';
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
});
