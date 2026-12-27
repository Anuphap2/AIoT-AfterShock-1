/// <reference types="node" />
import { createECDH, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
// @ts-expect-error web-push's own encryption library ships no types
import ece from 'http_ece';
import { generateVAPIDKeys } from 'web-push';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import type { LineQuake } from '../src/services/lineBot';
import { vs30Grid } from '../src/services/mlInference';
import { MAX_SENDS_PER_RUN, isPushEndpoint, parseSubscription, pushWebAlerts, saveSubscription } from '../src/services/webPush';

const keys = generateVAPIDKeys();
const ENV = { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: 'https://example.test' };
const NOW = Date.UTC(2026, 11, 26, 5, 0, 0);
const CHIANG_RAI = [19.91, 99.84] as const;
const BANGKOK = [13.76, 100.5] as const;
const QUAKE: LineQuake = { id: 'q1', mag: 6, lat: 19.8, lon: 99.7, depth: 10, place: 'Mae Lao', timeMs: NOW - 120_000 };

function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const prepare = (sql: string, args: any[] = []): any => ({
    bind: (...next: any[]) => prepare(sql, next),
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    run: async () => sqlite.prepare(sql).run(...args),
  });
  return { sqlite, db: { prepare, batch: (list: any[]) => Promise.all(list.map((s) => s.run())) } as unknown as D1Database };
}

let db: D1Database;
let sqlite: DatabaseSync;
beforeEach(() => ({ db, sqlite } = makeDb()));

function browser(name: string) {
  const ecdh = createECDH('prime256v1');
  const p256dh = ecdh.generateKeys('base64url');
  const auth = randomBytes(16).toString('base64url');
  const endpoint = `https://fcm.googleapis.com/fcm/send/${name}`;
  return {
    endpoint, p256dh, auth, json: { endpoint, keys: { p256dh, auth } },
    read: (body: Uint8Array) => JSON.parse(ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ecdh, authSecret: auth }).toString()),
  };
}

function pushService(status = 201) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Uint8Array }> = [];
  const state = { status };
  const fetchFn = vi.fn(async (url: any, init: any) => {
    calls.push({ url: String(url), headers: init.headers, body: init.body });
    return new Response(null, { status: state.status });
  }) as unknown as typeof fetch;
  return { calls, state, fetchFn };
}

const count = (table: string) => (sqlite.prepare(`SELECT COUNT(*) n FROM ${table}`).get() as { n: number }).n;
const alertAll = (service: ReturnType<typeof pushService>, quakes = [QUAKE], env: object = ENV) =>
  pushWebAlerts(db, quakes, [], env, vs30Grid, NOW, service.fetchFn);
const post = (path: string, body: unknown, env: object = ENV) =>
  app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { DB: db, ...env } as any);

describe('web push alerts', () => {
  it('notifies only browsers whose location may feel it, with a message they can decrypt', async () => {
    const near = browser('near');
    const far = browser('far');
    await saveSubscription(db, near, ...CHIANG_RAI, 'th', NOW);
    await saveSubscription(db, far, ...BANGKOK, 'th', NOW);
    const service = pushService();
    expect(await alertAll(service)).toMatchObject({ sent: 1, failed: 0, remaining: 0 });
    expect(service.calls.map((c) => c.url)).toEqual([near.endpoint]);
    expect(service.calls[0].headers).toMatchObject({ Urgency: 'high', 'Content-Encoding': 'aes128gcm' });
    expect(service.calls[0].headers.Authorization).toMatch(/^vapid t=.+, k=/);
    const message = near.read(service.calls[0].body);
    expect(message).toMatchObject({ tag: 'quake-q1', url: '/?event=q1', strong: true });
    expect(message.body).toContain('ขนาด 6.0');
  });

  it('never repeats an event, and ignores old ones', async () => {
    await saveSubscription(db, browser('near'), ...CHIANG_RAI, 'th', NOW);
    const service = pushService();
    await alertAll(service);
    await alertAll(service);
    await alertAll(service, [{ ...QUAKE, id: 'old', timeMs: NOW - 3_600_000 }]);
    expect(service.calls).toHaveLength(1);
  });

  it('forgets expired browsers, retries outages, and does not retry refusals', async () => {
    await saveSubscription(db, browser('a'), ...CHIANG_RAI, 'th', NOW);
    const service = pushService(503);
    expect(await alertAll(service)).toMatchObject({ failed: 1, remaining: 1 });
    expect(count('push_deliveries')).toBe(0);
    service.state.status = 403;
    expect(await alertAll(service)).toMatchObject({ failed: 1, remaining: 0 });
    service.state.status = 410;
    expect(await alertAll(service, [{ ...QUAKE, id: 'q2' }])).toMatchObject({ removed: 1 });
    expect(count('push_subscriptions')).toBe(0);
  });

  it('stays within the outgoing request limit and finishes on the next run', async () => {
    for (let i = 0; i < MAX_SENDS_PER_RUN + 5; i++) await saveSubscription(db, browser(`b${i}`), ...CHIANG_RAI, 'th', NOW);
    const service = pushService();
    expect(await alertAll(service)).toMatchObject({ sent: MAX_SENDS_PER_RUN, remaining: 5 });
    expect(await alertAll(service)).toMatchObject({ sent: 5, remaining: 0 });
  });

  it('does nothing without keys', async () => {
    await saveSubscription(db, browser('a'), ...CHIANG_RAI, 'th', NOW);
    const service = pushService();
    await alertAll(service, [QUAKE], {});
    expect(service.calls).toHaveLength(0);
  });
});

