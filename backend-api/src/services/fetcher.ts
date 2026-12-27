import type { RawQuakeEvent } from '../types';

export const ASEAN_BBOX = {
  minLat: -11.0,
  maxLat: 29.0,
  minLon: 92.0,
  maxLon: 141.0,
} as const;

const USGS_FEED_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';
const EMSC_FEED_URL =
  'https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=120&minlat=-11&maxlat=29&minlon=92&maxlon=141&minmag=2.0';
const TMD_RSS_URL = 'https://earthquake.tmd.go.th/feed/rss_tmd.xml';

const FETCH_TIMEOUT_MS = 8000;

export function inAseanBbox(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= ASEAN_BBOX.minLat &&
    lat <= ASEAN_BBOX.maxLat &&
    lon >= ASEAN_BBOX.minLon &&
    lon <= ASEAN_BBOX.maxLon
  );
}

const ASEAN_MEMBER_NAME_RE =
  /\b(THAILAND|INDONESIA|PHILIPPINES|MYANMAR|BURMA|MALAYSIA|VIETNAM|LAOS|CAMBODIA|BRUNEI|SINGAPORE|TIMOR[- ]?LESTE|EAST TIMOR)\b|ไทย|อินโดนีเซีย|ฟิลิปปินส์|เมียนมา|พม่า|มาเลเซีย|เวียดนาม|ลาว|กัมพูชา|บรูไน|สิงคโปร์|ติมอร์/i;

const NON_ASEAN_PLACE_RE =
  /\b(INDIA|ASSAM|ARUNACHAL|MANIPUR|MIZORAM|MEGHALAYA|NAGALAND|TRIPURA|ANDAMAN|NICOBAR|TAIWAN|JAPAN|RYUKYU|OKINAWA|KYUSHU|BONIN|IZU|PAPUA NEW GUINEA|NEW BRITAIN|BOUGAINVILLE|NEW IRELAND|BISMARCK|BANGLADESH|BHUTAN|NEPAL|AUSTRALIA|PALAU|MARIANA|GUAM|MICRONESIA|SOLOMON|CHINA|YUNNAN|SICHUAN|TIBET|XIZANG|GUANGXI|GUANGDONG|HAINAN|QINGHAI|GUIZHOU|HONG KONG|MACAU)\b|อินเดีย|อันดามัน|ไต้หวัน|ญี่ปุ่น|ปาปัวนิวกินี|ประเทศจีน|ยูนนาน|เสฉวน|บังกลาเทศ|ออสเตรเลีย/i;

export function isInAseanRegion(lat: number, lon: number, place?: string): boolean {
  if (!inAseanBbox(lat, lon)) return false;

  const text = (place ?? '').trim();
  if (text && NON_ASEAN_PLACE_RE.test(text) && !ASEAN_MEMBER_NAME_RE.test(text)) {
    return false;
  }

  // Geographic trim for non-ASEAN corners inside ASEAN_BBOX
  if (lat > 28.5) return false;
  if (lat > 23.5 && lon > 105.5) return false; // Southern China / Taiwan / Japan
  if (lat > 21.5 && lon > 119.0) return false; // Taiwan / Ryukyu north of Luzon
  if (lat > 21.5 && lon < 95.0) return false;  // Northeast India / Bangladesh
  if (lat >= 6.0 && lat <= 14.5 && lon < 94.5) return false; // Andaman & Nicobar Islands (India)

  return true;
}

interface UsgsFeature {
  id?: string;
  properties?: {
    mag?: number | null;
    magType?: string | null;
    place?: string | null;
    time?: number | null;
    updated?: number | null;
    url?: string | null;
  };
  geometry?: {
    coordinates?: number[];
  };
}

