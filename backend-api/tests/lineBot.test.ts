/// <reference types="node" />
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import type { AlertEventRecord } from '../src/services/alertEngine';
import { CONSENT_VERSION, pushLineAlerts, type LineQuake } from '../src/services/lineBot';
import { vs30Grid } from '../src/services/mlInference';
import { dispatchAlertNotifications } from '../src/services/notifier';

const SECRET = 'test-channel-secret';
const LINE = { LINE_CHANNEL_ACCESS_TOKEN: 'test-token', LINE_CHANNEL_SECRET: SECRET, LINE_OA_ID: '@test123' };
const NOW = Date.UTC(2026, 11, 26, 5, 0, 0);
const CHIANG_RAI = [19.91, 99.84] as const;
const BANGKOK = [13.76, 100.5] as const;
const QUAKE: LineQuake = { id: 'q1', mag: 6, lat: 19.8, lon: 99.7, depth: 10, place: 'Mae Lao', timeMs: NOW - 120_000 };

/** Real SQLite running the real schema, behind the parts of the D1 interface the bot uses. */
function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const prepare = (sql: string, args: any[] = []): any => ({
    bind: (...next: any[]) => prepare(sql, next),
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    run: async () => sqlite.prepare(sql).run(...args),
  });
  const db = { prepare, batch: (list: any[]) => Promise.all(list.map((s) => s.run())) } as unknown as D1Database;
  return { db, sqlite };
}

let db: D1Database;
let sqlite: DatabaseSync;
beforeEach(() => ({ db, sqlite } = makeDb()));

function addUser(id: string, [lat, lon]: readonly [number, number], active = 1, consent = true) {
  sqlite.prepare('INSERT INTO line_subscribers VALUES (?, ?, ?, ?, 0, 0)').run(id, lat, lon, active);
  if (consent) sqlite.prepare('INSERT INTO line_consents VALUES (?, ?, 1)').run(id, CONSENT_VERSION);
}

function fakeLine(status = 200) {
  const calls: Array<{ url: string; body: any; headers: Record<string, string> }> = [];
  const state = { status };
  const fetchFn = vi.fn(async (url: any, init: any) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), headers: init.headers });
    return new Response('{}', { status: state.status });
  }) as unknown as typeof fetch;
  return { calls, state, fetchFn };
}

const push = (quakes: LineQuake[], line: ReturnType<typeof fakeLine>, after: AlertEventRecord[] = []) =>
  pushLineAlerts(db, quakes, after, LINE, vs30Grid, NOW, line.fetchFn);

