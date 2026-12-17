import { haversineKmClient } from './humanize';

export interface SimulatedAftershock {
  id: string;
  index: number;
  hoursAfterMainshock: number;
  mag: number;
  lat: number;
  lon: number;
  distFromMainKm: number;
  distToUserKm: number;
}

export interface AftershockSimParams {
  mainLat: number;
  mainLon: number;
  mainMag: number;
  aftershockZoneKm: number;
  expectedCount24hM4: number;
  userLat: number;
  userLon: number;
  bValue?: number;
  pValue?: number;
  cDays?: number;
  horizonHours?: number;
  seed?: number;
}

/** Deterministic Mulberry32 PRNG for reproducible tests & clean UI resets. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sample arrival time in hours from a Modified Omori-Utsu distribution over (0, horizonHours]. */
function sampleOmoriHours(u: number, p: number, cDays: number, horizonDays: number): number {
  const clampedU = Math.min(0.9999, Math.max(0.0001, u));
  let tDays: number;
  if (Math.abs(p - 1) < 1e-4) {
    tDays = cDays * (Math.pow(1 + horizonDays / cDays, clampedU) - 1);
  } else {
    const q = 1 - p;
    const endTerm = Math.pow(horizonDays + cDays, q);
    const startTerm = Math.pow(cDays, q);
    tDays = Math.pow(startTerm + clampedU * (endTerm - startTerm), 1 / q) - cDays;
  }
  return Math.max(0.02, Math.min(horizonDays * 24, tDays * 24));
}

/** Move (lat, lon) by (distanceKm, bearingRad) using planar local approximation. */
function offsetLatLon(lat: number, lon: number, distanceKm: number, bearingRad: number): [number, number] {
  const dLat = (distanceKm * Math.cos(bearingRad)) / 111.32;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const dLon = (distanceKm * Math.sin(bearingRad)) / (111.32 * cosLat);
  return [Number((lat + dLat).toFixed(4)), Number((lon + dLon).toFixed(4))];
}

/**
 * Generate a synthetic post-mainshock aftershock sequence inside the Wells-Coppersmith zone
 * following Modified Omori-Utsu arrival times and Gutenberg-Richter magnitudes.
 * Strictly for educational/drill simulation — never a forecast of exact times or locations.
 */
export function generateSyntheticAftershocks(params: AftershockSimParams): SimulatedAftershock[] {
  const {
    mainLat,
    mainLon,
    mainMag,
    aftershockZoneKm,
    expectedCount24hM4,
    userLat,
    userLon,
    bValue = 0.95,
    pValue = 1.0,
    cDays = 0.04,
    horizonHours = 48,
    seed = Date.now(),
  } = params;

  const rng = mulberry32(seed);
  // Scale expected M>=3.5 count in 48h from M>=4.0 24h expected count (GR 10^(0.5*b) * ~1.35 for 48h)
  const baseExpected = Math.max(3, expectedCount24hM4 * Math.pow(10, 0.5 * bValue) * 1.35);
  // Bounded practical count for interactive visualization (4 to 18 events)
  const targetCount = Math.max(4, Math.min(18, Math.round(baseExpected * (0.75 + 0.5 * rng()))));

  const minMag = 3.5;
  const maxMag = Math.max(minMag + 0.3, mainMag - 0.3);
  const horizonDays = horizonHours / 24;
  const maxRadiusKm = Math.max(12, aftershockZoneKm);

  const raw: Array<{ hours: number; mag: number; lat: number; lon: number; distMain: number }> = [];
  for (let i = 0; i < targetCount; i++) {
    const hours = Number(sampleOmoriHours(rng(), pValue, cDays, horizonDays).toFixed(2));
    // Truncated Gutenberg-Richter magnitude sampling
    const uMag = rng();
    const expSpan = 1 - Math.pow(10, -bValue * (maxMag - minMag));
    const magRaw = minMag - Math.log10(1 - uMag * expSpan) / bValue;
    const mag = Number(Math.min(maxMag, Math.max(minMag, magRaw)).toFixed(1));

    // Radial concentration near epicenter (r = R * u^0.75) inside aftershock zone
    const distMain = Number((maxRadiusKm * Math.pow(rng(), 0.75)).toFixed(1));
    const bearing = rng() * Math.PI * 2;
    const [lat, lon] = offsetLatLon(mainLat, mainLon, distMain, bearing);
    raw.push({ hours, mag, lat, lon, distMain });
  }

  raw.sort((a, b) => a.hours - b.hours);

  return raw.map((item, idx) => ({
    id: `sim_as_${idx + 1}`,
    index: idx + 1,
    hoursAfterMainshock: item.hours,
    mag: item.mag,
    lat: item.lat,
    lon: item.lon,
    distFromMainKm: item.distMain,
    distToUserKm: Number(haversineKmClient(item.lat, item.lon, userLat, userLon).toFixed(1)),
  }));
}
