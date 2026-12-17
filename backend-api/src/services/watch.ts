import { inflateRawSync } from 'node:zlib';
import model from '../model/primary_model.json';

export type Parent = { minutes: number; mag: number; distanceKm: number };
export type Prior = { daysAgo: number; distanceKm: number; mag: number; depth: number };
export const watchHours = model.minutes.map(minute => minute / 60);
export const primaryModelName = 'Random Forest + Spatial ETAS';

function integral(t: number) {
  const { c, decay } = model.temporal;
  return Math.abs(decay - 1) < 1e-6
    ? Math.log1p(t / c)
    : ((t + c) ** (1 - decay) - c ** (1 - decay)) / (1 - decay);
}

interface Tree {
  feats: Int8Array;
  thresh: Float32Array;
  leafVal: Uint16Array;
  right: Uint16Array;
}

let decodedRounds: Tree[][] | null = null;

// See export_primary.py. Inflate all 9 rounds once at cold start from the
// columnar raw-deflate blob and reconstruct flat preorder trees for <1 ms inference.
function getRounds(): Tree[][] {
  if (decodedRounds) return decodedRounds;
  const compressed = Buffer.from(model.rfBlob, 'base64');
  const raw = inflateRawSync(compressed);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const nRounds = raw[0];
  const counts: number[] = [];
  for (let r = 0; r < nRounds; r++) counts.push(raw[1 + r]);
  let off = 1 + nRounds;
  const lenTags = view.getUint32(off, true);
  const lenCuts = view.getUint32(off + 4, true);
  const lenLeaves = view.getUint32(off + 8, true);
  off += 12;
  const tagsOff = off;
  const cutsOff = tagsOff + lenTags;
  const leavesOff = cutsOff + lenCuts;
  if (leavesOff + lenLeaves !== raw.byteLength) throw new Error('Corrupt RF model blob');

  let ti = 0;
  let ci = 0;
  let li = 0;
  const rounds: Tree[][] = [];
  for (const nTrees of counts) {
    const trees: Tree[] = [];
    for (let t = 0; t < nTrees; t++) {
      const feats: number[] = [];
      const thresh: number[] = [];
      const leafVal: number[] = [];
      const right: number[] = [];
      const pending: number[] = [];
      for (;;) {
        const idx = feats.length;
        const tag = raw[tagsOff + ti++];
        if (tag === 0) {
          feats.push(-1);
          thresh.push(0);
          leafVal.push(view.getUint16(leavesOff + li * 2, true));
          right.push(0);
          li++;
          if (pending.length === 0) break;
          right[pending.pop()!] = feats.length;
        } else {
          feats.push(tag - 1);
          thresh.push(view.getFloat32(cutsOff + ci * 4, true));
          leafVal.push(0);
          right.push(0);
          ci++;
          pending.push(idx);
        }
      }
      trees.push({
        feats: Int8Array.from(feats),
        thresh: Float32Array.from(thresh),
        leafVal: Uint16Array.from(leafVal),
        right: Uint16Array.from(right),
      });
    }
    rounds.push(trees);
  }
  decodedRounds = rounds;
  return rounds;
}

function predictForest(roundIdx: number, x: number[]): number {
  const trees = getRounds()[roundIdx];
  const xf = Float32Array.from(x);
  let acc = 0;
  for (let i = 0; i < trees.length; i++) {
    const { feats, thresh, leafVal, right } = trees[i];
    let node = 0;
    while (feats[node] >= 0) {
      node = xf[feats[node]] <= thresh[node] ? node + 1 : right[node];
    }
    acc += leafVal[node];
  }
  return acc / (65535 * trees.length);
}

export function watchForecast(features: number[], hour: number, parents: Parent[], prior: Prior[]) {
  const minute = Math.round(hour * 60);
  const idx = model.minutes.indexOf(minute);
  if (idx < 0 || features.length !== 12) throw new Error('Invalid watch inputs');
  const { mu, k, alpha, c, decay } = model.temporal;
  const { D, gamma } = model.kernel;
  const [main, depth] = features;
  const radius = Math.max(15, 1.5 * 10 ** (-2.44 + .59 * main));
  let temporalRate = mu, temporalDirect = mu;
  let rate = mu, direct = mu, centered = 0, priorDirect = 0;
  const counts = [0, 0, 0, 0, 0];
  function add(age: number, mag: number, distance: number, history: boolean) {
    const weight = k * 10 ** (alpha * (mag - 4));
    const flux = weight * (age + c) ** (-decay);
    const expected = weight * (integral(age + 1) - integral(age));
    const s = D * Math.exp(gamma * (mag - 4));
    // Fraction of the q=2 spatial kernel inside the current sequence disk.
    const mass = .5 * (1 + (radius ** 2 - distance ** 2 - s) /
      Math.sqrt((s + (radius + distance) ** 2) * (s + (radius - distance) ** 2)));
    rate += flux * mass;
    direct += expected * mass;
    centered += flux * s / (Math.PI * (distance ** 2 + s) ** 2);
    if (history) priorDirect += expected * mass;
    else {
      temporalRate += flux;
      temporalDirect += expected;
    }
  }
  for (const row of prior) {
    if (row.distanceKm <= 25) {
      counts[0]++;
      if (Math.abs(row.depth - depth) <= 20) counts[1]++;
      if (row.daysAgo <= 7) counts[2]++;
    }
    if (row.daysAgo <= 30) counts[3]++;
    if (row.mag < 4.5) counts[4]++;
    add(row.daysAgo + minute / 1440, row.mag, row.distanceKm, true);
  }
  add(minute / 1440, main, 0, false);
  for (const p of parents) {
    if (p.minutes > 0 && p.minutes <= minute && p.mag >= 4 && p.distanceKm <= radius) {
      add((minute - p.minutes) / 1440, p.mag, p.distanceKm, false);
    }
  }
  // Exact 27-column design in elevated_design.py / export_primary.py.
  const x = [...features, temporalRate, temporalDirect, Number(depth === 10), Number(depth === 35),
    Math.log1p(Math.max(0, depth - 40)), Math.log1p(Math.max(0, depth - 70)),
    ...counts.map(Math.log1p), ...[rate, direct, centered, priorDirect].map(Math.log1p)];
  for (const i of model.logs) x[i] = Math.log1p(x[i]);
  if (!x.every(Number.isFinite)) throw new Error('Invalid spatial features');
  const probability = predictForest(idx, x);
  const low = model.low[idx];
  const high = model.high[idx];
  const level = high < 1 && probability >= high ? 'ELEVATED' :
    probability >= low ? 'WATCH' : 'MONITOR';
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
