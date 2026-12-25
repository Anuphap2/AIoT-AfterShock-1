import { runHybridPrediction } from '../src/services/mlInference';
import primary from '../src/model/primary_model.json';
import samples from '../../ml-pipeline/output/primary_samples.json';
import scorecard from '../src/model/primary_report.json';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import { catalogEnd, historyStart, HOUR, inTrainingCatalog, localHistory, observationWindow } from '../src/services/forecastContext';
import type { PredictionResult } from '../src/types';

afterEach(() => vi.useRealTimers());

describe('Forecast clocks and local history', () => {
  it('changes only at completed checkpoints (9 rounds from 1m) and retires at +48h', () => {
    expect([0, 0.5/60, 1/60, 2.5/60, 3/60, 4/60, 5/60, .25, 0.999, 1, 5.999, 6, 11.999, 12, 23.999, 24, 47.99, 48, 80].map(observationWindow))
      .toEqual([null, null, 1/60, 1/60, 3/60, 3/60, 5/60, .25, .5, 1, 1, 6, 6, 12, 12, 24, 24, null, null]);
  });

  it('uses two calendar years and keeps D1 updates separate from the seed catalog', () => {
    expect(historyStart(Date.UTC(2024, 1, 29, 12))).toBe(Date.UTC(2022, 1, 28, 12));
    const origin = catalogEnd + HOUR;
    const row = { time_ms: catalogEnd, lat: 19, lon: 100, mag: 4.5, depth: 10, source: 'USGS' };
    const base = localHistory(19, 100, origin);
    const withLive = localHistory(19, 100, origin, [
      row, { ...row, time_ms: origin }, { ...row, time_ms: catalogEnd - 1 },
      { ...row, mag: 4.4 }, { ...row, lat: 20 },
    ]);
    expect(withLive.count).toBe(base.count + 1);
    expect(withLive.maxMag).toBe(Math.max(4.5, base.maxMag));
  });

  it('counts only events the training catalogue would have listed', () => {
    const row = { time_ms: 0, lat: 0, lon: 0, depth: 10 };
    expect(inTrainingCatalog({ ...row, mag: 3.7, source: 'EMSC', merged_sources: '["EMSC"]' })).toBe(false);
    expect(inTrainingCatalog({ ...row, mag: 3.7, source: 'TMD', merged_sources: '["TMD","USGS"]' })).toBe(true);
    expect(inTrainingCatalog({ ...row, mag: 3.7, source: 'USGS' })).toBe(true);
    expect(inTrainingCatalog({ ...row, mag: 4.6, source: 'EMSC', merged_sources: '["EMSC"]' })).toBe(true);
  });

  it.each([[0.5/60, null, 0], [1/60, 1/60, 0], [3/60, 3/60, 0], [5/60, 5/60, 0], [.25, .25, 0], [0.5, .5, 0], [1, 1, 1], [5, 1, 1], [6, 6, 2], [12, 12, 3], [24, 24, 4], [48, null, 4]])(
    'uses only observations available at %s h', async (observationHours, checkpoint, count) => {
      const result = await app.request('/api/simulate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mag: 6.3, lat: 19, lon: 100, observationHours,
          injectedHours: [1, 2, 5, 12, 24], injectedAftershocks: [3.5, 4.2, 2.8, 4.8, 5.0] }),
      });
      const data = await result.json() as PredictionResult;
      expect(data.bayesian.observedAftershocksCount).toBe(count);
      expect(data.mlComparison.checkpointHours).toBe(checkpoint);
      expect(data.mlComparison.watch === null).toBe(checkpoint === null);
      expect(data.mlComparison.rfProb24hM4 === null).toBe(checkpoint === null || checkpoint < 1);
      expect(data.mlComparison.targetWindowHours).toBe(48);
      expect(data.mlComparison.mlProb48hM4).toBe(data.mlComparison.watch?.probability ?? null);
      expect(data.mlComparison.mlProb24hM4).toBe(data.mlComparison.rfProb24hM4);
      expect(data.mlComparison.modelName).toBe('LogReg-55 + Spatial ETAS + b-positive');
      expect(data.mlComparison.forecastEndMs).toBe(data.event.timeMs + 48 * HOUR);
    }
  );

  it('resets the observation clock on escalation and excludes the new mainshock', async () => {
    const result = await app.request('/api/simulate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mag: 6, lat: 18, lon: 99, observationHours: 12,
        injectedHours: [1, 6, 8, 13], injectedAftershocks: [4, 6.5, 4.2, 7.5] }),
    });
    const data = await result.json() as PredictionResult;
    expect(data.event.mag).toBe(6.5);
    expect(data.bayesian.observedAftershocksCount).toBe(1);
    expect(data.mlComparison.checkpointHours).toBe(6);
  });
});

