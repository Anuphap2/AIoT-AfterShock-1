import { describe, it, expect, vi } from 'vitest';
import { app } from '../src/index';
import { MotionStream, parseMotion, type MotionEnv } from '../src/services/motion';

const sample = {
  deviceId: 'esp32-node-01', measuredMs: Date.now(),
  x: 12, y: -19, z: 985, rmsMg: 78, peakMg: 113,
  thresholdMg: 60, alert: true, buzzerNoise: false,
};
const path = '/api/iot/motion';

describe('Local device alerts', () => {
  it('requires a configured token and never exposes the upload credential', async () => {
    const submit = (token: string, env: object) => app.request(path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...sample, secret: 'private' }),
    }, env);
    const forward = vi.fn(async (_url: string, _opts: RequestInit) => new Response(null, { status: 204 }));
    const env = { IOT_DEVICE_TOKEN: 'test', MOTION: { getByName: () => ({ fetch: forward }) } };
    expect((await submit('test', {})).status).toBe(503);
    expect((await submit('bad', env)).status).toBe(401);
    expect((await submit('test', { ...env, MOTION_DEVICE_TOKEN: 'separate' })).status).toBe(401);
    expect(forward).not.toHaveBeenCalled();
    expect((await submit('test', env)).status).toBe(204);
    expect(JSON.parse(String(forward.mock.calls[0][1].body))).toEqual(sample);
    expect((await app.request(path)).status).toBe(426);
  });

  it('rejects expired, future, wrong-station and invalid data', () => {
    for (const bad of [
      { measuredMs: sample.measuredMs - 5001 }, { measuredMs: sample.measuredMs + 3000 },
      { deviceId: 'other' }, { rmsMg: -1 }, { peakMg: 1 }, { x: null },
      { y: NaN }, { alert: 'true' }, { buzzerNoise: undefined },
    ]) {
      expect(parseMotion({ ...sample, ...bad }, sample.deviceId, sample.measuredMs)).toBeNull();
    }
  });

  it('streams each new measurement, rejects duplicate timestamps and notifies only on a rising edge', async () => {
    const send = vi.fn();
    const state = { getWebSockets: () => [{send}], waitUntil: vi.fn() };
    const stream = new MotionStream(state as unknown as DurableObjectState, { MOTION_NOTIFY: '1' } as MotionEnv);
    const upload = (ms: number, alert: boolean) => stream.fetch(new Request('https://motion.local/', {
      method: 'POST', body: JSON.stringify({ ...sample, measuredMs: sample.measuredMs + ms, alert }),
    }));
    expect((await upload(0, true)).status).toBe(204);
    expect((await upload(0, false)).status).toBe(409);
    await upload(1000, true);
    await upload(2000, false);
    await upload(3000, true);
    expect(state.waitUntil).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(4);
    expect(JSON.parse(send.mock.calls[0][0])).toEqual(sample);
  });
});