export function parseUsgsGeoJson(payload: { features?: UsgsFeature[] }): RawQuakeEvent[] {
  const out: RawQuakeEvent[] = [];
  for (const feat of payload.features ?? []) {
    const coords = feat.geometry?.coordinates;
    const props = feat.properties;
    if (!coords || coords.length < 2 || !props) continue;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    const depth = Math.max(0, Number(coords[2] ?? 10));
    const mag = Number(props.mag);
    const timeMs = Number(props.time);
    const place = String(props.place || 'ASEAN Region');
    if (!Number.isFinite(mag) || !Number.isFinite(timeMs) || !isInAseanRegion(lat, lon, place)) continue;

    out.push({
      id: `usgs_${feat.id ?? `${timeMs}_${lat.toFixed(2)}`}`,
      source: 'USGS',
      mag,
      magType: String(props.magType || 'unknown'),
      lat,
      lon,
      depth: Number.isFinite(depth) ? depth : 10,
      place,
      timeMs,
      sourceUpdatedMs: props.updated ?? undefined,
      updatedMs: Number.isFinite(Number(props.updated)) ? Number(props.updated) : Date.now(),
      detailUrl: props.url ?? undefined,
    });
  }
  return out;
}

interface EmscFeature {
  id?: string;
  properties?: {
    unid?: string;
    mag?: number | null;
    magtype?: string | null;
    flynn_region?: string | null;
    time?: string | null;
    lastupdate?: string | null;
    depth?: number | null;
  };
  geometry?: {
    coordinates?: number[];
  };
}

export function parseEmscGeoJson(payload: { features?: EmscFeature[] }): RawQuakeEvent[] {
  const out: RawQuakeEvent[] = [];
  for (const feat of payload.features ?? []) {
    const coords = feat.geometry?.coordinates;
    const props = feat.properties;
    if (!coords || coords.length < 2 || !props || !props.time) continue;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    const depth = Math.max(0, Math.abs(Number(props.depth ?? coords[2] ?? 10)));
    const mag = Number(props.mag);
    const timeMs = Date.parse(props.time);
    const place = String(props.flynn_region || 'ASEAN Region');
    if (!Number.isFinite(mag) || !Number.isFinite(timeMs) || !isInAseanRegion(lat, lon, place)) continue;

    const updatedMs = props.lastupdate ? Date.parse(props.lastupdate) : Date.now();
    const unid = feat.id ?? props.unid ?? `${timeMs}_${lat.toFixed(2)}`;
    out.push({
      id: `emsc_${unid}`,
      source: 'EMSC',
      mag,
      magType: String(props.magtype || 'unknown'),
      lat,
      lon,
      depth: Number.isFinite(depth) ? depth : 10,
      place,
      timeMs,
      sourceUpdatedMs: props.lastupdate && Number.isFinite(updatedMs) ? updatedMs : undefined,
      updatedMs: Number.isFinite(updatedMs) ? updatedMs : Date.now(),
      detailUrl: `https://www.emsc-csem.org/Earthquake_information/earthquake.php?id=${encodeURIComponent(String(unid))}`,
    });
  }
  return out;
}

function extractXmlTag(block: string, tagName: string): string | null {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}[^>]*>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = block.match(re);
  if (!match) return null;
  return match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
}

export function parseTmdRssXml(xml: string): RawQuakeEvent[] {
  const out: RawQuakeEvent[] = [];
  const items = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) ?? [];

  for (const item of items) {
    const title = extractXmlTag(item, 'title') ?? 'Thailand/Region Earthquake';
    const link = extractXmlTag(item, 'link') ?? undefined;
    const desc = extractXmlTag(item, 'description') ?? '';
    const pubDate = extractXmlTag(item, 'pubDate');
    const tmdTime = extractXmlTag(item, 'tmd:time');

    const latRaw =
      extractXmlTag(item, 'geo:lat') ??
      desc.match(/(?:lat(?:itude)?|ละติจูด)\s*[:=]?\s*(-?\d+(?:\.\d+)?)/i)?.[1];
    const lonRaw =
      extractXmlTag(item, 'geo:long') ??
      desc.match(/(?:lon(?:gitude)?|ลองจิจูด)\s*[:=]?\s*(-?\d+(?:\.\d+)?)/i)?.[1];
    const magRaw =
      extractXmlTag(item, 'tmd:magnitude') ??
      title.match(/(?:M|ขนาด)\s*[:=]?\s*(\d+(?:\.\d+)?)/i)?.[1] ??
      desc.match(/(?:magnitude|ขนาด)\s*[:=]?\s*(\d+(?:\.\d+)?)/i)?.[1];
    const depthRaw =
      extractXmlTag(item, 'tmd:depth') ??
      desc.match(/(?:depth|ความลึก)\s*[:=]?\s*(\d+(?:\.\d+)?)/i)?.[1];

    const lat = Number(latRaw);
    const lon = Number(lonRaw);
    const mag = Number(magRaw);
    const depth = Number.isFinite(Number(depthRaw)) ? Math.max(0, Number(depthRaw)) : 10;

    let timeMs = NaN;
    if (tmdTime) {
      // TMD emits "YYYY-MM-DD HH:mm:ss UTC" or ISO format
      const normalized = tmdTime
        .trim()
        .replace(/^(\d{4}-\d{2}-\d{2})\s+/, '$1T')
        .replace(/\s*UTC$/i, 'Z');
      timeMs = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(normalized) ? normalized : `${normalized}Z`);
    }
    if (!Number.isFinite(timeMs) && pubDate) {
      timeMs = Date.parse(pubDate);
    }

    const cleanPlace = title.replace(/\s*\(M\s*\d+(?:\.\d+)?\)\s*/i, '').trim() || 'Thailand Region';
    if (!Number.isFinite(mag) || !Number.isFinite(timeMs) || !isInAseanRegion(lat, lon, cleanPlace)) {
      continue;
    }

    out.push({
      id: `tmd_${timeMs}_${lat.toFixed(3)}_${lon.toFixed(3)}`,
      source: 'TMD',
      mag,
      magType: 'ML',
      lat,
      lon,
      depth,
      place: cleanPlace,
      timeMs,
      publishedMs: pubDate && Number.isFinite(Date.parse(pubDate)) ? Date.parse(pubDate) : undefined,
      updatedMs: Date.now(),
      detailUrl: link,
    });
  }
  return out;
}

