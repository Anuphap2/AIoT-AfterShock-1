import ak135Table from '../model/travel_time_ak135.json';
import type {
  AftershockTimingEstimate,
  DecayPoint,
  RJParams,
  RiskRadii,
  SiteImpact,
  TectonicRegime,
  WindowForecast,
} from '../types';

const EARTH_RADIUS_KM = 6371.0;

/** Assumed preliminary-solution errors used only to show an honest arrival-time range. */
const LOCATION_ERROR_KM = 15;
const DEPTH_ERROR_KM = 10;
const VELOCITY_ERROR = 0.03;
/** Above this magnitude a point source understates shaking for sites near the rupture. */
export const EXTENDED_SOURCE_MAG = 6.5;

export const DEFAULT_RJ_PARAMS: Record<TectonicRegime, RJParams> = {
  crustal: { a: -1.67, b: 0.91, p: 1.08, c: 0.05, sigma_a: 0.45 },
  subduction: { a: -2.15, b: 1.0, p: 0.81, c: 0.018, sigma_a: 0.45 },
};

export interface Vs30GridData {
  latMin: number;
  latMax: number;
  lonMin: number;
  lonMax: number;
  step: number;
  rows: number;
  cols: number;
  provenance: string;
  bangkokBasinBox: {
    latMin: number;
    latMax: number;
    lonMin: number;
    lonMax: number;
    mmiOffset: number;
  };
  values: number[];
}

