import { describe, expect, it } from 'vitest';
import { ApiError, friendlyError } from '../lib/errors';
import { shakeLevel } from '../lib/humanize';
import { placeName } from '../lib/places';
import { parseLocation } from '../lib/preferences';
import { simulatedDevice } from '../lib/simulatedDevice';
import type { PredictionResult } from '../types';
import { parseCoordinate } from '../lib/validation';

const event = { id: 'sim', mag: 5, magType: 'Mw', place: 'x' };
const run = (site: object, watchLevel: string, mag = 5) =>
  simulatedDevice({
    event: { ...event, mag },
    siteImpact: { estimatedMmi: 1, epicentralDistKm: 800, alertLevel: 0, alertLabel: 'NORMAL', remainingSSec: 60, blindZone: false, ...site },
    mlComparison: { watch: { level: watchLevel, probability: 0.6, ensemble: null }, bayesianProb24hM4: 0.4 },
  } as unknown as PredictionResult);

describe('Simulated device', () => {
  it('shows red with sound only when the shaking or aftershock alert is for this location', () => {
    expect(run({}, 'ELEVATED')).toMatchObject({ led: 'YELLOW', buzzer: 0, alertReason: 'WATCH_SILENT' });
    expect(run({ epicentralDistKm: 200, estimatedMmi: 3.9 }, 'ELEVATED')).toMatchObject({ led: 'YELLOW', buzzer: 0, alertReason: 'WATCH_SILENT' });
    expect(run({ epicentralDistKm: 60, estimatedMmi: 4.2, remainingSSec: 0 }, 'ELEVATED')).toMatchObject({ led: 'RED', buzzer: 2, alertReason: 'AFTERSHOCK_ELEVATED' });
    expect(run({ estimatedMmi: 6.2, alertLevel: 3, epicentralDistKm: 40 }, 'MONITOR', 6.3)).toMatchObject({ led: 'RED', buzzer: 3 });
    expect(run({}, 'MONITOR')).toMatchObject({ led: 'GREEN', shouldAlert: false, alertReason: 'NORMAL' });
  });

  it('sounds for a clearly felt M5+ even after the waves have passed, and keeps 24 h and 48 h chances apart', () => {
    const late = run({ estimatedMmi: 5.5, alertLevel: 2, epicentralDistKm: 20, remainingSSec: 0 }, 'MONITOR');
    expect(late).toMatchObject({ led: 'ORANGE', buzzer: 3, alertReason: 'SHAKE_POST_ARRIVAL' });
    const small = run({ estimatedMmi: 4.5, alertLevel: 2, epicentralDistKm: 8, remainingSSec: 0 }, 'MONITOR', 4.9);
    expect(small).toMatchObject({ buzzer: 0, alertReason: 'SHAKE_POST_ARRIVAL' });
    // Large but not clearly felt here.
    expect(run({ estimatedMmi: 3.6, alertLevel: 1, epicentralDistKm: 280 }, 'MONITOR', 6.6)).toMatchObject({ buzzer: 0, alertReason: 'NORMAL' });
    expect(late).toMatchObject({ asProb48hM4: 0.6, asProb24hM4: 0.4 });
  });
});

describe('Shared helpers', () => {
  it('uses one shaking scale', () => {
    expect([2.4, 2.5, 3.9, 4, 4.9, 5].map(shakeLevel)).toEqual([0, 1, 1, 2, 2, 3]);
  });

  it('rejects blank and out-of-range coordinates', () => {
    expect([parseCoordinate('', 90), parseCoordinate(' ', 90), parseCoordinate('91', 90), parseCoordinate('abc', 180)]).toEqual([null, null, null, null]);
    expect(parseCoordinate('0', 90)).toBe(0);
    expect(parseCoordinate('-120.5', 180)).toBe(-120.5);
  });

  it('ignores a damaged saved location', () => {
    expect(parseLocation(null)).toBeNull();
    expect(parseLocation('{bad')).toBeNull();
    expect(parseLocation('{"lat":null,"lon":100,"name":"x"}')).toBeNull();
    expect(parseLocation('{"lat":18.8,"lon":99,"name":"บ้าน"}')).toEqual({ lat: 18.8, lon: 99, name: 'บ้าน' });
  });

  it('translates app-made place names but keeps the user’s own', () => {
    expect(placeName('กรุงเทพฯ', 'en')).toBe('Bangkok');
    expect(placeName('พิกัด 13.75, 100.50', 'zh')).toBe('坐标 13.75, 100.50');
    expect(placeName('บ้านแม่', 'en')).toBe('บ้านแม่');
    expect(placeName('กรุงเทพฯ', 'th')).toBe('กรุงเทพฯ');
  });

  it('never shows raw server or browser errors', () => {
    const fallback: [string, string, string] = ['ก', 'a', 'z'];
    expect(friendlyError(new TypeError('Failed to fetch'), fallback)[0]).toContain('อินเทอร์เน็ต');
    expect(friendlyError(new ApiError('Earthquake event not found', 404), fallback)[1]).not.toContain('Earthquake event not found');
    expect(friendlyError(new ApiError('bad', 400), fallback)).toBe(fallback);
  });
});
