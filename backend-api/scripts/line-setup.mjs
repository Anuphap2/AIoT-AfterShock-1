// Reads .env and turns LINE on: checks the token, creates tables, deploys the Worker,
// stores the secrets, then sets and tests the webhook URL.
// `npm run line:check` stops after checking the token and changes nothing.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const WEBHOOK = 'https://asean-aftershock-api.syncspace-api.workers.dev/api/line/webhook';

function stop(message) {
  throw new Error(message);
}

function runWrangler(args, input) {
  const res = spawnSync(process.execPath, [wrangler, ...args], {
    cwd: root, input, stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'],
  });
  if (res.status !== 0) stop(`wrangler ${args[0]} ไม่สำเร็จ ดูข้อความด้านบน (ถ้ายังไม่ได้ล็อกอิน: npx wrangler login)`);
}

// Exit by finishing, not process.exit(): on Windows that crashes Node right after a fetch.
process.on('uncaughtException', (err) => {
  console.error(`\n✗ ${err.message}`);
  process.exitCode = 1;
});

const envFile = `${root}/.env`;
if (!existsSync(envFile)) stop('ไม่พบ backend-api/.env ให้คัดลอกจาก .env.example ก่อน');
const env = parseEnv(readFileSync(envFile, 'utf8').replace(/^\uFEFF/, ''));
const secret = env.LINE_CHANNEL_SECRET?.trim();
const token = env.LINE_CHANNEL_ACCESS_TOKEN?.trim();
if (!secret || !token) stop('ยังไม่ได้ใส่ LINE_CHANNEL_SECRET หรือ LINE_CHANNEL_ACCESS_TOKEN ใน backend-api/.env');
if (!/^[0-9a-f]{32}$/i.test(secret)) stop('LINE_CHANNEL_SECRET ควรเป็นตัวอักษร a-f และตัวเลขรวม 32 ตัว ตรวจว่าไม่ได้สลับกับ token');

async function line(path, method = 'GET', body) {
  const res = await fetch(`https://api.line.me/v2/bot/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  }).catch((err) => stop(`ติดต่อ LINE ไม่ได้: ${err.message}`));
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) stop('LINE ไม่รับ LINE_CHANNEL_ACCESS_TOKEN ให้ออก token ใหม่แล้วใส่ใน .env อีกครั้ง');
  if (!res.ok) stop(`LINE ตอบ ${res.status}: ${data.message ?? 'ไม่ทราบสาเหตุ'}`);
  return data;
}

const bot = await line('info');
console.log(`✓ token ใช้ได้: ${bot.displayName} (${bot.basicId})`);
if (!process.argv.includes('--check')) await setUp();

async function setUp() {
  console.log('\n1/4 สร้างตารางใน D1');
  runWrangler(['d1', 'execute', 'asean-aftershock-db', '--remote', '--file=./schema.sql', '--yes']);
  console.log('\n2/4 deploy Worker');
  runWrangler(['deploy']);
  console.log('\n3/4 เก็บค่าลับบน Cloudflare');
  runWrangler(['secret', 'bulk'], JSON.stringify({
    LINE_CHANNEL_SECRET: secret, LINE_CHANNEL_ACCESS_TOKEN: token, LINE_OA_ID: bot.basicId,
  }));

  console.log('\n4/4 ตั้งและทดสอบ webhook');
  await line('channel/webhook/endpoint', 'PUT', { endpoint: WEBHOOK });
  let test;
  for (let i = 0; i < 5; i++) {
    await new Promise((done) => setTimeout(done, 4000)); // new secrets take a moment to reach every location
    test = await line('channel/webhook/test', 'POST', { endpoint: WEBHOOK });
    if (test.success) break;
  }
  if (!test.success) {
    stop(test.statusCode === 401
      ? 'webhook ตอบ 401: LINE_CHANNEL_SECRET ไม่ตรงกับ channel ของ token นี้'
      : `webhook ยังไม่ผ่าน: ${test.statusCode} ${test.reason ?? ''} ${test.detail ?? ''}`);
  }
  const { active } = await line('channel/webhook/endpoint');
  console.log(`✓ webhook ผ่าน\n\nเพิ่มเพื่อนเพื่อลองใช้: https://line.me/R/ti/p/${encodeURIComponent(bot.basicId)}`);
  if (!active) console.log('! เหลืออีกขั้น: เปิด "Use webhook" ใน LINE Developers Console > แท็บ Messaging API');
}
