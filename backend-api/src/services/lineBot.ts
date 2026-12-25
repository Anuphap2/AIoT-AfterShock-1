import type { AlertEventRecord } from './alertEngine';
import { inAseanBbox } from './fetcher';
import { DEFAULT_WEB_URL, formatThaiBangkokTime } from './notifier';
import { computeSiteImpact, haversineKm, type Vs30GridData } from './seismic';

const API = 'https://api.line.me/v2/bot/message';
const SEND_TIMEOUT_MS = 5000;
const MULTICAST_MAX = 500;
export const FRESH_QUAKE_MS = 30 * 60_000;
/** Smaller events are outside what the intensity model can judge. */
export const MIN_ALERT_MAG = 3.5;
/** The bot writes first only for strong shaking, because every push uses the monthly quota. Checking in chat is free. */
export const PUSH_MMI = 5;
/** Raise this when the privacy notice changes in a way people must agree to again. */
export const CONSENT_VERSION = 1;
export const DELIVERY_KEEP_MS = 7 * 86_400_000;

export interface LineEnv {
  LINE_CHANNEL_ACCESS_TOKEN?: string;
  LINE_CHANNEL_SECRET?: string;
  /** Basic ID of the Official Account, e.g. @123abcde */
  LINE_OA_ID?: string;
  PUBLIC_WEB_URL?: string;
}

type LineLevel = 3 | 4 | 5;

export interface LineQuake {
  id: string;
  mag: number;
  lat: number;
  lon: number;
  depth: number;
  place: string;
  timeMs: number;
}

interface Subscriber {
  user_id: string;
  lat: number | null;
  lon: number | null;
  active: number;
  consented_ms: number | null;
}

export interface LineWebhookEvent {
  type: string;
  replyToken?: string;
  source?: { type?: string; userId?: string };
  postback?: { data?: string };
  message?: { type?: string; text?: string; latitude?: number; longitude?: number };
}

type LineMessage = Record<string, unknown>;

export function lineConfigured(env: LineEnv): boolean {
  return Boolean(env.LINE_CHANNEL_ACCESS_TOKEN?.trim() && env.LINE_CHANNEL_SECRET?.trim());
}

/** Compares inside WebCrypto, so the check is constant-time. */
export async function verifyLineSignature(body: string, signature: string | undefined, secret: string): Promise<boolean> {
  if (!signature || !secret) return false;
  let given: Uint8Array<ArrayBuffer>;
  try {
    given = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
  } catch {
    return false;
  }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, given, enc.encode(body));
}

const LEVEL_TEXT: Record<LineLevel, string> = {
  3: 'อาจรู้สึกสั่นเบา ๆ โดยเฉพาะบนตึกสูง',
  4: 'อาจรู้สึกสั่นชัดเจน',
  5: 'อาจสั่นแรง',
};
const STRONG_ACTION = 'หากยังสั่นอยู่ ให้หมอบ หาที่กำบังใต้โต๊ะแข็งแรง และอยู่ห่างกระจกหรือตู้สูงจนกว่าจะหยุดสั่น';

function levelOf(mmi: number): LineLevel | null {
  return mmi >= 5 ? 5 : mmi >= 4 ? 4 : mmi >= 3 ? 3 : null;
}

function webUrl(env: LineEnv): string {
  return (env.PUBLIC_WEB_URL ?? DEFAULT_WEB_URL).replace(/\/$/, '');
}

function mmiAt(q: LineQuake, lat: number, lon: number, grid: Vs30GridData, nowMs: number): number {
  return computeSiteImpact({
    eventLat: q.lat, eventLon: q.lon, eventDepthKm: q.depth, eventMag: q.mag, eventTimeMs: q.timeMs,
    nowMs, userLat: lat, userLon: lon, vs30Grid: grid,
  }).estimatedMmi;
}

const TONE = { strong: '#D92316', felt: '#B45309', calm: '#15803D', muted: '#4B5563' };

interface Card {
  tone: keyof typeof TONE;
  title: string;
  /** Large line under the title. */
  lead?: string;
  facts?: Array<[label: string, value: string]>;
  body?: string[];
  note?: string;
  url: string;
  /** Footer buttons; the live map link when left out. */
  buttons?: object[];
  /** Notification text, and what clients that cannot draw the card show. */
  alt: string;
}

