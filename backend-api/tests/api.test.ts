import { describe, expect, it } from 'vitest';
import { app } from '../src/index';

describe('Hono REST API Validation & Simulation Endpoints', () => {
  it('POST /api/predict rejects invalid coordinates and Vp <= Vs', async () => {
    const badCoord = await app.request('/api/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mag: 6.0, lat: 120, lon: 100, depth: 10 }),
    });
    expect(badCoord.status).toBe(400);

    const badVel = await app.request('/api/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mag: 6.0,
        lat: 19.7,
        lon: 99.7,
        depth: 10,
        vpKmPerSec: 3.0,
        vsKmPerSec: 4.5,
      }),
    });
    expect(badVel.status).toBe(400);
  });

  it('POST /api/simulate updates Bayesian posterior and detects foreshock escalation', async () => {
    const quietRes = await app.request('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mag: 6.3,
        lat: 19.75,
        lon: 99.72,
        depth: 7,
        place: 'Mae Lao Simulation',
        injectedAftershocks: [],
        observationHours: 6,
        userLat: 13.7563,
        userLon: 100.5018,
      }),
    });
    expect(quietRes.status).toBe(200);
    const quietData = (await quietRes.json()) as {
      bayesian: { posteriorA: number };
      simulationMeta: { escalated: boolean };
    };

    const busyRes = await app.request('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mag: 6.3,
        lat: 19.75,
        lon: 99.72,
        depth: 7,
        place: 'Mae Lao Simulation',
        injectedAftershocks: [4.2, 4.5, 4.1, 4.8, 3.9, 4.3, 4.6, 5.0, 4.4, 4.7],
        observationHours: 6,
        userLat: 13.7563,
        userLon: 100.5018,
      }),
    });
    expect(busyRes.status).toBe(200);
    const busyData = (await busyRes.json()) as {
      bayesian: { posteriorA: number };
      simulationMeta: { escalated: boolean };
    };
    expect(busyData.bayesian.posteriorA).toBeGreaterThan(quietData.bayesian.posteriorA);
    expect(busyData.simulationMeta.escalated).toBe(false);

    // Inject larger M7.0 -> should escalate to provisional Mainshock
    const escRes = await app.request('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mag: 6.3,
        lat: 19.75,
        lon: 99.72,
        depth: 7,
        place: 'Mae Lao Simulation',
        injectedAftershocks: [4.2, 7.0],
        observationHours: 6,
        userLat: 13.7563,
        userLon: 100.5018,
      }),
    });
    expect(escRes.status).toBe(200);
    const escData = (await escRes.json()) as {
      event: { mag: number };
      simulationMeta: { escalated: boolean; escalationNote: string | null };
    };
    expect(escData.simulationMeta.escalated).toBe(true);
    expect(escData.event.mag).toBeCloseTo(7.0, 1);
    expect(escData.simulationMeta.escalationNote).toBeTruthy();
  });

  it('GET /api/metrics/backtest returns Python evaluation metrics', async () => {
    const res = await app.request('/api/metrics/backtest');
    expect(res.status).toBe(200);
    const data = (await res.json()) as { selectedModel: string; models: Record<string, unknown> };
    expect(data.selectedModel).toBeTruthy();
    expect(data.models.RJ89_Baseline).toBeDefined();
    expect(data.models.Bayesian_RJ89).toBeDefined();
  });
});
