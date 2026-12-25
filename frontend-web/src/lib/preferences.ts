export interface StoredLocation {
  lat: number;
  lon: number;
  name: string;
}

const LOCATION_KEY = 'asean_location_v1';
/** index.html reads the same key before the first paint. */
const THEME_KEY = 'asean_theme_v1';

export function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode or full storage: the choice lasts until the page closes.
  }
}

export function setFlag(key: string): void {
  write(key, '1');
}

export function parseLocation(raw: string | null): StoredLocation | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as StoredLocation;
    const ok =
      Number.isFinite(v?.lat) && Math.abs(v.lat) <= 90 &&
      Number.isFinite(v?.lon) && Math.abs(v.lon) <= 180 &&
      typeof v?.name === 'string' && v.name.length > 0;
    return ok ? { lat: v.lat, lon: v.lon, name: v.name } : null;
  } catch {
    return null;
  }
}

export function loadLocation(): StoredLocation | null {
  try {
    return parseLocation(window.localStorage.getItem(LOCATION_KEY));
  } catch {
    return null;
  }
}

/** Kept on this device only; requests still send it rounded to about 1 km. */
export function saveLocation(location: StoredLocation): void {
  write(LOCATION_KEY, JSON.stringify(location));
}

export function loadTheme(): 'observatory-light' | 'observatory-dark' {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'observatory-dark' ? 'observatory-dark' : 'observatory-light';
  } catch {
    return 'observatory-light';
  }
}

export function saveTheme(theme: string): void {
  write(THEME_KEY, theme);
}