function card({ tone, title, lead, facts = [], body = [], note, url, buttons, alt }: Card): LineMessage {
  const text = (value: string, style: object = {}) => ({ type: 'text', text: value, wrap: true, size: 'sm', color: '#1C1C1E', ...style });
  const contents = [
    ...(lead ? [text(lead, { size: 'lg', weight: 'bold' })] : []),
    ...facts.map(([label, value]) => ({
      type: 'box', layout: 'baseline', spacing: 'md',
      contents: [text(label, { flex: 2, color: '#5B5F69' }), text(value, { flex: 5 })],
    })),
    ...body.map((line) => text(line)),
    ...(note ? [{ type: 'separator', margin: 'lg' }, text(note, { size: 'xs', color: '#5B5F69', margin: 'lg' })] : []),
  ];
  return {
    type: 'flex',
    altText: Array.from(alt).slice(0, 390).join(''),
    contents: {
      type: 'bubble',
      header: {
        type: 'box', layout: 'vertical', backgroundColor: TONE[tone], paddingAll: '16px',
        contents: [text(title, { color: '#FFFFFF', weight: 'bold', size: 'md' })],
      },
      body: { type: 'box', layout: 'vertical', spacing: 'md', contents },
      footer: {
        type: 'box', layout: 'vertical', spacing: 'sm',
        contents: buttons ?? [{ type: 'button', style: 'secondary', height: 'sm', action: { type: 'uri', label: 'ดูแผนที่สด', uri: url } }],
      },
    },
  };
}

export function quakeAlertCard(q: LineQuake, url: string, sample = false): LineMessage {
  return card({
    tone: 'strong',
    title: sample ? 'ตัวอย่าง ไม่ใช่เหตุจริง' : 'เตือนแผ่นดินไหว',
    lead: `จุดของคุณ${LEVEL_TEXT[5]}`,
    facts: [
      ['ขนาด', q.mag.toFixed(1)],
      ['ศูนย์กลาง', q.place],
      ['ความลึก', `${Math.round(q.depth)} กม.`],
      ['เวลาเกิด', formatThaiBangkokTime(q.timeMs)],
    ],
    body: [STRONG_ACTION],
    note: 'ข้อมูลเบื้องต้นหลังเกิดเหตุ แรงสั่นเป็นค่าประมาณจากโมเดล',
    url,
    alt: `${sample ? '[ตัวอย่าง ไม่ใช่เหตุจริง] ' : ''}แผ่นดินไหวขนาด ${q.mag.toFixed(1)} จุดของคุณ${LEVEL_TEXT[5]} ${STRONG_ACTION}`,
  });
}

export function aftershockAlertCard(alert: AlertEventRecord, url: string): LineMessage {
  return card({
    tone: 'felt',
    title: 'เฝ้าระวังอาฟเตอร์ช็อก',
    lead: 'อาจมีแรงสั่นตามมาใกล้จุดของคุณ',
    body: [alert.summary, 'อยู่ห่างอาคารที่มีรอยร้าว และเตรียมทางออกให้โล่ง'],
    note: 'เป็นการประเมินโอกาส ไม่ใช่การยืนยันว่าจะเกิด',
    url,
    alt: `เฝ้าระวังอาฟเตอร์ช็อกใกล้จุดของคุณ ${alert.summary}`,
  });
}

// ---------- Chat ----------

const say = (label: string, text = label) => ({ type: 'action', action: { type: 'message', label, text } });
const shareLocation = { type: 'action', action: { type: 'location', label: 'ส่งตำแหน่ง' } };
const MAIN_BUTTONS = [say('เช็กตอนนี้'), shareLocation, say('ตัวอย่างแจ้งเตือน'), say('วิธีใช้')];

const withButtons = (message: LineMessage, items: unknown[] = MAIN_BUTTONS): LineMessage[] => [{ ...message, quickReply: { items } }];

function reply(text: string, items: unknown[] = MAIN_BUTTONS): LineMessage[] {
  return withButtons({ type: 'text', text }, items);
}

const WELCOME = [
  'สวัสดีครับ บัญชีนี้จะทักเตือนเมื่อแผ่นดินไหวอาจทำให้จุดของคุณสั่นแรง (ระดับ 5 ขึ้นไป)',
  'เหตุที่เบากว่านั้น กด "เช็กตอนนี้" ดูได้ตลอด',
  '',
  'เริ่มใช้งาน: กด "ส่งตำแหน่ง" แล้วเลือกจุดที่ต้องการรับแจ้งเตือน',
  '',
  'บอตจะขอความยินยอมก่อนเก็บตำแหน่งของคุณ และลบได้ทุกเมื่อ',
].join('\n');

