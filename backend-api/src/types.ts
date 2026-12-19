export type QuakeSource = 'USGS' | 'EMSC' | 'TMD' | 'SIM';
export type QuakeRole = 'mainshock' | 'aftershock' | 'foreshock' | 'unclassified';
export type TectonicRegime = 'crustal' | 'subduction';

export interface RawQuakeEvent {
  publishedMs?: number;
  sourceUpdatedMs?: number;
  id: string;
  source: QuakeSource;
  mag: number;
  magType: string;
  lat: number;
  lon: number;
  depth: number;
  place: string;
  timeMs: number;
  updatedMs: number;
  detailUrl?: string;
}

export interface StoredQuake extends RawQuakeEvent {
  mergedSources: string[];
  clusterId: string | null;
  role: QuakeRole;
  isProvisional: boolean;
}

export interface EscalationEntry {
  atMs: number;
  previousMainshockId: string;
  previousMag: number;
  newMainshockId: string;
  newMag: number;
  reason: string;
}

export interface SequenceRecord {
  clusterId: string;
  mainshockId: string;
  mainMag: number;
  lat: number;
  lon: number;
  depth: number;
  tectonicRegime: TectonicRegime;
  watchUntilMs: number;
  updatedMs: number;
  escalationHistory: EscalationEntry[];
}

export interface RJParams {
  a: number;
  b: number;
  p: number;
  c: number;
  sigma_a: number;
}

export interface WindowForecast {
  windowLabel: '24h' | '72h' | '7d' | '30d';
  days: number;
  probabilities: {
    m3: number;
    m4: number;
    m5: number;
    largerThanMainshock: number;
  };
  expectedCounts: {
    m3: number;
    m4: number;
    m5: number;
  };
}

export interface DecayPoint {
  day: number;
  label: string;
  priorRateM4: number;
  posteriorRateM4: number;
}

export interface RiskRadii {
  aftershockZoneKm: number;
  ruptureLengthKm: number;
  highRiskMmi6Km: number;
  moderateRiskMmi45Km: number;
  feltMmi3Km: number;
}

export interface SiteImpact {
  userLat: number;
  userLon: number;
  epicentralDistKm: number;
  hypocentralDistKm: number;
  vs30: number;
  siteClass: string;
  inBangkokBasin: boolean;
  siteAmpMmi: number;
  basinOffsetMmi: number;
  estimatedMmi: number;
  mmiRangeLabel: string;
  mmiRoman: string;
  pWaveSec: number;
  sWaveSec: number;
  sMinusPSec: number;
  vpKmPerSec: number;
  vsKmPerSec: number;
  travelTimeModel?: 'ak135-1d' | 'homogeneous';
  elapsedSec: number;
  remainingSSec: number;
  blindZone: boolean;
  alertLevel: 0 | 1 | 2 | 3;
  alertLabel: 'NORMAL' | 'WATCH' | 'ALERT' | 'CRITICAL';
}

export interface AftershockTimingEstimate {
  peakRiskWindowLabel: string;
  medianWaitHoursM4: number | null;
  medianWaitHoursM3: number | null;
  conditionalWaveArrival: {
    minEpiDistKm: number;
    maxEpiDistKm: number;
    minPSec: number;
    maxPSec: number;
    minSSec: number;
    maxSSec: number;
  };
  scientificNote: string;
}

export interface PredictionResult {
  mode: 'live' | 'simulation';
  disclaimer: string;
  event: {
    id: string;
    mag: number;
    magType: string;
    lat: number;
    lon: number;
    depth: number;
    place: string;
    timeMs: number;
    regime: TectonicRegime;
    energyJoules: number;
  };
  bayesian: {
    priorA: number;
    posteriorA: number;
    credibleInterval90: [number, number];
    observedAftershocksCount: number;
    observationHours: number;
    mcUsed: number;
    catalogMcEstimated?: number;
  };
  bathExpectedMaxMag: number;
  bathNote: string;
  watchWindowDays: number;
  aftershockTiming: AftershockTimingEstimate;
  windows: WindowForecast[];
  decayCurve: DecayPoint[];
  mlComparison: {
    watch: {
      minute: number;
      level: 'MONITOR' | 'WATCH' | 'ELEVATED';
      probability: number;
      ensemble: number | null;
      low: number;
      high: number | null;
      rate: number;
      direct: number;
    } | null;
    modelName: string;
    /** Target window (hours) for the primary LogReg-55 watch probability (`aftershock_m4_48h_strict` = 48h after mainshock). */
    targetWindowHours?: number;
    /** Primary LogReg-55 probability of >=1 strictly-smaller M>=4 aftershock inside remaining 48h window after mainshock. */
    mlProb48hM4?: number | null;
    /** @deprecated Kept for backwards compatibility; mirrors primary watch probability (48h window). */
    mlProb24hM4: number | null;
    rfProb24hM4: number | null;
    checkpointHours: number | null;
    nextCheckpointHours: number | null;
    forecastStartMs: number;
    forecastEndMs: number;
    history: { count: number; maxMag: number; startMs: number; endMs: number; available: boolean };
    stale: boolean;
    bayesianProb24hM4: number;
    hybridProb24hM4: number;
    rjPriorProb24hM4: number;
    uncertaintyRange24hM4: [number, number];
    inferenceMs: number;
  };
  radii: RiskRadii;
  siteImpact: SiteImpact;
}