describe('Selected earthquake on the virtual ESP32', () => {
  it.each([false, true])('shares observations and forecast with detail, stale=%s', async stale => {
    const time = catalogEnd + HOUR;
    vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(time + 8 * HOUR);
    const row = { id: 'demo', lat: 19.75, lon: 99.72, time_ms: time, mag: 6.3, mag_type: 'ML',
      role: 'mainshock', source: 'USGS', depth: 7, place: 'Test', cluster_id: 'demo' };
    const DB = { prepare(sql: string) {
      return { bind(...args: unknown[]) {
        return {
          first: async () => row,
          all: async () => {
            if (sql.includes('mag >= 4.0')) return { results: [] };
            expect(sql).toContain('mag >= 3.5');
            expect(args).toEqual([time, time + (stale ? 8 : 6) * HOUR]);
            return { results: [4.2, 4.5, 4.8, 5.0].map((mag,i) => ({ ...row, mag, time_ms: time+(i+1)*HOUR })) };
          },
        };
      }, first: async () => ({ ran_at_ms: Date.now(), status: stale ? 'fallback_cached' : 'ok' }) };
    } };
    const detail = await app.request('/api/aftershock/demo?userLat=19.75&userLon=99.72', {}, { DB });
    const prediction = await detail.json() as PredictionResult;
    expect(prediction.bayesian.observedAftershocksCount).toBe(4);
    expect(prediction.mlComparison.checkpointHours).toBe(stale ? null : 6);
    for (let n = 0; n < 2; n++) {
      const response = await app.request('/api/iot/status?eventId=demo&lat=19.75&lon=99.72', {}, { DB });
      const body = await response.text();
      expect(new TextEncoder().encode(body).length).toBeLessThan(720); // firmware reads into a growable String; this is a budget, not a buffer
      const isElevated = !stale && prediction.mlComparison.watch?.level === 'ELEVATED';
      expect(JSON.parse(body)).toMatchObject({
        eventId: 'demo',
        buzzer: isElevated ? 2 : 0,
        shouldAlert: isElevated,
        alertId: isElevated ? 'elevated:demo' : null,
        stale,
        led: stale ? null : 'RED',
        watchLevel: prediction.mlComparison.watch?.level ?? null,
        ensembleProb24hM4: null,
        asProb48hM4: stale ? null : Number(prediction.mlComparison.watch!.probability.toFixed(4)),
        probWindowH: stale ? 24 : 48,
        asProb24hM4: stale ? null : Number(prediction.mlComparison.bayesianProb24hM4.toFixed(4)),
      });
    }
  });
});

describe('LogReg-55 + Spatial ETAS + b-positive (10-year, 9 rounds)', () => {
  it('matches the Python refit across all 9 rounds and assigns levels consistently', () => {
    expect(primary.minutes).toEqual([1, 3, 5, 15, 30, 60, 360, 720, 1440]);
    for (const sample of samples) {
      sample.predictions.forEach(([count, max, expected], i) => {
        const minute = primary.minutes[i];
        const parents = sample.parents.filter(([m]) => m <= minute)
          .map(([minutes, mag, distanceKm]) => ({ minutes, mag, distanceKm }));
        expect(parents.length).toBe(count);
        expect(Math.max(0, ...parents.map(p => p.mag))).toBe(max);
        const { mlComparison: ml } = runHybridPrediction({
          ...sample, parents, mode: 'live', place: sample.id, nowMs: sample.timeMs + minute * 60000,
          observationHours: minute / 60, observedAftershocksCount: count,
          observedMaxAftershockMag: max, userLat: sample.lat, userLon: sample.lon,
        });
        const level = (p: number) => primary.high[i] < 1 && p >= primary.high[i] ? 'ELEVATED' :
          p >= primary.low[i] ? 'WATCH' : 'MONITOR';
        const tag = sample.id + ' +' + minute;
        expect(ml.watch?.probability, tag).toBeCloseTo(expected, 6);
        expect(ml.watch?.ensemble, tag).toBeNull();
        expect(ml.watch?.level, tag).toBe(level(expected));
        expect(ml.history).not.toHaveProperty('prior');
        expect(ml.history).not.toHaveProperty('prior250');
      });
    }
  });

  it('accounts for every sequence in both tiers and meets the <=5% miss target through 5-min delay', () => {
    const report = scorecard.walk.rf;
    const sum = (matrix: Record<string, number>) => Object.values(matrix).reduce((a, b) => a + b, 0);
    expect(scorecard.low).toEqual(primary.low);
    expect(scorecard.high).toEqual(primary.high);
    expect(report.rounds).toHaveLength(9);
    for (const [i, row] of report.rounds.entries()) {
      expect(sum(row.watch)).toBe(scorecard.n);
      expect(sum(row.elevated)).toBe(scorecard.n);
      expect(row.elevated.fp).toBeLessThanOrEqual(row.watch.fp);
      expect(scorecard.high[i]).toBeGreaterThan(scorecard.low[i]);
      expect(row.ece).toBeLessThan(0.05);
    }
    const elev = report.elevated;
    expect(elev.confusion.fp).toBeLessThan(report.delays['0'].confusion.fp * 0.2);
    const avgElevPrec = report.rounds.reduce((acc, r) => acc + r.elevated.tp / (r.elevated.tp + r.elevated.fp), 0) / report.rounds.length;
    expect(avgElevPrec).toBeGreaterThanOrEqual(0.7);
    for (const r of Object.values(report.delays)) {
      expect(sum(r.confusion)).toBe(scorecard.n);
      expect(r.covered + r.missed).toBe(r.events);
      expect(r.watched - r.watchedNoHit).toBe(r.confusion.tp);
      expect(r.missed).toBeGreaterThanOrEqual(r.beforeFirst);
    }
    // Walk-forward RF must meet <=5% sequence and child miss at 0, 1, and 5 min delay.
    for (const d of ['0', '1', '5'] as const) {
      const r = report.delays[d];
      const seqMiss = r.confusion.fn / (r.confusion.tp + r.confusion.fn);
      const childMiss = r.missed / r.events;
      expect(seqMiss, `delay ${d}m seqMiss`).toBeLessThanOrEqual(0.05);
      expect(childMiss, `delay ${d}m childMiss`).toBeLessThanOrEqual(0.05);
    }
  });
});