export function classifyRegime(lat: number, lon: number, depthKm: number): TectonicRegime {
  if (depthKm > 50) return 'subduction';
  if (lat < 6.0 && (lon < 107.0 || lon > 118.0)) return 'subduction';
  if (lon > 123.0 && lat > 4.0) return 'subduction';
  return 'crustal';
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function hypocentralKm(epicentralKm: number, depthKm: number): number {
  return Math.sqrt(epicentralKm * epicentralKm + depthKm * depthKm);
}

/** Wells & Coppersmith (1994) subsurface rupture length & USGS aftershock zone radius */
export function wellsCoppersmithRadii(mainMag: number): {
  ruptureLengthKm: number;
  aftershockZoneKm: number;
} {
  const ruptureLengthKm = 10 ** (-2.44 + 0.59 * mainMag);
  const aftershockZoneKm = Math.max(15, 1.5 * ruptureLengthKm);
  return {
    ruptureLengthKm: Number(ruptureLengthKm.toFixed(1)),
    aftershockZoneKm: Number(aftershockZoneKm.toFixed(1)),
  };
}

/** Gutenberg-Richter radiated seismic energy in Joules */
export function seismicEnergyJoules(mag: number): number {
  return 10 ** (1.5 * mag + 4.8);
}

/** Reasenberg-Jones (1989) instantaneous rate lambda(t, M >= Mc) in events/day */
export function rjRatePerDay(
  mainMag: number,
  minMag: number,
  tDays: number,
  params: RJParams
): number {
  const k = 10 ** (params.a + params.b * (mainMag - minMag));
  return k * Math.pow(Math.max(0, tDays) + params.c, -params.p);
}

/**
 * Reasenberg-Jones (1989) closed-form expected count N(T1, T2; M >= Mc).
 * Continuous across p = 1 boundary.
 */
export function rjExpectedCount(
  mainMag: number,
  minMag: number,
  t1Days: number,
  t2Days: number,
  params: RJParams
): number {
  if (t2Days <= t1Days) return 0;
  const k = 10 ** (params.a + params.b * (mainMag - minMag));
  const { p, c } = params;
  let integral: number;
  if (Math.abs(p - 1.0) < 1e-6) {
    integral = Math.log((t2Days + c) / (t1Days + c));
  } else {
    integral = (Math.pow(t2Days + c, 1 - p) - Math.pow(t1Days + c, 1 - p)) / (1 - p);
  }
  return Math.max(0, k * integral);
}

/** Non-homogeneous Poisson probability of >= 1 event */
export function poissonAtLeastOne(expectedN: number): number {
  return 1 - Math.exp(-Math.max(0, expectedN));
}

/**
 * Bayesian adaptive updating for productivity parameter `a` on grid [-3.5, 0.0] (step 0.05).
 * Returns posterior mean and 90% credible interval.
 */
export function bayesianUpdateA(
  mainMag: number,
  mcCat: number,
  obsWindowDays: number,
  observedCount: number,
  prior: RJParams
): { posteriorA: number; credibleInterval90: [number, number] } {
  if (obsWindowDays <= 0 || observedCount < 0) {
    return {
      posteriorA: prior.a,
      credibleInterval90: [
        Number((prior.a - 1.645 * prior.sigma_a).toFixed(3)),
        Number((prior.a + 1.645 * prior.sigma_a).toFixed(3)),
      ],
    };
  }

  const grid: number[] = [];
  for (let a = -3.5; a <= 0.0001; a += 0.05) {
    grid.push(Number(a.toFixed(2)));
  }

  const { b, p, c, sigma_a } = prior;
  const timeInt =
    Math.abs(p - 1.0) < 1e-6
      ? Math.log((obsWindowDays + c) / c)
      : (Math.pow(obsWindowDays + c, 1 - p) - Math.pow(c, 1 - p)) / (1 - p);

  const logPosts = new Float64Array(grid.length);
  let maxLog = -Infinity;

  for (let i = 0; i < grid.length; i++) {
    const aVal = grid[i];
    const lam = Math.max(1e-12, 10 ** (aVal + b * (mainMag - mcCat)) * Math.max(1e-9, timeInt));
    const logLike = observedCount * Math.log(lam) - lam;
    const logPrior = -0.5 * ((aVal - prior.a) / sigma_a) ** 2;
    const lp = logLike + logPrior;
    logPosts[i] = lp;
    if (lp > maxLog) maxLog = lp;
  }

  const weights = new Float64Array(grid.length);
  let sumW = 0;
  for (let i = 0; i < grid.length; i++) {
    const w = Math.exp(logPosts[i] - maxLog);
    weights[i] = w;
    sumW += w;
  }

  let meanA = 0;
  let cdf = 0;
  let q05 = grid[0];
  let q95 = grid[grid.length - 1];
  let got05 = false;
  let got95 = false;

  for (let i = 0; i < grid.length; i++) {
    const pNorm = weights[i] / sumW;
    meanA += grid[i] * pNorm;
    cdf += pNorm;
    if (!got05 && cdf >= 0.05) {
      q05 = grid[i];
      got05 = true;
    }
    if (!got95 && cdf >= 0.95) {
      q95 = grid[i];
      got95 = true;
    }
  }

  return {
    posteriorA: meanA,
    credibleInterval90: [Number(q05.toFixed(3)), Number(q95.toFixed(3))],
  };
}

/**
 * Closed-form inverse Omori-Utsu integral: hours from startDay until cumulative
 * expected count reaches ln(2) (50% median waiting time for >= 1 event of M >= minMag).
 * Returns null if 50% threshold is not reached within 30 days (720h).
 */
export function medianWaitingHoursOmori(
  mainMag: number,
  minMag: number,
  startDay: number,
  params: RJParams
): number | null {
  const t1 = Math.max(0, startDay);
  const targetN = Math.LN2;
  const k = 10 ** (params.a + params.b * (mainMag - minMag));
  if (k <= 0) return null;

  const { p, c } = params;
  let t2: number;
  if (Math.abs(p - 1.0) < 1e-6) {
    const ratio = Math.exp(targetN / k);
    t2 = (t1 + c) * ratio - c;
  } else {
    const base = Math.pow(t1 + c, 1 - p);
    const rhs = base + ((1 - p) * targetN) / k;
    if (rhs <= 0) return null;
    t2 = Math.pow(rhs, 1 / (1 - p)) - c;
  }

  const deltaHours = (t2 - t1) * 24;
  if (!Number.isFinite(deltaHours) || deltaHours < 0 || deltaHours > 720) {
    return null;
  }
  return Number(Math.max(0.05, deltaHours).toFixed(2));
}

export function computeAftershockTiming(args: {
  mainMag: number;
  startDay: number;
  posteriorParams: RJParams;
  epicentralDistKm: number;
  depthKm: number;
  aftershockZoneKm: number;
  vpKmPerSec: number;
  vsKmPerSec: number;
  travelTimeModel?: 'ak135-1d' | 'homogeneous';
}): AftershockTimingEstimate {
  const {
    mainMag,
    startDay,
    posteriorParams,
    epicentralDistKm,
    depthKm,
    aftershockZoneKm,
    vpKmPerSec,
    vsKmPerSec,
    travelTimeModel,
  } = args;

  const medianWaitHoursM4 = medianWaitingHoursOmori(mainMag, 4.0, startDay, posteriorParams);
  const medianWaitHoursM3 = medianWaitingHoursOmori(mainMag, 3.0, startDay, posteriorParams);

  const elapsedHours = startDay * 24;
  let peakRiskWindowLabel = '1–6 ชั่วโมงแรกหลัง Mainshock (อัตราเกิดสูงสุด)';
  if (elapsedHours >= 24) {
    peakRiskWindowLabel = 'ช่วงเฝ้าระวังต่อเนื่อง (อัตราเกิดลดลงแบบ Power-Law)';
  } else if (elapsedHours >= 6) {
    peakRiskWindowLabel = '6–24 ชั่วโมงแรกหลัง Mainshock (ยังอยู่ในช่วงเฝ้าระวังสูง)';
  }

  // Conditional travel time if an aftershock occurs anywhere inside the Wells-Coppersmith zone
  const minEpiDistKm = Math.max(0, epicentralDistKm - aftershockZoneKm);
  const maxEpiDistKm = epicentralDistKm + aftershockZoneKm;
  let minPSec: number;
  let maxPSec: number;
  let minSSec: number;
  let maxSSec: number;
  if (travelTimeModel === 'ak135-1d') {
    const nearTt = lookupAk135TravelTime(minEpiDistKm, depthKm);
    const farTt = lookupAk135TravelTime(maxEpiDistKm, depthKm);
    minPSec = nearTt.pWaveSec;
    maxPSec = farTt.pWaveSec;
    minSSec = nearTt.sWaveSec;
    maxSSec = farTt.sWaveSec;
  } else {
    const minHyp = hypocentralKm(minEpiDistKm, depthKm);
    const farHyp = hypocentralKm(maxEpiDistKm, depthKm);
    minPSec = minHyp / vpKmPerSec;
    maxPSec = farHyp / vpKmPerSec;
    minSSec = minHyp / vsKmPerSec;
    maxSSec = farHyp / vsKmPerSec;
  }

  return {
    peakRiskWindowLabel,
    medianWaitHoursM4,
    medianWaitHoursM3,
    conditionalWaveArrival: {
      minEpiDistKm: Number(minEpiDistKm.toFixed(1)),
      maxEpiDistKm: Number(maxEpiDistKm.toFixed(1)),
      minPSec: Number(minPSec.toFixed(1)),
      maxPSec: Number(maxPSec.toFixed(1)),
      minSSec: Number(minSSec.toFixed(1)),
      maxSSec: Number(maxSSec.toFixed(1)),
    },
    scientificNote:
      'ทางธรณีฟิสิกส์ไม่สามารถระบุนาทีที่อาฟเตอร์ช็อกจะเกิดล่วงหน้าได้แน่นอน ค่าที่แสดงคือช่วงเวลารอคอยเชิงความน่าจะเป็น (ค่ามัธยฐาน 50% ตามกฎ Omori-Utsu) และเวลาเดินทางคลื่นหากเกิดเหตุในเขตอาฟเตอร์ช็อก',
  };
}

/** Dynamic watch window (days) until rate of target magnitude falls below lambdaSafe (0.05/day) */
export function dynamicWatchWindowDays(
  mainMag: number,
  params: RJParams,
  lambdaSafe = 0.05
): number {
  const mTarget = Math.max(3.5, Math.min(4.0, mainMag - 1.5));
  const k = 10 ** (params.a + params.b * (mainMag - mTarget));
  if (k <= 0) return 0;
  const days = Math.pow(k / lambdaSafe, 1 / params.p) - params.c;
  return Number(Math.max(0, Math.min(365, days)).toFixed(1));
}

export function computeForecastWindows(
  mainMag: number,
  startDay: number,
  params: RJParams
): WindowForecast[] {
  const defs: Array<{ label: WindowForecast['windowLabel']; days: number }> = [
    { label: '24h', days: 1 },
    { label: '72h', days: 3 },
    { label: '7d', days: 7 },
    { label: '30d', days: 30 },
  ];

  return defs.map(({ label, days }) => {
    const t1 = Math.max(0, startDay);
    const t2 = t1 + days;
    const n3 = rjExpectedCount(mainMag, 3.0, t1, t2, params);
    const n4 = rjExpectedCount(mainMag, 4.0, t1, t2, params);
    const n5 = rjExpectedCount(mainMag, 5.0, t1, t2, params);
    const nLarger = rjExpectedCount(mainMag, mainMag, t1, t2, params);

    return {
      windowLabel: label,
      days,
      probabilities: {
        m3: Number(poissonAtLeastOne(n3).toFixed(4)),
        m4: Number(poissonAtLeastOne(n4).toFixed(4)),
        m5: Number(poissonAtLeastOne(n5).toFixed(4)),
        largerThanMainshock: Number(poissonAtLeastOne(nLarger).toFixed(4)),
      },
      expectedCounts: {
        m3: Number(n3.toFixed(2)),
        m4: Number(n4.toFixed(2)),
        m5: Number(n5.toFixed(2)),
      },
    };
  });
}

export function buildDecayCurve(
  mainMag: number,
  priorParams: RJParams,
  posteriorParams: RJParams
): DecayPoint[] {
  const checkpoints = [
    { day: 0.04, label: '1 ชม.' },
    { day: 0.125, label: '3 ชม.' },
    { day: 0.25, label: '6 ชม.' },
    { day: 0.5, label: '12 ชม.' },
    { day: 1, label: '24 ชม.' },
    { day: 2, label: '2 วัน' },
    { day: 3, label: '3 วัน' },
    { day: 5, label: '5 วัน' },
    { day: 7, label: '7 วัน' },
    { day: 14, label: '14 วัน' },
    { day: 30, label: '30 วัน' },
  ];

  return checkpoints.map(({ day, label }) => ({
    day,
    label,
    priorRateM4: Number(rjRatePerDay(mainMag, 4.0, day, priorParams).toFixed(4)),
    posteriorRateM4: Number(rjRatePerDay(mainMag, 4.0, day, posteriorParams).toFixed(4)),
  }));
}

/** O(1) Vs30 lookup + Bangkok Soft-Soil Basin check */
export function lookupVs30AndBasin(
  grid: Vs30GridData,
  lat: number,
  lon: number
): {
  vs30: number;
  siteClass: string;
  inBangkokBasin: boolean;
  siteAmpMmi: number;
  basinOffsetMmi: number;
} {
  const r = Math.min(grid.rows - 1, Math.max(0, Math.floor((lat - grid.latMin) / grid.step)));
  const c = Math.min(grid.cols - 1, Math.max(0, Math.floor((lon - grid.lonMin) / grid.step)));
  const vs30 = grid.values[r * grid.cols + c] ?? 450;

  // Site amplification relative to reference rock (Vs30 = 600 m/s)
  const rawSiteAmp = 0.72 * Math.log10(600 / Math.max(150, vs30));
  const siteAmpMmi = Number(Math.max(-0.25, Math.min(0.65, rawSiteAmp)).toFixed(2));

  const bkk = grid.bangkokBasinBox;
  const inBangkokBasin =
    lat >= bkk.latMin && lat <= bkk.latMax && lon >= bkk.lonMin && lon <= bkk.lonMax;
  const basinOffsetMmi = inBangkokBasin ? bkk.mmiOffset : 0;

  let siteClass = 'NEHRP C (Very Dense Soil / Soft Rock)';
  if (vs30 < 180) siteClass = 'NEHRP E (Soft Clay Soil)';
  else if (vs30 < 360) siteClass = 'NEHRP D (Stiff / Alluvial Soil)';
  else if (vs30 >= 760) siteClass = 'NEHRP B (Bedrock)';

  return { vs30, siteClass, inBangkokBasin, siteAmpMmi, basinOffsetMmi };
}

/** Allen, Wald & Worden (2012) Global Intensity Prediction Equation (MMI) */
export function allen2012Mmi(mainMag: number, rHypKm: number, totalSiteOffsetMmi = 0): number {
  const r = Math.max(0.1, rHypKm);
  const rm = Math.max(0, -0.209 + 2.042 * Math.exp(mainMag - 5));
  const termDist = Math.log(Math.sqrt(r * r + rm * rm));
  const farField = r >= 50 ? 0.078 * Math.log(r / 50) : 0;
  const mmi = 2.085 + 1.428 * mainMag - 1.402 * termDist + farField + totalSiteOffsetMmi;
  return Math.max(1.0, Math.min(12.0, mmi));
}

/** Binary search for ground epicentral radius where Allen (2012) IPE equals targetMmi */
export function solveRiskRadiusKm(
  mainMag: number,
  depthKm: number,
  targetMmi: number,
  siteOffsetMmi = 0
): number {
  const epicenterMmi = allen2012Mmi(mainMag, Math.max(0.1, depthKm), siteOffsetMmi);
  if (epicenterMmi < targetMmi) return 0;

  let lo = Math.max(0.1, depthKm);
  let hi = 3500;
  if (allen2012Mmi(mainMag, hi, siteOffsetMmi) >= targetMmi) {
    return Number(Math.sqrt(Math.max(0, hi * hi - depthKm * depthKm)).toFixed(1));
  }

  for (let iter = 0; iter < 42; iter++) {
    const mid = 0.5 * (lo + hi);
    if (allen2012Mmi(mainMag, mid, siteOffsetMmi) >= targetMmi) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const rHyp = 0.5 * (lo + hi);
  if (rHyp <= depthKm) return 0;
  return Number(Math.sqrt(rHyp * rHyp - depthKm * depthKm).toFixed(1));
}

export function computeRiskRadii(mainMag: number, depthKm: number, siteOffsetMmi = 0): RiskRadii {
  const { ruptureLengthKm, aftershockZoneKm } = wellsCoppersmithRadii(mainMag);
  return {
    ruptureLengthKm,
    aftershockZoneKm,
    highRiskMmi6Km: solveRiskRadiusKm(mainMag, depthKm, 6.0, siteOffsetMmi),
    moderateRiskMmi45Km: solveRiskRadiusKm(mainMag, depthKm, 4.5, siteOffsetMmi),
    feltMmi3Km: solveRiskRadiusKm(mainMag, depthKm, 3.0, siteOffsetMmi),
  };
}

export function mmiToRoman(mmi: number): string {
  const rounded = Math.max(1, Math.min(12, Math.round(mmi)));
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  return romans[rounded - 1];
}

function bracketIndex(grid: number[], value: number): [number, number, number] {
  const clamped = Math.max(grid[0], Math.min(grid[grid.length - 1], value));
  let lo = 0;
  let hi = grid.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (grid[mid] <= clamped) lo = mid;
    else hi = mid;
  }
  const span = grid[hi] - grid[lo];
  const frac = span > 0 ? (clamped - grid[lo]) / span : 0;
  return [lo, hi, frac];
}

/**
 * Bilinear O(log N) lookup into the bundled 1D AK135 first-arrival table
 * (0-6,000 km epicentral distance, 0-700 km focal depth; velocity layers down to 2,200 km).
 * Beyond 6,000 km it scales linearly using the far-field AK135 apparent slowness.
 */
export function lookupAk135TravelTime(
  epicentralDistKm: number,
  depthKm: number
): { pWaveSec: number; sWaveSec: number } {
  const distGrid = ak135Table.distGridKm;
  const depthGrid = ak135Table.depthGridKm;
  const maxDist = distGrid[distGrid.length - 1];
  const d = Math.max(0, epicentralDistKm);
  const z = Math.max(0, depthKm);

  const [zr0, zr1, zf] = bracketIndex(depthGrid, z);
  const sampleAt = (table: number[][], distKm: number): number => {
    const [dc0, dc1, df] = bracketIndex(distGrid, distKm);
    const top = table[zr0][dc0] * (1 - df) + table[zr0][dc1] * df;
    const bot = table[zr1][dc0] * (1 - df) + table[zr1][dc1] * df;
    return top * (1 - zf) + bot * zf;
  };

  let pSec = sampleAt(ak135Table.pSeconds, d);
  let sSec = sampleAt(ak135Table.sSeconds, d);

  if (d > maxDist) {
    const prevDist = distGrid[distGrid.length - 2];
    const extraKm = d - maxDist;
    const pSlope = (pSec - sampleAt(ak135Table.pSeconds, prevDist)) / (maxDist - prevDist);
    const sSlope = (sSec - sampleAt(ak135Table.sSeconds, prevDist)) / (maxDist - prevDist);
    pSec += extraKm * pSlope;
    sSec += extraKm * sSlope;
  }

  return {
    pWaveSec: Math.max(0, pSec),
    sWaveSec: Math.max(pSec, sSec),
  };
}

export function computeSiteImpact(args: {
  eventLat: number;
  eventLon: number;
  eventDepthKm: number;
  eventMag: number;
  eventTimeMs: number;
  nowMs: number;
  userLat: number;
  userLon: number;
  vs30Grid: Vs30GridData;
  vpKmPerSec?: number;
  vsKmPerSec?: number;
  systemLatencySec?: number;
}): SiteImpact {
  const useCustomVel = args.vpKmPerSec !== undefined && args.vsKmPerSec !== undefined;
  const latency = args.systemLatencySec ?? 5.0;

  const epicentralDistKm = haversineKm(args.eventLat, args.eventLon, args.userLat, args.userLon);
  const hypocentralDistKm = hypocentralKm(epicentralDistKm, args.eventDepthKm);

  const site = lookupVs30AndBasin(args.vs30Grid, args.userLat, args.userLon);
  const totalOffset = site.siteAmpMmi + site.basinOffsetMmi;
  const estimatedMmi = Number(allen2012Mmi(args.eventMag, hypocentralDistKm, totalOffset).toFixed(2));
  const mmiLow = mmiToRoman(Math.max(1, estimatedMmi - 0.5));
  const mmiRoman = mmiToRoman(estimatedMmi);

  let rawP: number;
  let rawS: number;
  let vp: number;
  let vs: number;
  let travelTimeModel: SiteImpact['travelTimeModel'];
  if (useCustomVel) {
    vp = args.vpKmPerSec!;
    vs = args.vsKmPerSec!;
    rawP = hypocentralDistKm / vp;
    rawS = hypocentralDistKm / vs;
    travelTimeModel = 'homogeneous';
  } else {
    const tt = lookupAk135TravelTime(epicentralDistKm, args.eventDepthKm);
    rawP = tt.pWaveSec;
    rawS = tt.sWaveSec;
    vp = rawP > 0.05 ? Number((hypocentralDistKm / rawP).toFixed(2)) : 5.8;
    vs = rawS > 0.05 ? Number((hypocentralDistKm / rawS).toFixed(2)) : 3.46;
    travelTimeModel = 'ak135-1d';
  }

  const pWaveSec = Number(rawP.toFixed(1));
  const sWaveSec = Number(rawS.toFixed(1));
  const sMinusPSec = Number(Math.max(0, sWaveSec - pWaveSec).toFixed(1));
  const elapsedSec = Number(Math.max(0, (args.nowMs - args.eventTimeMs) / 1000).toFixed(1));
  const remainingSSec = Number(Math.max(0, sWaveSec - elapsedSec).toFixed(1));
  const arrivalStatus: SiteImpact['arrivalStatus'] =
    remainingSSec <= 0 ? 'PASSED' : remainingSSec <= latency ? 'TOO_LATE' : 'INCOMING';
  // Still travelling, but it lands before a message can get through.
  const blindZone = arrivalStatus === 'TOO_LATE';
  const physicallyBlind = sWaveSec <= latency;

  const sAt = (distKm: number, depthKm: number): number =>
    useCustomVel ? hypocentralKm(distKm, depthKm) / vs : lookupAk135TravelTime(distKm, depthKm).sWaveSec;
  const nearDist = Math.max(0, epicentralDistKm - LOCATION_ERROR_KM);
  const farDist = epicentralDistKm + LOCATION_ERROR_KM;
  const depths = [Math.max(0, args.eventDepthKm - DEPTH_ERROR_KM), args.eventDepthKm, args.eventDepthKm + DEPTH_ERROR_KM];
  const sWaveRangeSec: [number, number] = [
    Number((Math.min(...depths.map((z) => sAt(nearDist, z))) * (1 - VELOCITY_ERROR)).toFixed(1)),
    Number((Math.max(...depths.map((z) => sAt(farDist, z))) * (1 + VELOCITY_ERROR)).toFixed(1)),
  ];

  // Upper bound for a large event: the rupture may have run its full length towards the site.
  const nearRuptureMmi = args.eventMag >= EXTENDED_SOURCE_MAG
    ? allen2012Mmi(
        args.eventMag,
        hypocentralKm(Math.max(0, epicentralDistKm - wellsCoppersmithRadii(args.eventMag).ruptureLengthKm), args.eventDepthKm),
        totalOffset
      )
    : estimatedMmi;
  const estimatedMmiUpper = Number(Math.max(estimatedMmi, nearRuptureMmi).toFixed(2));

  const mmiHigh = mmiToRoman(Math.min(12, estimatedMmiUpper + 0.5));
  const mmiRangeLabel = mmiLow === mmiHigh ? `MMI ${mmiRoman}` : `MMI ${mmiLow}–${mmiHigh}`;

  let alertLevel: 0 | 1 | 2 | 3 = 0;
  let alertLabel: SiteImpact['alertLabel'] = 'NORMAL';
  if (estimatedMmi >= 6.0) {
    alertLevel = 3;
    alertLabel = 'CRITICAL';
  } else if (estimatedMmi >= 4.5) {
    alertLevel = 2;
    alertLabel = 'ALERT';
  } else if (estimatedMmi >= 3.0) {
    alertLevel = 1;
    alertLabel = 'WATCH';
  }

  return {
    userLat: args.userLat,
    userLon: args.userLon,
    epicentralDistKm: Number(epicentralDistKm.toFixed(1)),
    hypocentralDistKm: Number(hypocentralDistKm.toFixed(1)),
    vs30: site.vs30,
    siteClass: site.siteClass,
    inBangkokBasin: site.inBangkokBasin,
    siteAmpMmi: site.siteAmpMmi,
    basinOffsetMmi: site.basinOffsetMmi,
    estimatedMmi,
    mmiRangeLabel,
    mmiRoman,
    pWaveSec,
    sWaveSec,
    sMinusPSec,
    vpKmPerSec: vp,
    vsKmPerSec: vs,
    travelTimeModel,
    elapsedSec,
    remainingSSec,
    sWaveRangeSec,
    arrivalStatus,
    physicallyBlind,
    estimatedMmiUpper,
    blindZone,
    alertLevel,
    alertLabel,
  };
}
