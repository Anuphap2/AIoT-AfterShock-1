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
const STRONG_ACTION = 'ถ้ายังสั่นอยู่ ให้หมอบและหาที่กำบังทันที';

function levelOf(mmi: number): LineLevel | null {
  return mmi >= 5 ? 5 : mmi >= 4 ? 4 : mmi >= 3 ? 3 : null;
}

function webUrl(env: LineEnv): string {
  return (env.PUBLIC_WEB_URL ?? DEFAULT_WEB_URL).replace(/\/$/, '');
}

export function mmiAt(q: LineQuake, lat: number, lon: number, grid: Vs30GridData, nowMs: number): number {
  return computeSiteImpact({
    eventLat: q.lat, eventLon: q.lon, eventDepthKm: q.depth, eventMag: q.mag, eventTimeMs: q.timeMs,
    nowMs, userLat: lat, userLon: lon, vs30Grid: grid,
  }).estimatedMmi;
}

// ---------- Cards ----------

const INK = '#1C1C1E';
const SOFT = '#5B5F69';
/** Header background, and the lighter text used on it. */
const TONE = {
  strong: ['#D92316', '#FFE3DF'],
  felt: ['#B45309', '#FFEDD5'],
  calm: ['#166534', '#DCFCE7'],
  plain: ['#1F2937', '#D7DCE4'],
} as const;
const LEVEL_COLOR: Record<LineLevel, string> = { 3: '#8A6400', 4: '#B45309', 5: '#D92316' };

const text = (value: string, style: object = {}) => ({ type: 'text', text: value, wrap: true, size: 'sm', color: INK, ...style });
const column = (contents: object[], style: object = {}) => ({ type: 'box', layout: 'vertical', contents, ...style });
const row = (contents: object[], style: object = {}) => ({ type: 'box', layout: 'horizontal', contents, ...style });
const button = (label: string, action: object, main = false) =>
  ({ type: 'button', height: 'sm', style: main ? 'primary' : 'secondary', ...(main ? { color: INK } : {}), action: { label, ...action } });
const mapButton = (url: string) => button('ดูแผนที่สด', { type: 'uri', uri: url });
const factRows = (facts: Array<[label: string, value: string]>) =>
  column(facts.map(([label, value]) => row([text(label, { flex: 3, color: SOFT }), text(value, { flex: 7 })], { spacing: 'md' })), { spacing: 'sm' });
/** Everyone here is in Thai time, and the longer form wraps on a phone. */
const timeText = (ms: number) => formatThaiBangkokTime(ms).replace(' (เวลาไทย)', '');
const note = (value: string) => text(value, { size: 'xs', color: SOFT });

interface Card {
  tone: keyof typeof TONE;
  /** The one thing to read first. */
  title: string;
  sub?: string;
  /** Dark strip above the title, so a sample can never pass for a real alert. */
  strip?: string;
  body: object[];
  buttons?: object[];
  /** Notification text, and what clients that cannot draw the card show. */
  alt: string;
}

function card({ tone, title, sub, strip, body, buttons, alt }: Card): LineMessage {
  const [background, tint] = TONE[tone];
  const heading = column(
    [text(title, { size: 'xl', weight: 'bold', color: '#FFFFFF' }), ...(sub ? [text(sub, { color: tint, margin: 'sm' })] : [])],
    { backgroundColor: background, paddingAll: '20px' }
  );
  return {
    type: 'flex',
    altText: Array.from(alt).slice(0, 390).join(''),
    contents: {
      type: 'bubble',
      header: column([
        ...(strip ? [column([text(strip, { color: '#FFFFFF', weight: 'bold', align: 'center' })], { backgroundColor: INK, paddingAll: '8px' })] : []),
        heading,
      ], { paddingAll: '0px' }),
      body: column(body, { spacing: 'xl', paddingAll: '20px' }),
      ...(buttons ? { footer: column(buttons, { spacing: 'sm', paddingAll: '20px', paddingTop: '0px' }) } : {}),
    },
  };
}