const HELP = [
  'กดเมนูใต้แชต หรือพิมพ์คำเหล่านี้',
  '• เช็กตอนนี้: เหตุที่อาจกระทบจุดของคุณใน 24 ชม.',
  '• ส่งตำแหน่ง: ตั้งหรือเปลี่ยนจุดรับแจ้งเตือน',
  '• หยุดแจ้งเตือน / เปิดแจ้งเตือน',
  '• ข้อมูลของฉัน: ดูข้อมูลที่เราเก็บเกี่ยวกับคุณ',
  '• ลบข้อมูล: ถอนความยินยอมและลบข้อมูลทั้งหมด',
  '',
  'บอตจะทักก่อนเฉพาะเมื่อจุดของคุณอาจสั่นแรง (ระดับ 5 ขึ้นไป)',
  'ระบบแจ้งหลังตรวจพบเหตุ อาจช้ากว่าแรงสั่น โปรดติดตามประกาศทางการร่วมด้วย',
].join('\n');

const getSubscriber = (db: D1Database, id: string) =>
  db.prepare(
    `SELECT s.*, c.consented_ms FROM line_subscribers s
     LEFT JOIN line_consents c ON c.user_id = s.user_id AND c.version = ?2 WHERE s.user_id = ?1`
  ).bind(id, CONSENT_VERSION).first<Subscriber>();

const hasConsent = async (db: D1Database, id: string) =>
  Boolean(await db.prepare('SELECT 1 AS ok FROM line_consents WHERE user_id = ? AND version = ?').bind(id, CONSENT_VERSION).first());

/** The location waits inside the button, so nothing is stored unless the person agrees. */
function consentCard(env: LineEnv, lat: number, lon: number): LineMessage[] {
  const button = (style: string, action: object) => ({ type: 'button', style, height: 'sm', action });
  return withButtons(card({
    tone: 'muted',
    title: 'ขอความยินยอมเก็บข้อมูล',
    lead: 'ให้เราเก็บตำแหน่งนี้เพื่อเตือนแผ่นดินไหวไหม?',
    facts: [
      ['สิ่งที่เก็บ', `รหัสผู้ใช้ LINE และพิกัดปัดเศษราว 1 กม. (${lat}, ${lon})`],
      ['ใช้เพื่อ', 'ประเมินแรงสั่นและส่งแจ้งเตือนให้คุณเท่านั้น'],
      ['เก็บถึง', 'คุณพิมพ์ "ลบข้อมูล" หรือบล็อกบัญชีนี้'],
    ],
    body: ['ถ้าไม่ยินยอม เราจะไม่เก็บตำแหน่ง และจะส่งเตือนตามจุดของคุณไม่ได้'],
    url: webUrl(env),
    buttons: [
      button('primary', { type: 'postback', label: 'ยินยอม', data: `consent:yes:${lat},${lon}`, displayText: 'ยินยอม' }),
      button('secondary', { type: 'postback', label: 'ไม่ยินยอม', data: 'consent:no', displayText: 'ไม่ยินยอม' }),
      button('link', { type: 'uri', label: 'อ่านนโยบายความเป็นส่วนตัว', uri: `${webUrl(env)}/privacy.html` }),
    ],
    alt: 'ขอความยินยอมเก็บตำแหน่งเพื่อเตือนแผ่นดินไหว',
  }), [say('ตัวอย่างแจ้งเตือน'), say('วิธีใช้')]);
}

async function removeSubscriber(db: D1Database, id: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM line_subscribers WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM line_deliveries WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM line_consents WHERE user_id = ?').bind(id),
  ]);
}

