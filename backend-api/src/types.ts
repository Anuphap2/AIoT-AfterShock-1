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
  /** S arrival after origin, allowing for preliminary location, depth and velocity errors. */
  sWaveRangeSec: [number, number];
  /** INCOMING = still time to warn, TOO_LATE = lands before a message can, PASSED = already arrived. */
  arrivalStatus: 'INCOMING' | 'TOO_LATE' | 'PASSED';
  /** True when even an instant feed could not have warned this site. */
  physicallyBlind: boolean;
  /** Median MMI if a large rupture extended towards the site; equals estimatedMmi below M6.5. */
  estimatedMmiUpper: number;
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

export type AlertTier = 'NORMAL' | 'WATCH' | 'ELEVATED';

export type PolicyTriggerCode =
  | 'SAFETY_NET_SHALLOW_MAJOR'
  | 'ML_HIGH_CONFIDENCE'
  | 'TWO_STAGE_SUBEVENT_UPGRADE'
  | 'WATCH_SMALL_AWAITING_SUBEVENT'
  | 'WATCH_QUIET_ADVISORY'
  | 'WATCH_MONITORING'
  | 'LOW_RISK';

export interface AlertTierDecision {
  tier: AlertTier;
  triggerCode: PolicyTriggerCode;
  reason: string;
  latchHours: number;
  quietAdvisory: boolean;
  subEventsCount: number;
}

export interface SiteHazard {
  /** P(MMI >= 3) and P(MMI >= 4) at the site from aftershocks in the next 24 h. */
  p3: number;
  p4: number;
  expectedM4: number;
  tier: 'SOUND' | 'WATCH' | 'NONE';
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
    /** Validated V8 3-tier alert policy decision (Safety Net + Two-Stage Gate/Upgrade + Dynamic Latch). */
    alertPolicy?: AlertTierDecision | null;
    /** Active persisted latch state when checked against D1. */
    latch?: {
      latched: boolean;
      activeUntilMs: number | null;
      latchHours: number | null;
      reason: string | null;
    } | null;
    modelName: string;
    /** Target window (hours) for the primary LogReg-55 watch probability (`aftershock_m4_48h_strict` = 48h after mainshock). */
    targetWindowHours?: number;
    /** Primary LogReg-55 probability of >=1 strictly-smaller M>=4 aftershock inside remaining 48h window after mainshock. */
    mlProb48hM4?: number | null;
    /** Legacy RandomForest-12 probability for a true 24h window (never mirrors the 48h model). */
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
  /** Chance that an aftershock shakes the user's own location; null outside the forecast window. */
  siteHazard: SiteHazard | null;
}
