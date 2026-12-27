// Makes a free VAPID key pair for web push and saves it in .dev.vars, which wrangler reads and Git ignores.
// Keeps keys that are already there: new keys would silently cut off every browser that subscribed with the old ones.
// `npm run push:keys -- --remote` also stores the same three values on the deployed Worker.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { generateVAPIDKeys } from 'web-push';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = `${root}/.dev.vars`;
const NAMES = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'];
const DEFAULT_SUBJECT = 'https://asean-aftershock-web.syncspace-api.workers.dev';

const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
let env = parseEnv(text);
if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
  console.log('✓ มีกุญแจใน backend-api/.dev.vars อยู่แล้ว ใช้ชุดเดิม');
} else if (NAMES.some((name) => name in env)) {
  console.error('✗ .dev.vars มีค่า VAPID ไม่ครบ ลบบรรทัด VAPID_ ออกก่อน แล้วรันใหม่');
  process.exit(1);
} else {
  const keys = generateVAPIDKeys();
  appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}VAPID_PUBLIC_KEY=${keys.publicKey}\nVAPID_PRIVATE_KEY=${keys.privateKey}\nVAPID_SUBJECT=${DEFAULT_SUBJECT}\n`);
  env = parseEnv(readFileSync(file, 'utf8'));
  console.log('✓ สร้างกุญแจใหม่ไว้ใน backend-api/.dev.vars แล้ว (ไฟล์นี้ไม่ขึ้น Git ห้ามส่งให้ใคร)');
}
console.log(`  กุญแจสาธารณะ: ${env.VAPID_PUBLIC_KEY}`);

if (process.argv.includes('--remote')) {
  const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
  const res = spawnSync(process.execPath, [wrangler, 'secret', 'bulk'], {
    cwd: root, stdio: ['pipe', 'inherit', 'inherit'],
    input: JSON.stringify({ VAPID_SUBJECT: DEFAULT_SUBJECT, ...Object.fromEntries(NAMES.filter((n) => env[n]).map((n) => [n, env[n]])) }),
  });
  if (res.status !== 0) {
    console.error('✗ เก็บขึ้น Cloudflare ไม่สำเร็จ (ถ้ายังไม่ได้ล็อกอิน: npx wrangler login)');
    process.exitCode = 1;
  }
}