async function saveLocation(
  db: D1Database, id: string, rawLat: number, rawLon: number, env: LineEnv, nowMs: number, agreed = false
): Promise<LineMessage[]> {
  if (!inAseanBbox(rawLat, rawLon)) return reply('ตำแหน่งนี้อยู่นอกพื้นที่ที่ระบบติดตาม (อาเซียนและใกล้เคียง) กรุณาเลือกจุดอื่น', [shareLocation]);
  // About 1 km: enough for a shaking estimate without storing someone's exact address.
  const lat = Math.round(rawLat * 100) / 100;
  const lon = Math.round(rawLon * 100) / 100;
  if (agreed) {
    await db.prepare(
      `INSERT INTO line_consents (user_id, version, consented_ms) VALUES (?1, ?2, ?3)
       ON CONFLICT(user_id) DO UPDATE SET version = ?2, consented_ms = ?3`
    ).bind(id, CONSENT_VERSION, nowMs).run();
  } else if (!(await hasConsent(db, id))) {
    return consentCard(env, lat, lon);
  }
  await db.prepare(
    `INSERT INTO line_subscribers (user_id, lat, lon, active, created_ms, updated_ms) VALUES (?1, ?2, ?3, 1, ?4, ?4)
     ON CONFLICT(user_id) DO UPDATE SET lat = ?2, lon = ?3, active = 1, updated_ms = ?4`
  ).bind(id, lat, lon, nowMs).run();
  return reply(`ตั้งจุดรับแจ้งเตือนแล้ว (${lat}, ${lon})\nจะทักเตือนเมื่อจุดนี้อาจสั่นแรง (ระดับ 5 ขึ้นไป) เหตุที่เบากว่านั้นกด "เช็กตอนนี้" ได้ตลอด`);
}

async function statusReply(db: D1Database, sub: Subscriber, env: LineEnv, grid: Vs30GridData, nowMs: number) {
  const rows = await db.prepare(
    'SELECT id, mag, lat, lon, depth, place, time_ms AS timeMs FROM earthquakes WHERE time_ms >= ? AND mag >= ? ORDER BY time_ms DESC LIMIT 300'
  ).bind(nowMs - 86_400_000, MIN_ALERT_MAG).all<LineQuake>();
  const run = await db.prepare(
    "SELECT MAX(ran_at_ms) AS ms FROM ingestion_runs WHERE status IN ('ok', 'partial')"
  ).first<{ ms: number | null }>();
  const url = webUrl(env);
  // Never call an outage "no earthquakes".
  if (!run?.ms || nowMs - run.ms > 15 * 60_000) {
    const text = 'ข้อมูลยังไม่อัปเดต ตอนนี้จึงยืนยันสถานการณ์ไม่ได้';
    return withButtons(card({ tone: 'muted', title: 'เช็กตอนนี้', lead: text, body: ['กรุณาติดตามกรมอุตุนิยมวิทยา'], url, alt: text }));
  }
  const felt = rows.results
    .map((q) => ({ q, mmi: mmiAt(q, sub.lat!, sub.lon!, grid, nowMs) }))
    .filter((x) => x.mmi >= 3)
    .sort((a, b) => b.mmi - a.mmi);
  const note = `${sub.active ? '' : 'ตอนนี้คุณปิดการแจ้งเตือนอยู่\n'}อัปเดต ${formatThaiBangkokTime(run.ms)}`;
  if (!felt.length) {
    const text = 'ไม่พบเหตุที่น่าจะรู้สึกได้ที่จุดของคุณ';
    return withButtons(card({ tone: 'calm', title: '24 ชม. ที่ผ่านมา', lead: text, note, url, alt: text }));
  }
  const lead = `มี ${felt.length} เหตุที่อาจรู้สึกได้ที่จุดของคุณ`;
  const body = felt.slice(0, 3).map(({ q, mmi }) =>
    `ขนาด ${q.mag.toFixed(1)} ${q.place}\nห่าง ${Math.round(haversineKm(q.lat, q.lon, sub.lat!, sub.lon!))} กม. ${LEVEL_TEXT[levelOf(mmi)!]}\n${formatThaiBangkokTime(q.timeMs)}`);
  return withButtons(card({ tone: felt[0].mmi >= PUSH_MMI ? 'strong' : 'felt', title: '24 ชม. ที่ผ่านมา', lead, body, note, url, alt: lead }));
}