/** Twelve steps, matching the 1 to 12 intensity scale used on the website. */
function levelMeter(level: number): object {
  const steps = Array.from({ length: 12 }, (_, i) =>
    column([], { flex: 1, height: '10px', cornerRadius: '2px', backgroundColor: i < level ? LEVEL_COLOR[levelOf(level) ?? 3] : '#E3E6EB' }));
  return column([
    row([text('แรงสั่นที่จุดของคุณ', { flex: 3 }), text(`ระดับ ${level} จาก 12`, { flex: 2, weight: 'bold', align: 'end' })]),
    row(steps, { spacing: '3px', margin: 'md' }),
  ]);
}

const POSES = [['drop', 'หมอบลง'], ['cover', 'บังศีรษะ'], ['hold', 'จับให้มั่น']];
const dropCoverHold = (url: string) => row(POSES.map(([file, label]) => column([
  { type: 'image', url: `${url}/line/${file}-1.png`, size: 'full', aspectRatio: '1:1' },
  text(label, { align: 'center', weight: 'bold', margin: 'sm' }),
], { flex: 1 })), { spacing: 'md' });

/** Where one person stands relative to the event, coarse enough that neighbours share one message. */
export interface LocalImpact { level: number; distance: string }

function localImpact(q: LineQuake, lat: number, lon: number, mmi: number): LocalImpact {
  const km = haversineKm(q.lat, q.lon, lat, lon);
  const step = km < 50 ? 10 : 50;
  return {
    level: Math.min(12, Math.floor(mmi)),
    distance: km < 10 ? 'ห่างไม่ถึง 10 กม.' : `ห่างราว ${Math.round(km / step) * step} กม.`,
  };
}

const strongTitle = (level: number) => (level >= 7 ? 'จุดของคุณอาจสั่นแรงมาก' : 'จุดของคุณอาจสั่นแรง');

export function quakeAlertCard(q: LineQuake, here: LocalImpact, url: string, sample = false): LineMessage {
  const title = strongTitle(here.level);
  return card({
    tone: 'strong',
    strip: sample ? 'ตัวอย่าง ไม่ใช่เหตุจริง' : undefined,
    title,
    sub: STRONG_ACTION,
    body: [
      dropCoverHold(url),
      levelMeter(here.level),
      factRows([
        ['ศูนย์กลาง', `${q.place}\n${here.distance}`],
        ['ขนาด', `${q.mag.toFixed(1)} ลึก ${Math.round(q.depth)} กม.`],
        ['เวลาเกิด', timeText(q.timeMs)],
      ]),
      note('แรงสั่นเป็นค่าประมาณจากข้อมูลแรก อาจเปลี่ยนได้'),
    ],
    buttons: [button('หยุดสั่นแล้วทำอะไรต่อ', { type: 'message', text: 'หลังหยุดสั่น' }, true), mapButton(url)],
    alt: `${sample ? '[ตัวอย่าง ไม่ใช่เหตุจริง] ' : ''}${title} ${STRONG_ACTION} แผ่นดินไหวขนาด ${q.mag.toFixed(1)} ${here.distance}`,
  });
}

export function aftershockAlertCard(alert: AlertEventRecord, url: string): LineMessage {
  return card({
    tone: 'felt',
    title: 'อาจมีอาฟเตอร์ช็อกใกล้จุดของคุณ',
    sub: 'อยู่ห่างอาคารที่มีรอยร้าว และเปิดทางออกให้โล่ง',
    body: [text(alert.summary), note('เป็นการประเมินโอกาส ไม่ได้ยืนยันว่าจะเกิด')],
    buttons: [button('หยุดสั่นแล้วทำอะไรต่อ', { type: 'message', text: 'หลังหยุดสั่น' }, true), mapButton(url)],
    alt: `อาจมีอาฟเตอร์ช็อกใกล้จุดของคุณ อยู่ห่างอาคารที่มีรอยร้าว ${alert.summary}`,
  });
}

