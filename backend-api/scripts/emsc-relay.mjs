/**
 * Optional: shorten the wait for new events by up to one cron interval (~60 s).
 *
 * Listens to EMSC's public WebSocket and asks the Worker to fetch its feeds at once.
 * Run it on any always-on machine with Node 22+; the Worker's one-minute cron stays the fallback.
 *   API_URL=https://<worker-host> node scripts/emsc-relay.mjs
 *
 * Not a Durable Object on purpose: outbound WebSockets cannot hibernate, and a permanent
 * connection would use about 11,000 of the free plan's 13,000 GB-s per day.
 */
const FEED = 'wss://www.seismicportal.eu/standing_order/websocket';
const api = process.env.API_URL?.replace(/\/$/, '');
if (!api) throw new Error('Set API_URL to the Worker address');

const SILENCE_MS = 6 * 3_600_000; // a dead socket can look open; reconnect if nothing arrives
const RETRY_MS = 30_000; // feeds may list the event slightly after the push
let backoff = 1000;
let running = false;
let again = false;

const relevant = ({ mag, lat, lon }) => mag >= 3.5 && lat >= -11 && lat <= 29 && lon >= 92 && lon <= 141;

async function sync() {
  if (running) { again = true; return; }
  running = true;
  try {
    const res = await fetch(`${api}/api/sync`, { method: 'POST', signal: AbortSignal.timeout(30_000) });
    const body = await res.json().catch(() => ({}));
    console.log(new Date().toISOString(), 'sync', res.status, 'inserted', body.inserted ?? '-');
  } catch (err) {
    console.error('sync failed:', err.message);
  } finally {
    running = false;
    if (again) { again = false; void sync(); }
  }
}

function connect() {
  const ws = new WebSocket(FEED);
  let quiet = setTimeout(() => ws.close(), SILENCE_MS);
  ws.onopen = () => { backoff = 1000; console.log('connected to EMSC'); };
  ws.onmessage = ({ data }) => {
    clearTimeout(quiet);
    quiet = setTimeout(() => ws.close(), SILENCE_MS);
    try {
      const { action, data: feature } = JSON.parse(data);
      const p = feature?.properties;
      if (!p || !relevant(p)) return;
      const lag = Math.round((Date.now() - Date.parse(p.time)) / 1000);
      console.log(new Date().toISOString(), action, `M${p.mag}`, p.flynn_region, `${lag}s after origin`);
      void sync();
      setTimeout(sync, RETRY_MS);
    } catch (err) {
      console.error('ignored message:', err.message);
    }
  };
  ws.onclose = () => {
    clearTimeout(quiet);
    setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 60_000);
  };
}

connect();