/** Changes settings and returns the reply. Replies are free; only pushes use the monthly quota. */
export async function answerLineEvent(
  db: D1Database, ev: LineWebhookEvent, env: LineEnv, grid: Vs30GridData, nowMs: number
): Promise<LineMessage[] | null> {
  const id = ev.source?.userId;
  if (!id || ev.source?.type !== 'user') return null;
  if (ev.type === 'unfollow') {
    await removeSubscriber(db, id);
    return null;
  }
  if (ev.type === 'follow') return reply(WELCOME, [shareLocation, say('ตัวอย่างแจ้งเตือน'), say('วิธีใช้')]);
  if (ev.type === 'postback') {
    const data = ev.postback?.data ?? '';
    const yes = /^consent:yes:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(data);
    if (yes) return saveLocation(db, id, Number(yes[1]), Number(yes[2]), env, nowMs, true);
    if (data !== 'consent:no') return null;
    await removeSubscriber(db, id);
    return reply('รับทราบครับ เราไม่ได้เก็บตำแหน่งของคุณ เปลี่ยนใจได้โดยส่งตำแหน่งอีกครั้ง หรือดูแผนที่บนเว็บได้โดยไม่ต้องลงทะเบียน', [shareLocation, say('วิธีใช้')]);
  }
  if (ev.type !== 'message') return null;

  const { type, latitude, longitude } = ev.message ?? {};
  if (type === 'location' && typeof latitude === 'number' && typeof longitude === 'number') {
    return saveLocation(db, id, latitude, longitude, env, nowMs);
  }
  const text = type === 'text' ? (ev.message?.text ?? '').trim() : '';

  // Sent by the website's "use this location" button.
  const setup = /^ตั้งค่า\s+(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(text);
  if (setup) {
    return saveLocation(db, id, Number(setup[1]), Number(setup[2]), env, nowMs);
  }
  if (text === 'ลบข้อมูล') {
    await removeSubscriber(db, id);
    return reply('ถอนความยินยอมและลบข้อมูลของคุณแล้ว จะไม่มีการแจ้งเตือนจนกว่าคุณจะส่งตำแหน่งใหม่', [shareLocation]);
  }
  if (text === 'ตัวอย่างแจ้งเตือน') {
    const sample = { id: 'sample', mag: 6.3, lat: 0, lon: 0, depth: 10, place: 'แม่ลาว เชียงราย (สมมติ)', timeMs: nowMs };
    return withButtons(quakeAlertCard(sample, webUrl(env), true));
  }

  if (!['เช็กตอนนี้', 'ข้อมูลของฉัน', 'การแจ้งเตือน', 'หยุดแจ้งเตือน', 'เปิดแจ้งเตือน'].includes(text)) return reply(HELP);
  const sub = await getSubscriber(db, id);
  if (sub && sub.lat !== null && sub.lon !== null && !sub.consented_ms) return consentCard(env, sub.lat, sub.lon);
  if (!sub || sub.lat === null || sub.lon === null) {
    if (text === 'ข้อมูลของฉัน') return reply('เราไม่มีข้อมูลตำแหน่งของคุณเก็บไว้', [shareLocation, say('วิธีใช้')]);
    return reply('ยังไม่ได้ตั้งจุดรับแจ้งเตือน กด "ส่งตำแหน่ง" ก่อนครับ', [shareLocation]);
  }

  if (text === 'ข้อมูลของฉัน') {
    return reply([
      'ข้อมูลที่เราเก็บเกี่ยวกับคุณ',
      '• รหัสผู้ใช้ LINE ของคุณ',
      `• พิกัด: ${sub.lat}, ${sub.lon} (ปัดเศษราว 1 กม.)`,
      `• การแจ้งเตือน: ${sub.active ? 'เปิด' : 'ปิด'}`,
      `• ให้ความยินยอมเมื่อ: ${formatThaiBangkokTime(sub.consented_ms!)}`,
      '• ประวัติการส่งเตือนไม่เกิน 7 วัน',
      '',
      `นโยบาย: ${webUrl(env)}/privacy.html`,
    ].join('\n'), [shareLocation, say('ลบข้อมูล')]);
  }

  if (text === 'การแจ้งเตือน') {
    return sub.active
      ? reply('ตอนนี้เปิดการแจ้งเตือนอยู่', [say('หยุดแจ้งเตือน')])
      : reply('ตอนนี้ปิดการแจ้งเตือนอยู่', [say('เปิดแจ้งเตือน')]);
  }
  if (text === 'หยุดแจ้งเตือน' || text === 'เปิดแจ้งเตือน') {
    const on = text === 'เปิดแจ้งเตือน';
    await db.prepare('UPDATE line_subscribers SET active = ?, updated_ms = ? WHERE user_id = ?').bind(on ? 1 : 0, nowMs, id).run();
    return on ? reply('เปิดการแจ้งเตือนแล้ว') : reply('หยุดแจ้งเตือนแล้ว', [say('เปิดแจ้งเตือน'), say('ลบข้อมูล')]);
  }
  return statusReply(db, sub, env, grid, nowMs);
}

async function post(
  path: 'reply' | 'multicast', body: unknown, env: LineEnv, fetchFn: typeof fetch, retryKey?: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const resp = await fetchFn(`${API}/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN!.trim()}`,
        ...(retryKey ? { 'X-Line-Retry-Key': retryKey } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    // 409: LINE already accepted this retry key, so an earlier attempt that looked failed went out.
    if (resp.ok || (retryKey && resp.status === 409)) return { ok: true };
    return { ok: false, error: `http_${resp.status} ${(await resp.text()).slice(0, 200)}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function handleLineEvents(
  db: D1Database, events: LineWebhookEvent[], env: LineEnv, grid: Vs30GridData, nowMs: number, fetchFn: typeof fetch = fetch
): Promise<string[]> {
  const errors: string[] = [];
  for (const ev of events) {
    try {
      const messages = await answerLineEvent(db, ev, env, grid, nowMs);
      if (!messages || !ev.replyToken) continue;
      const sent = await post('reply', { replyToken: ev.replyToken, messages }, env, fetchFn);
      if (!sent.ok) errors.push(sent.error!);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  return errors;
}

// ---------- Push ----------

async function retryKeyFor(body: unknown): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body))));
  const hex = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

/** Claim before sending so overlapping runs (cron and manual sync) cannot both message someone. */
async function claim(db: D1Database, key: string, users: string[], nowMs: number): Promise<string[]> {
  const res = await db.prepare(
    `INSERT OR IGNORE INTO line_deliveries (alert_key, user_id, sent_ms)
     SELECT ?1, value, ?2 FROM json_each(?3) RETURNING user_id`
  ).bind(key, nowMs, JSON.stringify(users)).all<{ user_id: string }>();
  return res.results.map((r) => r.user_id).sort();
}

export interface LinePushSummary { sent: number; failed: number; errors: string[] }

/** Message each subscriber only when shaking at their own location may be strong. */
export async function pushLineAlerts(
  db: D1Database,
  quakes: LineQuake[],
  aftershocks: AlertEventRecord[],
  env: LineEnv,
  grid: Vs30GridData,
  nowMs: number,
  fetchFn: typeof fetch = fetch
): Promise<LinePushSummary> {
  const out: LinePushSummary = { sent: 0, failed: 0, errors: [] };
  if (!lineConfigured(env)) return out;
  const fresh = quakes.filter((q) => q.mag >= MIN_ALERT_MAG && nowMs - q.timeMs <= FRESH_QUAKE_MS && nowMs - q.timeMs >= -60_000);
  if (!fresh.length && !aftershocks.length) return out;

  const subs = (await db.prepare(
    `SELECT s.* FROM line_subscribers s JOIN line_consents c ON c.user_id = s.user_id AND c.version = ?
     WHERE s.active = 1 AND s.lat IS NOT NULL AND s.lon IS NOT NULL`
  ).bind(CONSENT_VERSION).all<Subscriber>()).results;
  if (!subs.length) return out;
  const url = webUrl(env);

  const send = async (key: string, users: string[], message: LineMessage) => {
    for (let i = 0; i < users.length; i += MULTICAST_MAX) {
      const to = await claim(db, key, users.slice(i, i + MULTICAST_MAX), nowMs);
      if (!to.length) continue;
      const body = { to, messages: [message] };
      const res = await post('multicast', body, env, fetchFn, await retryKeyFor(body));
      if (res.ok) {
        out.sent += to.length;
        continue;
      }
      out.failed += to.length;
      out.errors.push(res.error!);
      await db.prepare(
        'DELETE FROM line_deliveries WHERE alert_key = ? AND user_id IN (SELECT value FROM json_each(?))'
      ).bind(key, JSON.stringify(to)).run();
    }
  };

  const strongAt = (q: LineQuake) =>
    subs.filter((s) => mmiAt(q, s.lat!, s.lon!, grid, nowMs) >= PUSH_MMI).map((s) => s.user_id);
  for (const q of fresh) await send(`quake:${q.id}`, strongAt(q), quakeAlertCard(q, url));
  for (const a of aftershocks) {
    const main = { id: a.eventId, mag: a.mag, lat: a.lat, lon: a.lon, depth: a.depth, place: a.place, timeMs: a.originMs };
    await send(a.alertKey, strongAt(main), aftershockAlertCard(a, url));
  }

  return out;
}
