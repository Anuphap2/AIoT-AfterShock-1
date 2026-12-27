import { describe, expect, it } from 'vitest';
import {
  assignClusterAndRole,
  deduplicateIncoming,
  shouldReplaceDuplicateFields,
} from '../src/services/dedup';
import { isInAseanRegion, parseEmscGeoJson, parseTmdRssXml, parseUsgsGeoJson } from '../src/services/fetcher';
import { runHybridPrediction, vs30Grid } from '../src/services/mlInference';
import {
  DEFAULT_RJ_PARAMS,
  allen2012Mmi,
  bayesianUpdateA,
  computeForecastWindows,
  computeRiskRadii,
  computeSiteImpact,
  haversineKm,
  lookupAk135TravelTime,
  lookupVs30AndBasin,
  medianWaitingHoursOmori,
  poissonAtLeastOne,
  rjExpectedCount,
  solveRiskRadiusKm,
} from '../src/services/seismic';
import type { RawQuakeEvent, SequenceRecord } from '../src/types';

describe('Seismological Formulas (USGS Standards)', () => {
  it('Reasenberg-Jones integral is continuous at p = 1 and obeys monotonicity', () => {
    const pNear = rjExpectedCount(6.5, 4.0, 0, 7, { a: -1.67, b: 0.91, p: 1.000001, c: 0.05, sigma_a: 0.45 });
    const pExact = rjExpectedCount(6.5, 4.0, 0, 7, { a: -1.67, b: 0.91, p: 1.0, c: 0.05, sigma_a: 0.45 });
    expect(Math.abs(pNear - pExact)).toBeLessThan(1e-3);

    const windows = computeForecastWindows(6.5, 0, DEFAULT_RJ_PARAMS.crustal);
    const [w24, w72, w7, w30] = windows;
    // Monotonic in time
    expect(w24.probabilities.m4).toBeLessThanOrEqual(w72.probabilities.m4);
    expect(w72.probabilities.m4).toBeLessThanOrEqual(w7.probabilities.m4);
    expect(w7.probabilities.m4).toBeLessThanOrEqual(w30.probabilities.m4);
    // Monotonic in magnitude
    expect(w7.probabilities.m5).toBeLessThanOrEqual(w7.probabilities.m4);
    expect(w7.probabilities.m4).toBeLessThanOrEqual(w7.probabilities.m3);
    // Analytical closed-form check: M6.5, M>=5.0, [0, 7]d, RJ89 California prior (a=-1.67) -> N≈2.57, P≈0.9237
    expect(w7.expectedCounts.m5).toBeCloseTo(2.57, 1);
    expect(w7.probabilities.m5).toBeCloseTo(0.924, 2);
    // Global subduction prior (Page et al. 2016, a=-2.15) yields lower ~55-70% for M>=5.0
    const sub7 = computeForecastWindows(6.5, 0, DEFAULT_RJ_PARAMS.subduction)[2];
    expect(sub7.probabilities.m5).toBeGreaterThan(0.45);
    expect(sub7.probabilities.m5).toBeLessThan(0.8);
  });

  it('Bayesian Updating increases posterior a for active sequences and decreases for quiet ones', () => {
    const prior = DEFAULT_RJ_PARAMS.crustal;
    const active = bayesianUpdateA(6.3, 3.5, 1.0, 45, prior);
    const quiet = bayesianUpdateA(6.3, 3.5, 1.0, 0, prior);
    expect(active.posteriorA).toBeGreaterThan(prior.a);
    expect(quiet.posteriorA).toBeLessThan(prior.a);
    expect(active.credibleInterval90[0]).toBeLessThan(active.credibleInterval90[1]);
  });

  it('Allen et al. (2012) IPE & Binary Search match reference values and depth attenuation', () => {
    // M6.0, d=10km reference checks
    const epiMmi = allen2012Mmi(6.0, 10, 0);
    expect(epiMmi).toBeGreaterThan(6.8);
    expect(epiMmi).toBeLessThan(7.6);

    const mmi100 = allen2012Mmi(6.0, Math.sqrt(100 * 100 + 10 * 10), 0);
    expect(mmi100).toBeGreaterThan(3.9);
    expect(mmi100).toBeLessThan(4.6);

    // Very deep earthquake (150km) must have 0 km red zone (MMI VI)
    const deepRadii = computeRiskRadii(6.0, 150, 0);
    expect(deepRadii.highRiskMmi6Km).toBe(0);

    // Binary search invert accuracy +-0.01 MMI
    const r45 = solveRiskRadiusKm(6.3, 10, 4.5, 0);
    const inverted = allen2012Mmi(6.3, Math.sqrt(r45 * r45 + 100), 0);
    expect(Math.abs(inverted - 4.5)).toBeLessThan(0.01);
  });

  it('Bangkok Soft-Soil Basin lookup applies low Vs30 and +0.25 MMI basin offset (real USGS Global Vs30)', () => {
    expect(vs30Grid.step).toBe(0.125);
    expect(vs30Grid.provenance).toContain('USGS Global Hybrid Vs30');

    const bkk = lookupVs30AndBasin(vs30Grid, 13.7563, 100.5018);
    expect(bkk.inBangkokBasin).toBe(true);
    expect(bkk.basinOffsetMmi).toBeCloseTo(0.25, 2);
    expect(bkk.vs30).toBeLessThan(240);

    // Coastal cities must use land-median (not USGS ocean mask 600 m/s)
    const manila = lookupVs30AndBasin(vs30Grid, 14.5995, 120.9842);
    expect(manila.vs30).toBeLessThan(300);

    const phuket = lookupVs30AndBasin(vs30Grid, 7.8804, 98.3923);
    expect(phuket.vs30).toBeGreaterThan(220);
    expect(phuket.vs30).toBeLessThan(450);

    // Steep crystalline mountain peak (Doi Inthanon) must reflect high bedrock Vs30
    const inthanon = lookupVs30AndBasin(vs30Grid, 18.5875, 98.4867);
    expect(inthanon.vs30).toBeGreaterThan(600);

    const cm = lookupVs30AndBasin(vs30Grid, 18.7883, 98.9853);
    expect(cm.inBangkokBasin).toBe(false);
    expect(cm.basinOffsetMmi).toBe(0);
  });

  it('inverse Omori-Utsu median waiting time satisfies P(T <= median) = 50%', () => {
    const params = DEFAULT_RJ_PARAMS.crustal;
    const waitHours = medianWaitingHoursOmori(6.5, 4.0, 0.25, params);
    expect(waitHours).not.toBeNull();
    const expectedN = rjExpectedCount(6.5, 4.0, 0.25, 0.25 + (waitHours ?? 0) / 24, params);
    expect(poissonAtLeastOne(expectedN)).toBeCloseTo(0.5, 2);

    // Small M3.5 quake should return null (50% threshold for M>=4.0 not reached within 30d)
    expect(medianWaitingHoursOmori(3.5, 4.0, 0.25, params)).toBeNull();
  });

  it('uses AK135 1D travel-time lookup by default for realistic far-field Pn/Sn arrivals', () => {
    const tt100 = lookupAk135TravelTime(100, 10);
    expect(tt100.pWaveSec).toBeCloseTo(17.3, 0);
    expect(tt100.sWaveSec).toBeCloseTo(29.0, 0);

    // At 1,000 km (e.g. Sagaing/Myanmar -> Bangkok), AK135 refracted Pn/Sn arrives far earlier
    // than constant crustal 6.0/3.5 km/s (~167s P, ~286s S).
    const tt1000 = lookupAk135TravelTime(1000, 10);
    expect(tt1000.pWaveSec).toBeGreaterThan(125);
    expect(tt1000.pWaveSec).toBeLessThan(135);
    expect(tt1000.sWaveSec).toBeGreaterThan(225);
    expect(tt1000.sWaveSec).toBeLessThan(240);

    // At 3,908.6 km (~35.15 deg, e.g. Masohi -> Bangkok), lower-mantle AK135 waves arrive
    // ~21s earlier on P and ~46s earlier on S than extrapolating from 2,500 km.
    const tt3909 = lookupAk135TravelTime(3908.6, 10);
    expect(tt3909.pWaveSec).toBeGreaterThan(410);
    expect(tt3909.pWaveSec).toBeLessThan(418);
    expect(tt3909.sWaveSec).toBeGreaterThan(742);
    expect(tt3909.sWaveSec).toBeLessThan(752);

    // Deep subduction focal depths (500-700 km) must NOT clamp to 300 km.
    const ttDeep300 = lookupAk135TravelTime(0, 300);
    const ttDeep500 = lookupAk135TravelTime(0, 500);
    const ttDeep700 = lookupAk135TravelTime(0, 700);
    expect(ttDeep500.pWaveSec).toBeGreaterThan(ttDeep300.pWaveSec + 15);
    expect(ttDeep700.pWaveSec).toBeGreaterThan(ttDeep500.pWaveSec + 15);
    expect(ttDeep700.sWaveSec).toBeGreaterThan(ttDeep500.sWaveSec + 25);

    // Extrapolation past 6,000 km remains strictly increasing and S > P
    const tt6000 = lookupAk135TravelTime(6000, 10);
    const tt6400 = lookupAk135TravelTime(6400, 10);
    expect(tt6400.pWaveSec).toBeGreaterThan(tt6000.pWaveSec);
    expect(tt6400.sWaveSec).toBeGreaterThan(tt6400.pWaveSec);

    // Verify exact 0.0s consistency between siteImpact and aftershockTiming, plus honest mcUsed
    const pred = runHybridPrediction({
      mode: 'live',
      id: 'consistency_test',
      mag: 7.7,
      lat: 21.95,
      lon: 95.95,
      depth: 10,
      place: 'Mandalay',
      timeMs: Date.now() - 3600_000,
      userLat: 13.7563,
      userLon: 100.5018,
    });
    // The upper bound belongs to the far edge of the aftershock zone, not its centre.
    const arrival = pred.aftershockTiming.conditionalWaveArrival;
    const far = lookupAk135TravelTime(arrival.maxEpiDistKm, pred.event.depth);
    expect(arrival.maxPSec).toBeCloseTo(far.pWaveSec, 0);
    expect(arrival.maxSSec).toBeCloseTo(far.sWaveSec, 0);
    expect(arrival.maxSSec).toBeGreaterThan(pred.siteImpact.sWaveSec);
    const nearCheck = lookupAk135TravelTime(pred.aftershockTiming.conditionalWaveArrival.minEpiDistKm, 10);
    expect(pred.aftershockTiming.conditionalWaveArrival.minSSec).toBeCloseTo(nearCheck.sWaveSec, 1);
    expect(pred.bayesian.mcUsed).toBe(3.5);
    expect(pred.bayesian.catalogMcEstimated).toBe(4.5);

    const autoSite = computeSiteImpact({
      eventLat: 21.95,
      eventLon: 95.95,
      eventDepthKm: 10,
      eventMag: 7.5,
      eventTimeMs: 0,
      nowMs: 10_000,
      userLat: 13.7563,
      userLon: 100.5018,
      vs30Grid,
    });
    expect(autoSite.travelTimeModel).toBe('ak135-1d');
    expect(autoSite.sWaveSec).toBeLessThan(autoSite.hypocentralDistKm / 3.5);

    const customSite = computeSiteImpact({
      eventLat: 21.95,
      eventLon: 95.95,
      eventDepthKm: 10,
      eventMag: 7.5,
      eventTimeMs: 0,
      nowMs: 10_000,
      userLat: 13.7563,
      userLon: 100.5018,
      vs30Grid,
      vpKmPerSec: 6.0,
      vsKmPerSec: 3.5,
    });
    expect(customSite.travelTimeModel).toBe('homogeneous');
    expect(customSite.pWaveSec).toBeCloseTo(customSite.hypocentralDistKm / 6.0, 0);
  });
});