export interface FetchAllResult {
  completed: Record<'usgs' | 'emsc' | 'tmd', number>;
  events: RawQuakeEvent[];
  counts: { usgs: number; emsc: number; tmd: number };
  errors: Record<string, string>;
}

async function fetchTextWithTimeout(url: string, accept: string): Promise<string> {
  const resp = await fetch(url, {
    headers: {
      Accept: accept,
      'User-Agent': 'ASEAN-Aftershock-AIoT/1.0 (+https://github.com/Anuphap2/AIoT-AfterShock-1)',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} from ${url}`);
  }
  return resp.text();
}

export async function fetchAllFeeds(): Promise<FetchAllResult> {
  const errors: Record<string, string> = {};
  const counts = { usgs: 0, emsc: 0, tmd: 0 };
  const events: RawQuakeEvent[] = [];

  const completed = { usgs: 0, emsc: 0, tmd: 0 };
  const timed = (source: keyof typeof completed, url: string, accept: string) =>
    fetchTextWithTimeout(url, accept).finally(() => { completed[source] = Date.now(); });

  const [usgsRes, emscRes, tmdRes] = await Promise.allSettled([
    timed('usgs', USGS_FEED_URL, 'application/json'),
    timed('emsc', EMSC_FEED_URL, 'application/json'),
    timed('tmd', TMD_RSS_URL, 'application/xml, text/xml'),
  ]);

  if (usgsRes.status === 'fulfilled') {
    try {
      const parsed = parseUsgsGeoJson(JSON.parse(usgsRes.value));
      counts.usgs = parsed.length;
      events.push(...parsed);
    } catch (err) {
      errors.usgs = err instanceof Error ? err.message : String(err);
    }
  } else {
    errors.usgs = usgsRes.reason instanceof Error ? usgsRes.reason.message : String(usgsRes.reason);
  }

  if (emscRes.status === 'fulfilled') {
    try {
      if (emscRes.value.trim()) {
        const parsed = parseEmscGeoJson(JSON.parse(emscRes.value));
        counts.emsc = parsed.length;
        events.push(...parsed);
      }
    } catch (err) {
      errors.emsc = err instanceof Error ? err.message : String(err);
    }
  } else {
    errors.emsc = emscRes.reason instanceof Error ? emscRes.reason.message : String(emscRes.reason);
  }

  if (tmdRes.status === 'fulfilled') {
    try {
      const parsed = parseTmdRssXml(tmdRes.value);
      counts.tmd = parsed.length;
      events.push(...parsed);
    } catch (err) {
      errors.tmd = err instanceof Error ? err.message : String(err);
    }
  } else {
    errors.tmd = tmdRes.reason instanceof Error ? tmdRes.reason.message : String(tmdRes.reason);
  }

  return { events, counts, errors, completed };
}