function afterShakingCard(url: string): LineMessage {
  const step = (title: string, detail: string) => column([text(title, { weight: 'bold', size: 'md' }), text(detail, { color: SOFT })], { spacing: 'xs' });
  return card({
    tone: 'plain',
    title: 'หยุดสั่นแล้วทำอะไรต่อ',
    body: [
      step('ดูว่ามีใครบาดเจ็บไหม', 'ใส่รองเท้าก่อนเดิน เพราะอาจมีเศษกระจก เจ็บป่วยฉุกเฉินโทร 1669'),
      step('ออกจากอาคารถ้ามีรอยร้าวหรือได้กลิ่นแก๊ส', 'ใช้บันได ไม่ใช้ลิฟต์ และไม่เปิดปิดสวิตช์ไฟถ้าได้กลิ่นแก๊ส'),
      step('รอในที่โล่ง', 'อยู่ห่างตึก เสาไฟ และป้าย เพราะอาจมีอาฟเตอร์ช็อก'),
      step('ถ้าอยู่ริมทะเล ให้ขึ้นที่สูงทันที', 'ถ้าสั่นแรงหรือสั่นนาน ไม่ต้องรอประกาศเตือนสึนามิ'),
    ],
    buttons: [mapButton(url)],
    alt: 'หยุดสั่นแล้วทำอะไรต่อ: ดูคนเจ็บ ออกจากอาคารที่มีรอยร้าว รอในที่โล่ง ถ้าอยู่ริมทะเลให้ขึ้นที่สูง',
  });
}

function learnCards(url: string): LineMessage {
  const page = (title: string, picture: object, lines: string[]) => ({
    type: 'bubble',
    body: column([
      picture,
      column([text(title, { size: 'lg', weight: 'bold' }), ...lines.map((line) => text(line))], { spacing: 'md', paddingAll: '20px' }),
    ], { paddingAll: '0px' }),
  });
  const picture = (file: string) => ({ type: 'image', url: `${url}/line/${file}-1.png`, size: 'full', aspectRatio: '13:7', aspectMode: 'cover' });
  const scale: Array<[string, string, string]> = [
    ['1-2', 'แทบไม่รู้สึก', '#6B7280'],
    ['3', 'สั่นเบา ๆ ชัดขึ้นบนตึกสูง', LEVEL_COLOR[3]],
    ['4', 'รู้สึกชัด หน้าต่างและจานชามสั่น', LEVEL_COLOR[4]],
    ['5-6', 'สั่นแรง ของตกหรือล้มได้', LEVEL_COLOR[5]],
    ['7+', 'อาคารที่ไม่แข็งแรงอาจเสียหาย', '#8F130A'],
  ];
  const scaleRows = column(scale.map(([level, meaning, color]) => row([
    column([text(level, { color: '#FFFFFF', weight: 'bold', align: 'center' })], { width: '48px', backgroundColor: color, cornerRadius: '6px', paddingAll: '6px' }),
    text(meaning, { gravity: 'center', flex: 1 }),
  ], { spacing: 'md' })), { spacing: 'sm', paddingAll: '20px', paddingBottom: '0px' });
  return {
    type: 'flex',
    altText: 'เข้าใจแผ่นดินไหวง่าย ๆ 5 เรื่อง',
    contents: {
      type: 'carousel',
      contents: [
        page('ขนาดกับแรงสั่นไม่เหมือนกัน', picture('size'), [
          'ขนาด (แมกนิจูด) คือพลังงานที่ปล่อยออกมา หนึ่งเหตุมีค่าเดียว ขนาดเพิ่ม 1 พลังงานเพิ่มราว 32 เท่า',
          'แรงสั่นคือสิ่งที่คุณรู้สึก แต่ละที่ไม่เท่ากัน ขึ้นกับระยะ ความลึก และชนิดของดิน',
        ]),
        page('ระดับแรงสั่นบอกอะไร', scaleRows, ['บัญชีนี้จะทักเตือนคุณเมื่อจุดของคุณอาจถึงระดับ 5 ขึ้นไป']),
        page('ยิ่งตื้น ยิ่งสั่นแรง', picture('depth'), [
          'ถ้าขนาดเท่ากัน เหตุที่ตื้นมักทำให้พื้นดินใกล้ศูนย์กลางสั่นแรงกว่าเหตุที่ลึก',
          'ลึกไม่ถึง 70 กม. นับเป็นแผ่นดินไหวตื้น',
        ]),
        page('อาฟเตอร์ช็อกคืออะไร', picture('after'), [
          'คือแผ่นดินไหวที่ตามมาหลังเหตุหลัก มักเล็กกว่าและค่อย ๆ ห่างลง แต่บางครั้งแรงพอทำให้อาคารที่ร้าวแล้วเสียหายเพิ่ม',
          'อาจเกิดต่อเนื่องหลายวันถึงหลายเดือน',
        ]),
        page('ถ้าสั่นตอนนี้ ทำอย่างไร', column([dropCoverHold(url)], { paddingAll: '20px', paddingBottom: '0px' }), [
          'หมอบลง หาที่กำบังใต้โต๊ะแข็งแรง และจับไว้จนหยุดสั่น อย่าวิ่งหรือใช้ลิฟต์',
          'ยังไม่มีใครบอกวันเวลาแผ่นดินไหวล่วงหน้าได้แม่นยำ ถ้าเจอข้อความแบบนั้น อย่าเพิ่งเชื่อหรือส่งต่อ',
        ]),
      ],
    },
  };
}