describe('LINE per-user alerts', () => {
  it('messages only people whose location may shake strongly', async () => {
    addUser('near', CHIANG_RAI);
    addUser('far', BANGKOK);
    addUser('paused', CHIANG_RAI, 0);
    addUser('no-consent', CHIANG_RAI, 1, false);
    const line = fakeLine();
    expect(await push([QUAKE], line)).toMatchObject({ sent: 1, failed: 0 });
    expect(line.calls).toHaveLength(1);
    expect(line.calls[0].url).toBe('https://api.line.me/v2/bot/message/multicast');
    expect(line.calls[0].body.to).toEqual(['near']);
    expect(line.calls[0].body.messages[0].altText).toContain('ขนาด 6.0');
    expect(line.calls[0].headers['X-Line-Retry-Key']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('tells each person their own level and distance', async () => {
    addUser('near', CHIANG_RAI);
    addUser('beside', [QUAKE.lat, QUAKE.lon]);
    const line = fakeLine();
    expect(await push([QUAKE], line)).toMatchObject({ sent: 2, failed: 0 });
    const alt = Object.fromEntries(line.calls.map((c) => [c.body.to[0], c.body.messages[0].altText]));
    expect(alt.beside).toContain('ไม่ถึง 10 กม.');
    expect(alt.near).toMatch(/ห่างราว \d+ กม\./);
    expect(line.calls[0].body.to).toEqual(['beside']);
  });

  it('stays quiet below level 5, then sends once if a revision raises it', async () => {
    addUser('u', CHIANG_RAI);
    const line = fakeLine();
    const small = { ...QUAKE, mag: 4 };
    await push([small], line);
    expect(line.calls).toHaveLength(0);
    await push([QUAKE], line);
    await push([{ ...QUAKE, mag: 6.8 }], line);
    expect(line.calls).toHaveLength(1);
  });

  it('retries after a failure and treats 409 as delivered', async () => {
    addUser('u', CHIANG_RAI);
    const line = fakeLine(500);
    expect(await push([QUAKE], line)).toMatchObject({ sent: 0, failed: 1 });
    line.state.status = 409;
    expect(await push([QUAKE], line)).toMatchObject({ sent: 1, failed: 0 });
    expect(line.calls[0].headers['X-Line-Retry-Key']).toBe(line.calls[1].headers['X-Line-Retry-Key']);
    await push([QUAKE], line);
    expect(line.calls).toHaveLength(2);
  });

  it('ignores old events and splits recipients into groups of 500', async () => {
    for (let i = 0; i < 501; i++) addUser(`u${String(i).padStart(3, '0')}`, CHIANG_RAI);
    const line = fakeLine();
    await push([{ ...QUAKE, timeMs: NOW - 31 * 60_000 }], line);
    expect(line.calls).toHaveLength(0);
    expect(await push([QUAKE], line)).toMatchObject({ sent: 501 });
    expect(line.calls.map((c) => c.body.to.length)).toEqual([500, 1]);
  });

  it('sends an aftershock warning once, only near the mainshock', async () => {
    addUser('near', CHIANG_RAI);
    addUser('far', BANGKOK);
    const alert = {
      alertKey: 'elevated:q1', eventId: 'q1', alertType: 'AFTERSHOCK_ELEVATED', summary: 'สรุป',
      mag: 6, lat: 19.8, lon: 99.7, depth: 10, place: 'Mae Lao', originMs: NOW - 3 * 3_600_000,
    } as AlertEventRecord;
    const line = fakeLine();
    await push([], line, [alert]);
    await push([], line, [alert]);
    expect(line.calls.map((c) => c.body.to)).toEqual([['near']]);
  });

  it('turns off the old broadcast once per-user LINE is set up', async () => {
    const line = fakeLine();
    const res = await dispatchAlertNotifications(db, [{ alertKey: 'a' } as AlertEventRecord], LINE, line.fetchFn);
    expect(res.configuredChannels).toEqual([]);
    expect(line.calls).toHaveLength(0);
  });
});

describe('LINE webhook', () => {
  const user = { type: 'user', userId: 'U1' };
  let line: ReturnType<typeof fakeLine>;
  beforeEach(() => {
    line = fakeLine();
    vi.stubGlobal('fetch', line.fetchFn);
    return () => vi.unstubAllGlobals();
  });

  const hook = (events: unknown[], signature?: string, env: object = LINE) => {
    const body = JSON.stringify({ destination: 'x', events });
    return app.request('/api/line/webhook', {
      method: 'POST', body,
      headers: { 'x-line-signature': signature ?? createHmac('sha256', SECRET).update(body).digest('base64') },
    }, { DB: db, ...env } as any);
  };
  const chat = async (text: string) => {
    expect((await hook([{ type: 'message', replyToken: 'r', source: user, message: { type: 'text', text } }])).status).toBe(200);
    return JSON.stringify(line.calls.at(-1)!.body.messages);
  };
  const row = () => sqlite.prepare('SELECT * FROM line_subscribers').get() as any;

  it('rejects forged requests and accepts the console Verify request', async () => {
    expect((await hook([], 'bm90LXZhbGlk')).status).toBe(401);
    expect((await hook([], '%%%')).status).toBe(401);
    expect((await hook([], undefined, {})).status).toBe(503);
    expect((await hook([])).status).toBe(200);
  });

  const count = (table: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as any).n;
  const tap = (data: string) => hook([{ type: 'postback', replyToken: 'r', source: user, postback: { data } }]);

  it('stores nothing until the person agrees, and forgets everything on refusal', async () => {
    const asked = await chat('ตั้งค่า 18.7883,98.9853');
    expect(asked).toContain('consent:yes:18.79,98.99');
    expect(asked).toContain('/privacy.html');
    expect([count('line_subscribers'), count('line_consents')]).toEqual([0, 0]);
    await tap('consent:yes:18.79,98.99');
    expect(row()).toMatchObject({ lat: 18.79, lon: 98.99 });
    expect(await chat('ข้อมูลของฉัน')).toContain('18.79, 98.99');
    await tap('consent:no');
    expect([count('line_subscribers'), count('line_consents')]).toEqual([0, 0]);
    expect(await chat('ข้อมูลของฉัน')).toContain('ไม่มีข้อมูล');
  });

  it('asks people registered before consent existed, using the location they already chose', async () => {
    addUser('U1', CHIANG_RAI, 1, false);
    expect(await chat('เช็กตอนนี้')).toContain('consent:yes:19.91,99.84');
  });

  const agree = () => sqlite.prepare("INSERT INTO line_consents VALUES ('U1', ?, 1)").run(CONSENT_VERSION);

  it('stores a rounded location and deletes everything on unfollow', async () => {
    const at = (latitude: number, longitude: number) =>
      hook([{ type: 'message', replyToken: 'r', source: user, message: { type: 'location', latitude, longitude } }]);
    agree();
    await at(19.91234, 99.84567);
    expect(row()).toMatchObject({ user_id: 'U1', lat: 19.91, lon: 99.85, active: 1 });
    await at(13.7563, 100.5018);
    expect(row()).toMatchObject({ lat: 13.76 });
    await at(48.85, 2.35);
    expect(row()).toMatchObject({ lat: 13.76 });
    await hook([{ type: 'unfollow', source: user }]);
    expect(row()).toBeUndefined();
    expect(count('line_consents')).toBe(0);
  });

  it('accepts the website setup text, pause, resume and delete', async () => {
    expect(await chat('เช็กตอนนี้')).toContain('ยังไม่ได้ตั้งจุด');
    agree();
    await chat('ตั้งค่า 18.7883,98.9853');
    expect(row()).toMatchObject({ lat: 18.79, lon: 98.99 });
    expect(await chat('การแจ้งเตือน')).toContain('เปิดการแจ้งเตือนอยู่');
    await chat('หยุดแจ้งเตือน');
    expect(row().active).toBe(0);
    await chat('เปิดแจ้งเตือน');
    expect(row().active).toBe(1);
    await chat('ลบข้อมูล');
    expect(row()).toBeUndefined();
  });

  it('reports felt events, and never reports an outage as calm', async () => {
    addUser('U1', CHIANG_RAI);
    expect(await chat('เช็กตอนนี้')).toContain('ข้อมูลยังไม่อัปเดต');
    sqlite.prepare("INSERT INTO ingestion_runs (ran_at_ms, status) VALUES (?, 'ok')").run(Date.now());
    expect(await chat('เช็กตอนนี้')).toContain('ไม่พบเหตุ');
    sqlite.prepare("INSERT INTO earthquakes (id, source, mag, lat, lon, depth, place, time_ms, updated_ms) VALUES ('a','USGS',6,19.8,99.7,10,'Mae Lao',?,0)").run(Date.now() - 1000);
    expect(await chat('เช็กตอนนี้')).toContain('มี 1 เหตุ');
  });

  it('labels the sample as not real and publishes the account only when ready', async () => {
    expect(await chat('ตัวอย่างแจ้งเตือน')).toContain('ไม่ใช่เหตุจริง');
    expect(await chat('เข้าใจแผ่นดินไหว')).toContain('อาฟเตอร์ช็อกคืออะไร');
    expect(await chat('หลังหยุดสั่น')).toContain('ที่โล่ง');
    expect(await (await app.request('/api/line/config', {}, LINE as any)).json()).toEqual({ accountId: '@test123' });
    expect(await (await app.request('/api/line/config', {}, {} as any)).json()).toEqual({ accountId: null });
  });
});