describe('push API', () => {
  it('accepts only real push services', () => {
    const { p256dh, auth } = browser('x');
    for (const host of ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'wns2-sg2p.notify.windows.com']) {
      expect(isPushEndpoint(`https://${host}/x`)).toBe(true);
    }
    for (const url of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evil.test/x',
      'https://fcm.googleapis.com:8080/x', 'https://u@fcm.googleapis.com/x', 'https://evilpush.apple.com/x', 5]) {
      expect(isPushEndpoint(url)).toBe(false);
    }
    expect(parseSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'short', auth } })).toBeNull();
    expect(parseSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh, auth } })).not.toBeNull();
  });

  it('subscribes with a rounded location, updates it, and unsubscribes', async () => {
    const b = browser('a');
    expect((await post('/api/push/subscribe', { subscription: b.json, lat: 13.756331, lon: 100.501765 })).status).toBe(200);
    expect(sqlite.prepare('SELECT lat, lon, lang FROM push_subscriptions').get()).toEqual({ lat: 13.76, lon: 100.5, lang: 'th' });
    await post('/api/push/subscribe', { subscription: b.json, lat: 18.79, lon: 98.98, lang: 'en' });
    expect(sqlite.prepare('SELECT lat, lang FROM push_subscriptions').all()).toEqual([{ lat: 18.79, lang: 'en' }]);

    const next = browser('b');
    expect((await post('/api/push/subscribe', { subscription: next.json, oldEndpoint: b.endpoint })).status).toBe(200);
    expect(sqlite.prepare('SELECT endpoint, lat FROM push_subscriptions').all()).toEqual([{ endpoint: next.endpoint, lat: 18.79 }]);

    expect((await post('/api/push/unsubscribe', { endpoint: next.endpoint })).status).toBe(200);
    expect(count('push_subscriptions')).toBe(0);
  });

  it('refuses bad input and says when push is not set up', async () => {
    const b = browser('a');
    expect((await post('/api/push/subscribe', { subscription: b.json })).status).toBe(400);
    expect((await post('/api/push/subscribe', { subscription: { ...b.json, endpoint: 'https://evil.test' }, lat: 1, lon: 1 })).status).toBe(400);
    expect((await post('/api/push/subscribe', { subscription: b.json, lat: 1, lon: 1 }, {})).status).toBe(503);
    expect(await (await app.request('/api/push/config', {}, { DB: db } as any)).json()).toEqual({ publicKey: null });
    expect(await (await app.request('/api/push/config', {}, { DB: db, ...ENV } as any)).json()).toEqual({ publicKey: keys.publicKey });
  });

  it('tests only the browser that asks, and not too often', async () => {
    const b = browser('a');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 201 }));
    try {
      expect((await post('/api/push/test', { subscription: b.json })).status).toBe(404);
      await saveSubscription(db, b, ...BANGKOK, 'th', NOW);
      const stranger = { endpoint: b.endpoint, keys: browser('z').json.keys };
      expect((await post('/api/push/test', { subscription: stranger })).status).toBe(404);
      expect((await post('/api/push/test', { subscription: b.json, delaySec: 60 })).status).toBe(400);
      expect((await post('/api/push/test', { subscription: b.json })).status).toBe(200);
      expect((await post('/api/push/test', { subscription: b.json })).status).toBe(429);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      fetchMock.mockRestore();
    }
  });
});