describe('Deduplication, Feed Parsers, and Sequence Escalation', () => {
  it('merges USGS and EMSC duplicates within 60s and 50km while preserving source priority', () => {
    const baseTime = 1743140000000;
    const raw: RawQuakeEvent[] = [
      {
        id: 'emsc_1',
        source: 'EMSC',
        mag: 6.2,
        magType: 'Mw',
        lat: 19.72,
        lon: 99.75,
        depth: 10,
        place: 'Northern Thailand',
        timeMs: baseTime + 15_000,
        updatedMs: baseTime + 20_000,
      },
      {
        id: 'usgs_1',
        source: 'USGS',
        mag: 6.3,
        magType: 'mww',
        lat: 19.75,
        lon: 99.72,
        depth: 7,
        place: 'Mae Lao, Chiang Rai',
        timeMs: baseTime,
        updatedMs: baseTime + 10_000,
      },
      {
        id: 'tmd_far',
        source: 'TMD',
        mag: 3.1,
        magType: 'ML',
        lat: 14.2,
        lon: 99.1,
        depth: 4,
        place: 'Kanchanaburi',
        timeMs: baseTime + 20_000,
        updatedMs: baseTime + 25_000,
      },
    ];

    const deduped = deduplicateIncoming(raw);
    expect(deduped).toHaveLength(2);
    const mergedEv = deduped.find((e) => e.id === 'usgs_1');
    expect(mergedEv).toBeDefined();
    expect(mergedEv?.mergedSources).toContain('USGS');
    expect(mergedEv?.mergedSources).toContain('EMSC');
  });

  it('escalates sequence when a larger quake arrives later and marks ambiguous sizes unclassified', () => {
    const t0 = 1743140000000;
    const seq: SequenceRecord = {
      clusterId: 'seq_1',
      mainshockId: 'ev_1',
      mainMag: 6.0,
      lat: 19.75,
      lon: 99.72,
      depth: 8,
      tectonicRegime: 'crustal',
      watchUntilMs: t0 + 14 * 86_400_000,
      updatedMs: t0,
      escalationHistory: [],
    };

    const larger = assignClusterAndRole(
      {
        id: 'ev_2',
        source: 'USGS',
        mergedSources: ['USGS'],
        mag: 6.8,
        magType: 'mww',
        lat: 19.78,
        lon: 99.74,
        depth: 10,
        place: 'Mae Lao',
        timeMs: t0 + 3_600_000,
        updatedMs: t0 + 3_600_000,
        clusterId: null,
        role: 'unclassified',
        isProvisional: true,
      },
      [seq]
    );
    expect(larger.role).toBe('mainshock');
    expect(larger.reclassifyClusterToForeshock).toBe(true);
    expect(larger.escalatedSequence?.escalationHistory).toHaveLength(1);

    const ambiguous = assignClusterAndRole(
      {
        id: 'ev_3',
        source: 'USGS',
        mergedSources: ['USGS'],
        mag: 6.05,
        magType: 'Mw',
        lat: 19.76,
        lon: 99.73,
        depth: 8,
        place: 'Mae Lao',
        timeMs: t0 + 7_200_000,
        updatedMs: t0 + 7_200_000,
        clusterId: null,
        role: 'unclassified',
        isProvisional: true,
      },
      [seq]
    );
    expect(ambiguous.role).toBe('unclassified');
  });

  it('parses USGS GeoJSON, EMSC JSON, and TMD XML cleanly', () => {
    const usgs = parseUsgsGeoJson({
      features: [
        {
          id: 'us7000',
          properties: { mag: 5.1, magType: 'mb', place: 'Myanmar', time: 1743140000000 },
          geometry: { coordinates: [96.1, 21.9, 10] },
        },
        {
          id: 'outside',
          properties: { mag: 5.5, magType: 'mw', place: 'Chile', time: 1743140000000 },
          geometry: { coordinates: [-71.0, -33.0, 20] },
        },
      ],
    });
    expect(usgs).toHaveLength(1);
    expect(usgs[0].magType).toBe('mb');

    const emsc = parseEmscGeoJson({
      features: [
        {
          id: '12345',
          properties: {
            mag: 3.4,
            magtype: 'ML',
            flynn_region: 'THAILAND',
            time: '2026-03-01T12:00:00Z',
            depth: 5,
          },
          geometry: { coordinates: [99.7, 19.7, -5] },
        },
      ],
    });
    expect(emsc).toHaveLength(1);
    expect(emsc[0].depth).toBe(5);

    const tmdXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss><channel><item>
        <title>อ.แม่ลาว จ.เชียงราย (M3.2)</title>
        <link>https://earthquake.tmd.go.th/inside-info.html?earthquake=1</link>
        <geo:lat>19.75</geo:lat>
        <geo:long>99.72</geo:long>
        <tmd:depth>4</tmd:depth>
        <tmd:magnitude>3.2</tmd:magnitude>
        <tmd:time>2026-03-01 12:30:00 UTC</tmd:time>
      </item></channel></rss>`;
    const tmd = parseTmdRssXml(tmdXml);
    expect(tmd).toHaveLength(1);
    expect(tmd[0].source).toBe('TMD');
    expect(tmd[0].mag).toBeCloseTo(3.2, 2);
  });

  it('keeps only ASEAN earthquakes and excludes India, China, Taiwan, Japan, and PNG', () => {
    expect(isInAseanRegion(19.75, 99.72, 'อ.แม่ลาว จ.เชียงราย')).toBe(true);
    expect(isInAseanRegion(-5.9, 122.9, '190 km SSE of Baubau, Indonesia')).toBe(true);
    expect(isInAseanRegion(13.2, 120.8, 'MINDORO, PHILIPPINES')).toBe(true);
    expect(isInAseanRegion(21.9, 96.1, 'MYANMAR')).toBe(true);
    expect(isInAseanRegion(-7.5, 127.6, '147 km NNE of Lospalos, Timor Leste')).toBe(true);
    expect(isInAseanRegion(24.0, 98.5, 'Myanmar - China Border Region')).toBe(true);

    expect(isInAseanRegion(27.5, 94.5, 'ARUNACHAL PRADESH-ASSAM, INDIA')).toBe(false);
    expect(isInAseanRegion(12.2, 93.0, 'Andaman Islands, India Region')).toBe(false);
    expect(isInAseanRegion(25.0, 102.0, 'มณฑลยูนนาน, ประเทศจีน (Yunnan, China)')).toBe(false);
    expect(isInAseanRegion(28.2, 103.5, 'WESTERN SICHUAN, CHINA')).toBe(false);
    expect(isInAseanRegion(23.8, 121.5, 'TAIWAN REGION')).toBe(false);
    expect(isInAseanRegion(26.5, 128.0, 'RYUKYU ISLANDS, JAPAN')).toBe(false);
    expect(isInAseanRegion(-5.0, 140.5, 'PAPUA NEW GUINEA')).toBe(false);
  });

  it('replaces preliminary duplicate fields on higher-priority agency or newer same-source revision only', () => {
    const t0 = 1743140000000;
    const base = {
      mergedSources: ['EMSC'],
      mag: 5.2,
      magType: 'Mb',
      lat: 19.70,
      lon: 99.70,
      depth: 10,
      place: 'Preliminary region',
      timeMs: t0,
      updatedMs: t0 + 10_000,
      clusterId: 'seq_1',
      role: 'mainshock' as const,
      isProvisional: true,
    };

    const existingEmsc = { ...base, id: 'emsc_1', source: 'EMSC' as const };
    const incomingUsgs = {
      ...base,
      id: 'usgs_1',
      source: 'USGS' as const,
      mergedSources: ['USGS'],
      mag: 6.2,
      magType: 'mww',
      depth: 7,
      updatedMs: t0 + 20_000,
    };
    expect(shouldReplaceDuplicateFields(existingEmsc, incomingUsgs)).toBe(true);
    // Lower-priority EMSC must never overwrite authoritative USGS fields
    expect(shouldReplaceDuplicateFields(incomingUsgs, existingEmsc)).toBe(false);

    // Same-source newer revision with changed magnitude MUST replace
    const revisedUsgs = {
      ...incomingUsgs,
      mag: 6.4,
      sourceUpdatedMs: t0 + 60_000,
      updatedMs: t0 + 60_000,
    };
    expect(shouldReplaceDuplicateFields(incomingUsgs, revisedUsgs)).toBe(true);
    // Stale same-source update without newer sourceUpdatedMs MUST NOT replace
    const staleUsgs = {
      ...incomingUsgs,
      mag: 6.0,
      sourceUpdatedMs: t0 + 5_000,
      updatedMs: t0 + 5_000,
    };
    expect(shouldReplaceDuplicateFields(incomingUsgs, staleUsgs)).toBe(false);

    // Within same batch, newer same-source revision wins
    const batch = deduplicateIncoming([
      {
        id: 'usgs_r1',
        source: 'USGS',
        mag: 5.1,
        magType: 'mb',
        lat: 19.75,
        lon: 99.72,
        depth: 10,
        place: 'Chiang Rai',
        timeMs: t0,
        sourceUpdatedMs: t0 + 10_000,
        updatedMs: t0 + 10_000,
      },
      {
        id: 'usgs_r1',
        source: 'USGS',
        mag: 6.1,
        magType: 'mww',
        lat: 19.76,
        lon: 99.73,
        depth: 8,
        place: 'Mae Lao, Chiang Rai',
        timeMs: t0,
        sourceUpdatedMs: t0 + 45_000,
        updatedMs: t0 + 45_000,
      },
    ]);
    expect(batch).toHaveLength(1);
    expect(batch[0].mag).toBeCloseTo(6.1, 2);
  });

  it('assigns an event inside overlapping zones to the closer/tighter normalized sequence, not just largest mainshock', () => {
    const t0 = Date.UTC(2026, 11, 18, 0, 0, 0);
    // Large M6.6 zone at (19.0, 99.0) has radius ~42 km
    const bigSeq: SequenceRecord = {
      clusterId: 'seq_big',
      mainshockId: 'big',
      mainMag: 6.6,
      lat: 19.0,
      lon: 99.0,
      depth: 10,
      tectonicRegime: 'crustal',
      watchUntilMs: t0 + 14 * 86_400_000,
      updatedMs: t0,
      escalationHistory: [],
    };
    // Smaller M5.2 zone at (19.30, 99.0) (~33 km away) has radius ~15 km
    const smallSeq: SequenceRecord = {
      clusterId: 'seq_small',
      mainshockId: 'small',
      mainMag: 5.2,
      lat: 19.3,
      lon: 99.0,
      depth: 10,
      tectonicRegime: 'crustal',
      watchUntilMs: t0 + 14 * 86_400_000,
      updatedMs: t0 + 3_600_000,
      escalationHistory: [],
    };
    // Event sits ~2 km from smallSeq center, ~35 km from bigSeq edge (inside BOTH zones)
    const ev = {
      id: 'after_small',
      source: 'USGS' as const,
      mergedSources: ['USGS'],
      mag: 4.3,
      magType: 'mb',
      lat: 19.318,
      lon: 99.0,
      depth: 10,
      place: 'Near Small Seq',
      timeMs: t0 + 2 * 3_600_000,
      updatedMs: t0 + 2 * 3_600_000,
      clusterId: null,
      role: 'unclassified' as const,
      isProvisional: true,
    };

    const decision = assignClusterAndRole(ev, [bigSeq, smallSeq]);
    expect(decision.clusterId).toBe('seq_small');
    expect(decision.role).toBe('aftershock');
  });
});

describe('Hybrid ML + Physics Inference Performance (Cloudflare Worker Budget)', () => {
  it('completes prediction in well under 10 ms CPU budget with bounded probabilities', () => {
    const res = runHybridPrediction({
      mode: 'simulation',
      id: 'sim_maelao',
      mag: 6.3,
      magType: 'Mw',
      lat: 19.75,
      lon: 99.72,
      depth: 7.4,
      place: 'Mae Lao, Chiang Rai',
      timeMs: Date.now() - 3_600_000,
      observedAftershocksCount: 6,
      userLat: 13.7563,
      userLon: 100.5018,
    });

    expect(res.mlComparison.inferenceMs).toBeLessThan(10);
    expect(res.mlComparison.targetWindowHours).toBe(48);
    expect(res.mlComparison.mlProb48hM4).toBe(res.mlComparison.watch?.probability ?? null);
    expect(res.mlComparison.hybridProb24hM4).toBeGreaterThan(0);
    expect(res.mlComparison.hybridProb24hM4).toBeLessThan(1);
    expect(res.siteImpact.inBangkokBasin).toBe(true);
    expect(haversineKm(19.75, 99.72, 13.7563, 100.5018)).toBeGreaterThan(650);
    expect(poissonAtLeastOne(0)).toBe(0);
  });
});
