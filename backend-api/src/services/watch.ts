import model from '../model/primary_model.json';

export type Parent = { minutes: number; mag: number; distanceKm: number };
export type Prior = { daysAgo: number; distanceKm: number; mag: number; depth: number };
export const watchHours = model.minutes.map((minute) => minute / 60);
export const primaryModelName = 'LogReg-55 + Spatial ETAS + b-positive';

const LOG10E = Math.LOG10E;

function integral(t: number): number {
  const { c, decay } = model.temporal;
  return Math.abs(decay - 1) < 1e-6
    ? Math.log1p(t / c)
    : ((t + c) ** (1 - decay) - c ** (1 - decay)) / (1 - decay);
}

/**
 * van der Elst (2021) b-positive estimator with 0.1-bin discrete continuity correction.
 * Expects `mags` sorted chronologically (oldest -> newest).
 */
export function bPositive(mags: number[], dmc = 0.2, minN = 5, prior = 1.0): [number, number] {
  if (mags.length < 2) return [prior, 0];
  let sum = 0;
  let n = 0;
  for (let i = 1; i < mags.length; i++) {
    const dm = mags[i] - mags[i - 1];
    if (dm >= dmc - 1e-9) {
      sum += dm;
      n++;
    }
  }
  if (n < minN) return [prior, n];
  const denom = sum / n - (dmc - 0.05);
  if (denom <= 0.05) return [prior, n];
  const b = Math.min(2.5, Math.max(0.3, LOG10E / denom));
  return [b, n];
}

function predictLogReg(roundIdx: number, x: number[]): number {
  const w = model.weights[roundIdx];
  let z = model.bias[roundIdx];
  for (let i = 0; i < w.length; i++) z += w[i] * x[i];
  if (z > 40) z = 40;
  else if (z < -40) z = -40;
  return 1 / (1 + Math.exp(-z));
}

