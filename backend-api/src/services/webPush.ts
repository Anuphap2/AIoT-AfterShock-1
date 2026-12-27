import { generateRequestDetails } from 'web-push';
import type { AlertEventRecord } from './alertEngine';
import { FRESH_QUAKE_MS, MIN_ALERT_MAG, mmiAt, type LineQuake } from './lineBot';
import { haversineKm, type Vs30GridData } from './seismic';

/** Same level at which the website opens its own alert. Web push has no quota, so this can sit below LINE's level 5. */
export const WEB_PUSH_MMI = 4;
/** The Workers free plan allows 50 outgoing requests per run, and the feeds need some. The next run sends the rest. */
export const MAX_SENDS_PER_RUN = 30;
const PARALLEL = 6;
const SEND_TIMEOUT_MS = 5000;
const TEST_INTERVAL_MS = 10_000;
/** A Worker may keep running for 30 seconds after it has answered. */
export const MAX_TEST_DELAY_SEC = 20;
/** An alert that arrives later than this is no longer news. */
const TTL_SEC = 30 * 60;

export interface WebPushEnv {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** A mailto: or https: address the push services can use to reach the sender. */
  VAPID_SUBJECT?: string;
}

type Lang = 'th' | 'en' | 'zh';

interface PushRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  lat: number;
  lon: number;
  lang: Lang;
}

export interface PushMessage {
  title: string;
  body: string;
  /** Notifications with the same tag replace each other. */
  tag: string;
  url: string;
  strong: boolean;
}

export function webPushConfigured(env: WebPushEnv): boolean {
  return Boolean(env.VAPID_PUBLIC_KEY?.trim() && env.VAPID_PRIVATE_KEY?.trim() && env.VAPID_SUBJECT?.trim());
}

// Only real push services: anything else would let a visitor make this Worker call any address.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)+notify\.windows\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
];

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1024) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

const base64Url = (value: unknown, bytes: number): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]+={0,2}$/.test(value) && Buffer.from(value, 'base64url').length === bytes;

/** Returns null when the browser's subscription is not one we can send to. */
export function parseSubscription(input: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  const sub = input as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!sub || !isPushEndpoint(sub.endpoint)) return null;
  const { p256dh, auth } = sub.keys ?? {};
  return base64Url(p256dh, 65) && base64Url(auth, 16) ? { endpoint: sub.endpoint, p256dh, auth } : null;
}