// ---------- Chat ----------

const say = (label: string, text = label) => ({ type: 'action', action: { type: 'message', label, text } });
const shareLocation = { type: 'action', action: { type: 'location', label: 'ส่งตำแหน่ง' } };
const learn = say('เข้าใจแผ่นดินไหว');
const MAIN_BUTTONS = [say('เช็กตอนนี้'), shareLocation, learn, say('ตัวอย่างแจ้งเตือน'), say('วิธีใช้')];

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
  '• เข้าใจแผ่นดินไหว: ความรู้ง่าย ๆ 5 เรื่อง',
  '• หลังหยุดสั่น: สิ่งที่ควรทำต่อ',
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
  const item = (title: string, detail: string) => column([text(title, { color: SOFT }), text(detail)], { spacing: 'xs' });
  return withButtons(card({
    tone: 'plain',
    title: 'ให้เราเก็บตำแหน่งนี้ไหม',
    sub: 'ต้องใช้เพื่อเตือนเมื่อจุดของคุณอาจสั่นแรง',
    body: [
      item('สิ่งที่เก็บ', `รหัสผู้ใช้ LINE และพิกัดปัดเศษราว 1 กม. (${lat}, ${lon})`),
      item('ใช้เพื่อ', 'ประเมินแรงสั่นและส่งแจ้งเตือนให้คุณเท่านั้น'),
      item('เก็บถึงเมื่อไร', 'จนกว่าคุณจะพิมพ์ "ลบข้อมูล" หรือบล็อกบัญชีนี้'),
      item('ถ้าไม่ยินยอม', 'เราจะไม่เก็บตำแหน่ง และเตือนตามจุดของคุณไม่ได้'),
      text('อ่านนโยบายความเป็นส่วนตัว', { color: '#1D4ED8', decoration: 'underline', action: { type: 'uri', label: 'นโยบาย', uri: `${webUrl(env)}/privacy.html` } }),
    ],
    buttons: [
      button('ยินยอม', { type: 'postback', data: `consent:yes:${lat},${lon}`, displayText: 'ยินยอม' }, true),
      button('ไม่ยินยอม', { type: 'postback', data: 'consent:no', displayText: 'ไม่ยินยอม' }),
    ],
    alt: 'ขอความยินยอมเก็บตำแหน่งเพื่อเตือนแผ่นดินไหว',
  }), [learn, say('ตัวอย่างแจ้งเตือน'), say('วิธีใช้')]);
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
  return withButtons(card({
    tone: 'calm',
    title: 'ตั้งจุดรับแจ้งเตือนแล้ว',
    body: [
      factRows([['พิกัด', `${lat}, ${lon}`], ['ทักเตือน', 'เมื่อจุดนี้อาจสั่นแรง (ระดับ 5 ขึ้นไป)'], ['เบากว่านั้น', 'กด "เช็กตอนนี้" ดูได้ตลอด']]),
    ],
    alt: 'ตั้งจุดรับแจ้งเตือนแล้ว',
  }));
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
    const title = 'ข้อมูลยังไม่อัปเดต';
    return withButtons(card({
      tone: 'plain', title, sub: 'ตอนนี้จึงยืนยันสถานการณ์ไม่ได้',
      body: [text('กรุณาติดตามประกาศจากกรมอุตุนิยมวิทยา')], buttons: [mapButton(url)], alt: `${title} ตอนนี้จึงยืนยันสถานการณ์ไม่ได้`,
    }));
  }
  const felt = rows.results
    .map((q) => ({ q, mmi: mmiAt(q, sub.lat!, sub.lon!, grid, nowMs) }))
    .filter((x) => x.mmi >= 3)
    .sort((a, b) => b.mmi - a.mmi);
  const footnotes = [
    ...(sub.active ? [] : [text('ตอนนี้คุณปิดการแจ้งเตือนอยู่', { weight: 'bold' })]),
    note(`ข้อมูลล่าสุด ${timeText(run.ms)}`),
  ];
  const period = '24 ชั่วโมงที่ผ่านมา';
  if (!felt.length) {
    const title = 'ไม่พบเหตุที่น่าจะรู้สึกได้';
    return withButtons(card({ tone: 'calm', title, sub: `ที่จุดของคุณ ใน ${period}`, body: footnotes, buttons: [mapButton(url)], alt: `${title}ที่จุดของคุณ` }));
  }
  const title = `มี ${felt.length} เหตุที่อาจรู้สึกได้`;
  const events = felt.slice(0, 3).map(({ q, mmi }) => row([
    column([
      text('ขนาด', { size: 'xxs', color: '#FFFFFF', align: 'center' }),
      text(q.mag.toFixed(1), { size: 'lg', weight: 'bold', color: '#FFFFFF', align: 'center' }),
    ], {
      width: '56px', height: '56px', cornerRadius: '8px', backgroundColor: LEVEL_COLOR[levelOf(mmi)!], justifyContent: 'center', flex: 0,
    }),
    column([
      text(LEVEL_TEXT[levelOf(mmi)!], { weight: 'bold' }),
      text(`${q.place} ${localImpact(q, sub.lat!, sub.lon!, mmi).distance}`),
      note(timeText(q.timeMs)),
    ], { flex: 1, spacing: 'xs' }),
  ], { spacing: 'lg' }));
  return withButtons(card({
    tone: felt[0].mmi >= PUSH_MMI ? 'strong' : 'felt', title, sub: `ที่จุดของคุณ ใน ${period}`,
    body: [...events, ...footnotes], buttons: [mapButton(url)], alt: `${title}ที่จุดของคุณ`,
  }));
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
  const typed = type === 'text' ? (ev.message?.text ?? '').trim() : '';

  // Sent by the website's "use this location" button.
  const setup = /^ตั้งค่า\s+(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(typed);
  if (setup) {
    return saveLocation(db, id, Number(setup[1]), Number(setup[2]), env, nowMs);
  }
  if (typed === 'ลบข้อมูล') {
    await removeSubscriber(db, id);
    return reply('ถอนความยินยอมและลบข้อมูลของคุณแล้ว จะไม่มีการแจ้งเตือนจนกว่าคุณจะส่งตำแหน่งใหม่', [shareLocation]);
  }
  if (typed === 'ตัวอย่างแจ้งเตือน') {
    const sample = { id: 'sample', mag: 6.3, lat: 0, lon: 0, depth: 10, place: 'แม่ลาว เชียงราย (สมมติ)', timeMs: nowMs };
    return withButtons(quakeAlertCard(sample, { level: 6, distance: 'ห่างราว 20 กม.' }, webUrl(env), true));
  }
  if (typed === 'เข้าใจแผ่นดินไหว') return withButtons(learnCards(webUrl(env)));
  if (typed === 'หลังหยุดสั่น') return withButtons(afterShakingCard(webUrl(env)));

  if (!['เช็กตอนนี้', 'ข้อมูลของฉัน', 'การแจ้งเตือน', 'หยุดแจ้งเตือน', 'เปิดแจ้งเตือน'].includes(typed)) return reply(HELP);
  const sub = await getSubscriber(db, id);
  if (sub && sub.lat !== null && sub.lon !== null && !sub.consented_ms) return consentCard(env, sub.lat, sub.lon);
  if (!sub || sub.lat === null || sub.lon === null) {
    if (typed === 'ข้อมูลของฉัน') return reply('เราไม่มีข้อมูลตำแหน่งของคุณเก็บไว้', [shareLocation, say('วิธีใช้')]);
    return reply('ยังไม่ได้ตั้งจุดรับแจ้งเตือน กด "ส่งตำแหน่ง" ก่อนครับ', [shareLocation]);
  }

  if (typed === 'ข้อมูลของฉัน') {
    return withButtons(card({
      tone: 'plain',
      title: 'ข้อมูลของคุณที่เราเก็บ',
      body: [
        factRows([
          ['บัญชี', 'รหัสผู้ใช้ LINE ของคุณ'],
          ['พิกัด', `${sub.lat}, ${sub.lon} (ปัดเศษราว 1 กม.)`],
          ['แจ้งเตือน', sub.active ? 'เปิด' : 'ปิด'],
          ['ยินยอมเมื่อ', timeText(sub.consented_ms!)],
          ['ประวัติส่ง', 'เก็บไม่เกิน 7 วัน'],
        ]),
      ],
      buttons: [
        button('ลบข้อมูลทั้งหมด', { type: 'message', text: 'ลบข้อมูล' }),
        button('อ่านนโยบาย', { type: 'uri', uri: `${webUrl(env)}/privacy.html` }),
      ],
      alt: 'ข้อมูลของคุณที่เราเก็บ',
    }), [shareLocation, say('วิธีใช้')]);
  }

  if (typed === 'การแจ้งเตือน') {
    return sub.active
      ? reply('ตอนนี้เปิดการแจ้งเตือนอยู่', [say('หยุดแจ้งเตือน')])
      : reply('ตอนนี้ปิดการแจ้งเตือนอยู่', [say('เปิดแจ้งเตือน')]);
  }
  if (typed === 'หยุดแจ้งเตือน' || typed === 'เปิดแจ้งเตือน') {
    const on = typed === 'เปิดแจ้งเตือน';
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

  const strongAt = (q: LineQuake) => subs
    .map((s) => ({ s, mmi: mmiAt(q, s.lat!, s.lon!, grid, nowMs) }))
    .filter((x) => x.mmi >= PUSH_MMI)
    .sort((a, b) => b.mmi - a.mmi);
  for (const q of fresh) {
    // People with the same level and distance share one request; the strongest shaking goes out first.
    const groups = new Map<string, { here: LocalImpact; users: string[] }>();
    for (const { s, mmi } of strongAt(q)) {
      const here = localImpact(q, s.lat!, s.lon!, mmi);
      const key = `${here.level} ${here.distance}`;
      if (!groups.has(key)) groups.set(key, { here, users: [] });
      groups.get(key)!.users.push(s.user_id);
    }
    for (const { here, users } of groups.values()) await send(`quake:${q.id}`, users, withButtons(quakeAlertCard(q, here, url))[0]);
  }
  for (const a of aftershocks) {
    const main = { id: a.eventId, mag: a.mag, lat: a.lat, lon: a.lon, depth: a.depth, place: a.place, timeMs: a.originMs };
    await send(a.alertKey, strongAt(main).map((x) => x.s.user_id), withButtons(aftershockAlertCard(a, url))[0]);
  }

  return out;
}