export function watchForecast(
  features: number[],
  hour: number,
  parents: Parent[],
  prior: Prior[],
  prior250: Prior[] = prior
) {
  const minute = Math.round(hour * 60);
  const idx = model.minutes.indexOf(minute);
  if (idx < 0 || features.length !== 12) throw new Error('Invalid watch inputs');

  const { mu, k, alpha, c, decay } = model.temporal;
  const { D, gamma } = model.kernel;
  const [main, depth] = features;
  const radius = Math.max(15, 1.5 * 10 ** (-2.44 + 0.59 * main));

  let temporalRate = mu;
  let temporalDirect = mu;
  let rate = mu;
  let direct = mu;
  let centered = 0;
  let priorDirect = 0;
  const counts = [0, 0, 0, 0, 0];

  function add(age: number, mag: number, distance: number, history: boolean) {
    const weight = k * 10 ** (alpha * (mag - 4));
    const flux = weight * (age + c) ** (-decay);
    const expected = weight * (integral(age + 1) - integral(age));
    const s = D * Math.exp(gamma * (mag - 4));
    const mass =
      0.5 *
      (1 +
        (radius ** 2 - distance ** 2 - s) /
          Math.sqrt((s + (radius + distance) ** 2) * (s + (radius - distance) ** 2)));
    rate += flux * mass;
    direct += expected * mass;
    centered += (flux * s) / (Math.PI * (distance ** 2 + s) ** 2);
    if (history) priorDirect += expected * mass;
    else {
      temporalRate += flux;
      temporalDirect += expected;
    }
  }

  // Sort chronological ascending (oldest -> newest) for b-positive stability
  const priorAsc = [...prior].sort((a, b) => b.daysAgo - a.daysAgo);
  const prior250Asc = [...prior250].sort((a, b) => b.daysAgo - a.daysAgo);

  let n45 = 0;
  let sumE2y = 0;
  let sumE30d = 0;
  let sumE7d = 0;
  let sumE1d = 0;
  let n1d50 = 0;
  let n7d50 = 0;
  let minDays = 730.0;
  let maxPm = 0.0;
  let nearSameDepth = 0;
  const mags100Asc: number[] = [];
  const mags30dAsc: number[] = [];

  for (const row of priorAsc) {
    if (row.distanceKm <= 25) {
      counts[0]++;
      if (Math.abs(row.depth - depth) <= 20) counts[1]++;
      if (row.daysAgo <= 7) counts[2]++;
    }
    if (row.daysAgo <= 30) counts[3]++;
    if (row.mag < 4.5) counts[4]++;
    add(row.daysAgo + minute / 1440, row.mag, row.distanceKm, true);

    const e = 10 ** (1.5 * row.mag + 4.8);
    sumE2y += e;
    if (row.mag >= 4.5) n45++;
    if (row.daysAgo <= 30) {
      sumE30d += e;
      mags30dAsc.push(row.mag);
    }
    if (row.daysAgo <= 7) {
      sumE7d += e;
      if (row.distanceKm <= 50) n7d50++;
    }
    if (row.daysAgo <= 1) {
      sumE1d += e;
      if (row.distanceKm <= 50) n1d50++;
    }
    if (row.daysAgo < minDays) minDays = row.daysAgo;
    if (row.mag > maxPm) maxPm = row.mag;
    if (row.distanceKm <= 40 && Math.abs(row.depth - depth) <= 25) nearSameDepth++;
    mags100Asc.push(row.mag);
  }

  add(minute / 1440, main, 0, false);

  const seenParents: Parent[] = [];
  for (const p of parents) {
    if (p.minutes > 0 && p.minutes <= minute && p.mag >= 4 && p.distanceKm <= radius) {
      add((minute - p.minutes) / 1440, p.mag, p.distanceKm, false);
      seenParents.push(p);
    }
  }

  // Exact base 27-column design (with original log1p indices)
  const xBase = [
    ...features,
    temporalRate,
    temporalDirect,
    Number(depth === 10),
    Number(depth === 35),
    Math.log1p(Math.max(0, depth - 40)),
    Math.log1p(Math.max(0, depth - 70)),
    ...counts.map(Math.log1p),
    ...[rate, direct, centered, priorDirect].map(Math.log1p),
  ];
  for (const i of model.logs) xBase[i] = Math.log1p(xBase[i]);

  // Exact 14 static physics features (indices 27..40)
  const n40 = priorAsc.length;
  const grRatio = (n45 + 1) / (n40 + 2);
  const e2y = n40 ? Math.log10(sumE2y + 1) : 0;
  const e30d = n40 ? Math.log10(sumE30d + 1) : 0;
  const e7d = n40 ? Math.log10(sumE7d + 1) : 0;
  const e1d = n40 ? Math.log10(sumE1d + 1) : 0;
  const magGap = n40 ? main - maxPm : main - 3.5;
  const isShallow = depth <= 25 ? 1 : 0;
  const magDepthInt = main - 0.015 * Math.min(depth, 200);
  const mainE = 1.5 * main + 4.8;
  const staticExt = [
    Math.log1p(n40),
    grRatio,
    e2y,
    e30d,
    e7d,
    e1d,
    Math.log1p(n1d50),
    Math.log1p(n7d50),
    Math.log1p(minDays),
    magGap,
    Math.log1p(nearSameDepth),
    isShallow,
    magDepthInt,
    e30d - mainE,
  ];

  // Exact 6 dynamic early-aftershock features (indices 41..46) + 2 dynamic b-positive (53..54)
  const [bp100, nBp100] = bPositive(mags100Asc, 0.2, 5, 1.0);
  const [bp30d] = bPositive(mags30dAsc, 0.2, 4, bp100);
  const [bp250, nBp250] = bPositive(
    prior250Asc.map((r) => r.mag),
    0.2,
    5,
    1.0
  );
  const staticBp = [
    bp100,
    bp30d,
    bp30d - bp100,
    bp250,
    Math.log1p(nBp100),
    Math.log1p(nBp250),
  ];

  let dynExt = [0, 0, 0, 0, 0, 0];
  let dynBp = [bp100, 0];
  if (seenParents.length > 0) {
    seenParents.sort((a, b) => a.minutes - b.minutes);
    let sumEAs = 0;
    let maxT = -Infinity;
    let maxM = -Infinity;
    let recentCount = 0;
    let nM45As = 0;
    let nM50As = 0;
    const asMags: number[] = [];
    for (const p of seenParents) {
      sumEAs += 10 ** (1.5 * p.mag + 4.8);
      if (p.minutes > maxT) maxT = p.minutes;
      if (p.mag > maxM) maxM = p.mag;
      if (p.minutes >= minute * 0.5) recentCount++;
      if (p.mag >= 4.5) nM45As++;
      if (p.mag >= 5.0) nM50As++;
      asMags.push(p.mag);
    }
    const eAs = Math.log10(sumEAs + 1);
    const lastGap = minute - maxT;
    const rateRecent = recentCount / Math.max(1, minute * 0.5);
    dynExt = [
      eAs - mainE,
      Math.log1p(lastGap),
      Math.log1p(rateRecent * 60),
      Math.log1p(nM45As),
      Math.log1p(nM50As),
      maxM - main,
    ];
    const [bpAs] = bPositive(asMags, 0.2, 3, bp100);
    dynBp = [bpAs, bpAs - bp100];
  }

  const x = [...xBase, ...staticExt, ...dynExt, ...staticBp, ...dynBp];
  if (x.length !== 55 || !x.every(Number.isFinite)) throw new Error('Invalid 55-feature vector');

  const probability = predictLogReg(idx, x);
  const low = model.low[idx];
  const high = model.high[idx];
  const level = high < 1 && probability >= high ? 'ELEVATED' : probability >= low ? 'WATCH' : 'MONITOR';

  return {
    minute,
    level,
    probability,
    ensemble: null as number | null,
    low,
    high: high < 1 ? high : null,
    rate,
    direct,
  } as const;
}