export async function saveSubscription(
  db: D1Database, sub: { endpoint: string; p256dh: string; auth: string }, lat: number, lon: number, lang: Lang, nowMs: number
): Promise<void> {
  const round = (v: number) => Math.round(v * 100) / 100; // about 1 km
  await db.prepare(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, lat, lon, lang, created_ms, updated_ms)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, lat = excluded.lat,
       lon = excluded.lon, lang = excluded.lang, updated_ms = excluded.updated_ms`
  ).bind(sub.endpoint, sub.p256dh, sub.auth, round(lat), round(lon), lang, nowMs).run();
}

export async function removeSubscription(db: D1Database, endpoint: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint),
    db.prepare('DELETE FROM push_deliveries WHERE endpoint = ?').bind(endpoint),
  ]);
}

/** Moves a saved location to the new address when a browser replaces its subscription. */
export async function replaceSubscription(
  db: D1Database, oldEndpoint: string, sub: { endpoint: string; p256dh: string; auth: string }, nowMs: number
): Promise<boolean> {
  const old = await db.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ?').bind(oldEndpoint).first<PushRow>();
  if (!old) return false;
  await saveSubscription(db, sub, old.lat, old.lon, old.lang, nowMs);
  if (oldEndpoint !== sub.endpoint) await removeSubscription(db, oldEndpoint);
  return true;
}

type SendResult = 'sent' | 'gone' | 'rejected' | 'retry';

async function send(row: PushRow, message: PushMessage, env: WebPushEnv, fetchFn: typeof fetch): Promise<{ result: SendResult; error?: string }> {
  try {
    const { endpoint, headers, body } = generateRequestDetails(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      JSON.stringify(message),
      {
        TTL: TTL_SEC,
        urgency: 'high',
        vapidDetails: {
          subject: env.VAPID_SUBJECT!.trim(),
          publicKey: env.VAPID_PUBLIC_KEY!.trim(),
          privateKey: env.VAPID_PRIVATE_KEY!.trim(),
        },
      }
    );
    const { 'Content-Length': _length, ...rest } = headers as Record<string, string | number>;
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, String(v)])),
      body: new Uint8Array(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (resp.ok) return { result: 'sent' };
    const error = `http_${resp.status} ${(await resp.text()).slice(0, 120)}`;
    if (resp.status === 404 || resp.status === 410) return { result: 'gone', error };
    return { result: resp.status === 429 || resp.status >= 500 ? 'retry' : 'rejected', error };
  } catch (err) {
    return { result: 'retry', error: err instanceof Error ? err.message : String(err) };
  }
}

// ---------- Messages ----------

const TEXT = {
  th: {
    strong: 'พื้นที่ของคุณอาจสั่นแรง', felt: 'พื้นที่ของคุณอาจรู้สึกสั่น',
    quake: (m: string, place: string, km: string) => `ขนาด ${m} ที่ ${place} ห่างราว ${km} กม.`,
    act: 'ถ้ายังสั่นอยู่ ให้หมอบและหาที่กำบัง',
    after: 'อาจมีแรงสั่นตามมา', afterBody: (m: string, place: string) => `หลังเหตุขนาด ${m} ที่ ${place} อยู่ห่างจากอาคารที่เสียหาย`,
    test: 'ทดสอบแจ้งเตือนแผ่นดินไหว', testBody: 'ใช้งานได้แล้ว นี่ไม่ใช่เหตุจริง',
  },
  en: {
    strong: 'Strong shaking possible near you', felt: 'You may feel shaking',
    quake: (m: string, place: string, km: string) => `M${m} at ${place}, about ${km} km away.`,
    act: 'If it is still shaking, drop and take cover.',
    after: 'More shaking may follow', afterBody: (m: string, place: string) => `After the M${m} at ${place}. Stay away from damaged buildings.`,
    test: 'Earthquake alert test', testBody: 'Alerts are working. This is not a real event.',
  },
  zh: {
    strong: '您所在位置可能有强烈震感', felt: '您可能会感到震动',
    quake: (m: string, place: string, km: string) => `${place} 发生 M${m} 地震，距您约 ${km} 公里。`,
    act: '若仍在摇晃，请趴下并寻找掩护。',
    after: '可能还有余震', afterBody: (m: string, place: string) => `${place} M${m} 地震之后，请远离受损建筑。`,
    test: '地震提醒测试', testBody: '提醒功能正常，这不是真实事件。',
  },
} as const;

const eventUrl = (id: string) => `/?event=${encodeURIComponent(id)}`;

function quakeMessage(q: LineQuake, row: PushRow, mmi: number): PushMessage {
  const t = TEXT[row.lang] ?? TEXT.th;
  const km = haversineKm(q.lat, q.lon, row.lat, row.lon);
  const near = String(km < 10 ? Math.max(1, Math.round(km)) : Math.round(km / 10) * 10);
  const strong = mmi >= 5;
  return {
    title: strong ? t.strong : t.felt,
    body: [t.quake(q.mag.toFixed(1), q.place, near), ...(strong ? [t.act] : [])].join('\n'),
    tag: `quake-${q.id}`, url: eventUrl(q.id), strong,
  };
}

function aftershockMessage(q: LineQuake, row: PushRow): PushMessage {
  const t = TEXT[row.lang] ?? TEXT.th;
  return { title: t.after, body: t.afterBody(q.mag.toFixed(1), q.place), tag: `after-${q.id}`, url: eventUrl(q.id), strong: false };
}

/** Sends one test to a browser that already subscribed. */
export async function sendTestPush(
  db: D1Database, endpoint: string, auth: string, env: WebPushEnv, nowMs: number,
  delaySec = 0, fetchFn: typeof fetch = fetch
): Promise<{ status: 'unknown' } | { status: 'too_soon' } | { status: 'ok'; run: Promise<{ result: SendResult; error?: string }> }> {
  const row = await db.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ? AND auth = ?').bind(endpoint, auth).first<PushRow>();
  if (!row) return { status: 'unknown' };
  const claimed = await db.prepare(
    'UPDATE push_subscriptions SET last_test_ms = ?1 WHERE endpoint = ?2 AND last_test_ms <= ?1 - ?3 RETURNING endpoint'
  ).bind(nowMs, endpoint, TEST_INTERVAL_MS).first();
  if (!claimed) return { status: 'too_soon' };
  const t = TEXT[row.lang] ?? TEXT.th;
  const run = (async () => {
    if (delaySec > 0) await new Promise((done) => setTimeout(done, delaySec * 1000));
    const res = await send(row, { title: t.test, body: t.testBody, tag: 'test', url: '/', strong: false }, env, fetchFn);
    if (res.result === 'gone') await removeSubscription(db, endpoint);
    return res;
  })();
  return { status: 'ok', run };
}

// ---------- Automatic alerts ----------

export interface WebPushSummary { sent: number; removed: number; failed: number; remaining: number; errors: string[] }

/** Notifies each browser about a quake it may feel, strongest shaking first. */
export async function pushWebAlerts(
  db: D1Database, quakes: LineQuake[], aftershocks: AlertEventRecord[], env: WebPushEnv, grid: Vs30GridData,
  nowMs: number, fetchFn: typeof fetch = fetch
): Promise<WebPushSummary> {
  const out: WebPushSummary = { sent: 0, removed: 0, failed: 0, remaining: 0, errors: [] };
  if (!webPushConfigured(env)) return out;
  const fresh = quakes.filter((q) => q.mag >= MIN_ALERT_MAG && nowMs - q.timeMs <= FRESH_QUAKE_MS && nowMs - q.timeMs >= -60_000);
  if (!fresh.length && !aftershocks.length) return out;
  const rows = (await db.prepare('SELECT * FROM push_subscriptions').all<PushRow>()).results;
  if (!rows.length) return out;

  const jobs: Array<{ key: string; row: PushRow; mmi: number; message: PushMessage }> = [];
  const collect = (key: string, q: LineQuake, build: (row: PushRow, mmi: number) => PushMessage) => {
    for (const row of rows) {
      const mmi = mmiAt(q, row.lat, row.lon, grid, nowMs);
      if (mmi >= WEB_PUSH_MMI) jobs.push({ key, row, mmi, message: build(row, mmi) });
    }
  };
  for (const q of fresh) collect(`quake:${q.id}`, q, (row, mmi) => quakeMessage(q, row, mmi));
  for (const a of aftershocks) {
    const main = { id: a.eventId, mag: a.mag, lat: a.lat, lon: a.lon, depth: a.depth, place: a.place, timeMs: a.originMs };
    collect(a.alertKey, main, (row) => aftershockMessage(main, row));
  }
  if (!jobs.length) return out;

  const done = new Set((await db.prepare(
    'SELECT alert_key, endpoint FROM push_deliveries WHERE alert_key IN (SELECT value FROM json_each(?))'
  ).bind(JSON.stringify([...new Set(jobs.map((j) => j.key))])).all<{ alert_key: string; endpoint: string }>())
    .results.map((r) => `${r.alert_key}\n${r.endpoint}`));
  const waiting = jobs.filter((j) => !done.has(`${j.key}\n${j.row.endpoint}`)).sort((a, b) => b.mmi - a.mmi);
  const batch = waiting.slice(0, MAX_SENDS_PER_RUN);
  out.remaining = waiting.length - batch.length;

  const gone = new Set<string>();
  const work = async (job: (typeof batch)[number]) => {
    if (gone.has(job.row.endpoint)) return;
    // Claim before sending so overlapping runs (cron and manual sync) cannot both notify someone.
    const claimed = await db.prepare(
      'INSERT OR IGNORE INTO push_deliveries (alert_key, endpoint, sent_ms) VALUES (?, ?, ?) RETURNING endpoint'
    ).bind(job.key, job.row.endpoint, nowMs).first();
    if (!claimed) return;
    const { result, error } = await send(job.row, job.message, env, fetchFn);
    if (result === 'sent') {
      out.sent++;
    } else if (result === 'gone') {
      gone.add(job.row.endpoint);
      out.removed++;
      await removeSubscription(db, job.row.endpoint);
    } else {
      out.failed++;
      if (error && out.errors.length < 5) out.errors.push(error);
      // A rejected message would be rejected again; only a temporary failure gets another try.
      if (result === 'retry') {
        out.remaining++;
        await db.prepare('DELETE FROM push_deliveries WHERE alert_key = ? AND endpoint = ?').bind(job.key, job.row.endpoint).run();
      }
    }
  };
  for (let i = 0; i < batch.length; i += PARALLEL) await Promise.all(batch.slice(i, i + PARALLEL).map(work));
  return out;
}
