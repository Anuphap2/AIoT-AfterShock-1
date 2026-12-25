// Installs the menu under the chat for everyone, then removes older copies of it.
// The picture is rendered from assets/line/richmenu.html.
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const token = parseEnv(file('.env').toString('utf8').replace(/^\uFEFF/, '')).LINE_CHANNEL_ACCESS_TOKEN?.trim();
if (!token) throw new Error('ยังไม่ได้ใส่ LINE_CHANNEL_ACCESS_TOKEN ใน backend-api/.env');

async function line(method, path, body, host = 'api.line.me', type = 'application/json') {
  const res = await fetch(`https://${host}/v2/bot/${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': type } : {}) }, body,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

const NAME = 'quake-main-menu';
const message = (label, text = label) => ({ type: 'message', label, text });
const uri = (label, target) => ({ type: 'uri', label, uri: target });
const actions = [
  message('เช็กตอนนี้'),
  uri('ตั้งตำแหน่ง', 'https://line.me/R/nv/location/'),
  uri('แผนที่สด', 'https://asean-aftershock-web.syncspace-api.workers.dev'),
  message('การแจ้งเตือน'),
  message('ดูตัวอย่าง', 'ตัวอย่างแจ้งเตือน'),
  message('วิธีใช้'),
];
const columns = [[0, 833], [833, 834], [1667, 833]];
const menu = JSON.stringify({
  size: { width: 2500, height: 1686 }, selected: true, name: NAME, chatBarText: 'เมนู',
  areas: actions.map((action, i) => {
    const [x, width] = columns[i % 3];
    return { bounds: { x, y: i < 3 ? 0 : 843, width, height: 843 }, action };
  }),
});

await line('POST', 'richmenu/validate', menu);
const old = (await line('GET', 'richmenu/list')).richmenus.filter((m) => m.name === NAME);
const { richMenuId } = await line('POST', 'richmenu', menu);
await line('POST', `richmenu/${richMenuId}/content`, file('assets/line/richmenu.png'), 'api-data.line.me', 'image/png');
await line('POST', `user/all/richmenu/${richMenuId}`);
for (const m of old) await line('DELETE', `richmenu/${m.richMenuId}`);
console.log('✓ ติดตั้งเมนูแล้ว');
