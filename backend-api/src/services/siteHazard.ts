import siteAlert from '../model/site_alert.json';
import model from '../model/primary_model.json';
import { bayesianUpdateA, rjExpectedCount } from './seismic';
import type { RJParams, SiteHazard } from '../types';

/**
 * Will an aftershock be felt *here*? Mirrors ml-pipeline/site_hazard.py (parity <= 1e-6).
 *   P(MMI >= k at site in the next 24 h) = 1 - exp(-expectedM4 * share_k)
 * share_k combines Gutenberg-Richter magnitudes, the fitted spatial ETAS kernel and the
 * Allen et al. (2012) hypocentral intensity equation with its published scatter.
 */
export const SITE_SOUND_P4 = siteAlert.soundP4;
export const SITE_WATCH_P3 = siteAlert.watchP3;
export type SiteRegion = 'th' | 'asean';
/** The 62 back-test sites: 25 in Thailand ('th') and 37 elsewhere in ASEAN ('asean', shadow log only). */
export const REFERENCE_SITES = siteAlert.sites as ReadonlyArray<{ name: string; lat: number; lon: number; region: SiteRegion }>;
export const THAI_SITES = REFERENCE_SITES.filter((s) => s.region === 'th');

const MAG_MIN = 4;
const MAG_MAX = 8.5;
const MAG_STEP = 0.25;
const RINGS = 4;
const SPOKES = 8;

// b = 1 weight and magnitude terms never change, so they are computed once per isolate.
const MAG_BINS = Array.from({ length: (MAG_MAX - MAG_MIN) / MAG_STEP }, (_, i) => {
  const mag = MAG_MIN + (i + 0.5) * MAG_STEP;
  return {
    weight: (10 ** (-i * MAG_STEP) - 10 ** (-(i + 1) * MAG_STEP)) / (1 - 10 ** (MAG_MIN - MAG_MAX)),
    base: 2.085 + 1.428 * mag,
    rm2: Math.max(0, -0.209 + 2.042 * Math.exp(mag - 5)) ** 2,
  };
});

/** P(Z > z), Abramowitz-Stegun 7.1.26. */
function upperTail(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const q = 0.5 * poly * Math.exp(-x * x);
  return z >= 0 ? q : 1 - q;
}

/** Chance that one M>=4 aftershock at hypocentral distance r reaches MMI 3 and MMI 4. */
function nodeShares(r: number, offsetMmi: number): [number, number] {
  const sigma = 0.82 + 0.37 / (1 + (r / 22.9) ** 2);
  const path = (r >= 50 ? 0.078 * Math.log(r / 50) : 0) + offsetMmi;
  let p3 = 0;
  let p4 = 0;
  for (const bin of MAG_BINS) {
    const mmi = bin.base - 0.701 * Math.log(r * r + bin.rm2) + path;
    p3 += bin.weight * upperTail((3 - mmi) / sigma);
    p4 += bin.weight * upperTail((4 - mmi) / sigma);
  }
  return [p3, p4];
}

function kernelShape(mainMag: number): { scale2: number; inside: number } {
  const { D, gamma } = model.kernel;
  const scale2 = D * Math.exp(gamma * (mainMag - 4));
  const radius2 = Math.max(15, 1.5 * 10 ** (-2.44 + 0.59 * mainMag)) ** 2;
  return { scale2, inside: radius2 / (radius2 + scale2) };
}

const ringKm = (i: number, scale2: number, inside: number): number => {
  const u = ((i + 0.5) / RINGS) * inside;
  return Math.sqrt((scale2 * u) / (1 - u));
};

/**
 * Cheap test that a site is certainly 'NONE': put every aftershock at the nearest point of the
 * outer ring. If even that stays below the watch threshold, the full calculation must too
 * (P4 <= P3 and the sound threshold is above the watch threshold).
 */
export function outOfReach(
  expectedM4: number, mainMag: number, depthKm: number, distKm: number, offsetMmi: number
): boolean {
  const { scale2, inside } = kernelShape(mainMag);
  const nearest = distKm - ringKm(RINGS - 1, scale2, inside);
  if (nearest < 50) return false;
  return 1 - Math.exp(-expectedM4 * nodeShares(Math.hypot(nearest, depthKm), offsetMmi)[0]) < SITE_WATCH_P3;
}

/** Share of M>=4 aftershocks expected to reach MMI 3 and MMI 4 at the site. */
export function siteShares(mainMag: number, depthKm: number, distKm: number, offsetMmi: number): [number, number] {
  const { scale2, inside } = kernelShape(mainMag);
  let p3 = 0;
  let p4 = 0;
  for (let i = 0; i < RINGS; i++) {
    const ring = ringKm(i, scale2, inside);
    // Spokes are symmetric about the source-site line, so half of them are enough.
    for (let j = 0; j < SPOKES / 2; j++) {
      const angle = ((j + 0.5) * 2 * Math.PI) / SPOKES;
      const epi2 = Math.max(0, distKm ** 2 + ring ** 2 - 2 * distKm * ring * Math.cos(angle));
      const r = Math.max(0.1, Math.sqrt(epi2 + depthKm ** 2));
      const [n3, n4] = nodeShares(r, offsetMmi);
      p3 += n3;
      p4 += n4;
    }
  }
  const nodes = (RINGS * SPOKES) / 2;
  return [p3 / nodes, p4 / nodes];
}

/**
 * Expected M>=4 aftershocks in the next 24 h: mean of LogReg-55 and Reasenberg-Jones (Mc 4.0).
 * LogReg gives P(>=1) for what remains of origin+48 h; Omori decay converts it to 24 h.
 */
export function expectedM4Next24h(
  mainMag: number, elapsedDays: number, prob48h: number, observedM4: number, prior: RJParams
): number {
  const next24 = rjExpectedCount(mainMag, 4, elapsedDays, elapsedDays + 1, prior);
  const rest48 = rjExpectedCount(mainMag, 4, elapsedDays, 2, prior);
  const { posteriorA } = bayesianUpdateA(mainMag, 4, elapsedDays, observedM4, prior);
  const rj = rjExpectedCount(mainMag, 4, elapsedDays, elapsedDays + 1, { ...prior, a: posteriorA });
  return 0.5 * ((-Math.log1p(-Math.min(0.999, prob48h)) * next24) / rest48 + rj);
}

export function siteHazardAt(
  expectedM4: number, mainMag: number, depthKm: number, distKm: number, offsetMmi: number
): SiteHazard {
  const [s3, s4] = siteShares(mainMag, depthKm, distKm, offsetMmi);
  const p3 = 1 - Math.exp(-expectedM4 * s3);
  const p4 = 1 - Math.exp(-expectedM4 * s4);
  return {
    p3, p4, expectedM4,
    tier: p4 >= SITE_SOUND_P4 ? 'SOUND' : p3 >= SITE_WATCH_P3 ? 'WATCH' : 'NONE',
  };
}
