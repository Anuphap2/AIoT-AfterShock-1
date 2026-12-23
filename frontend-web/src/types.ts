export type QuakeRole = 'mainshock' | 'aftershock' | 'foreshock' | 'unclassified';
export type TectonicRegime = 'crustal' | 'subduction';

export interface StoredQuake {
  id: string;
  source: string;
  mergedSources: string[];
  mag: number;
  magType: string;
  lat: number;
  lon: number;
  depth: number;
  place: string;
  timeMs: number;
  updatedMs: number;
  clusterId: string | null;
  role: QuakeRole;
  isProvisional: boolean;
  detailUrl?: string;
}

export interface QuakesResponse {
  events: StoredQuake[];
  stale: boolean;
  lastSyncedMs: number | null;
  mcEstimated: number;
  cumulativeCounts24h: {
    note: string;
    m2Plus: number;
    m3Plus: number;
    m4Plus: number;
    m5Plus: number;
  };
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
  };
  bathExpectedMaxMag: number;
  bathNote: string;
  watchWindowDays: number;
  aftershockTiming?: {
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
  };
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
    alertPolicy?: AlertTierDecision | null;
    latch?: {
      latched: boolean;
      activeUntilMs: number | null;
      latchHours: number | null;
      reason: string | null;
    } | null;
    modelName: string;
    targetWindowHours?: number;
    mlProb48hM4?: number | null;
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
  radii: {
    aftershockZoneKm: number;
    ruptureLengthKm: number;
    highRiskMmi6Km: number;
    moderateRiskMmi45Km: number;
    feltMmi3Km: number;
  };
  siteImpact: {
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
    vpKmPerSec?: number;
    vsKmPerSec?: number;
    elapsedSec: number;
    remainingSSec: number;
    /** Earliest and latest S arrival given typical location, depth and velocity errors. */
    sWaveRangeSec?: [number, number];
    arrivalStatus?: 'INCOMING' | 'TOO_LATE' | 'PASSED';
    /** Even an instant feed could not have warned this site. */
    physicallyBlind?: boolean;
    estimatedMmiUpper?: number;
    blindZone: boolean;
    alertLevel: 0 | 1 | 2 | 3;
    alertLabel: 'NORMAL' | 'WATCH' | 'ALERT' | 'CRITICAL';
  };
  simulationMeta?: {
    injectedCount: number;
    escalated: boolean;
    escalationNote: string | null;
  };
}

export interface IoTStatusPayload {
  level: 0 | 1 | 2 | 3;
  label: 'STALE' | 'NORMAL' | 'WATCH' | 'ALERT' | 'CRITICAL';
  led: null | 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED';
  tier?: AlertTier;
  buzzer: number;
  alertId?: string | null;
  shouldAlert?: boolean;
  alertReason?: string;
  deliveryPhase?: 'PRE_ARRIVAL' | 'POST_ARRIVAL' | 'SEQUENCE_FORECAST' | 'NONE';
  preArrivalWarning?: boolean;
  remainingSSec?: number | null;
  blindZone?: boolean | null;
  downstreamLatencySec?: number;
  elevatedLatched?: boolean;
  elevatedUntilMs?: number;
  fresh?: boolean;
  eventId: string | null;
  place?: string;
  mag: number;
  magType: string;
  distKm: number;
  mmi: number;
  asProb48hM4?: number | null;
  probWindowH?: number;
  asProb24hM4: number | null;
  ensembleProb24hM4: number | null;
  watchLevel: 'MONITOR' | 'WATCH' | 'ELEVATED' | null;
  checkpointHours: number | null;
  stale: boolean;
  updatedMs: number;
}

export type Counts = { tn: number; tp: number; fp: number; fn: number };

export interface Coverage {
  confusion: Counts;
  missed: number;
  covered: number;
  events: number;
  watched: number;
  watchedNoHit: number;
  beforeFirst: number;
}

export interface WatchReport {
  start: string;
  endExclusive: string;
  n: number;
  validationN: number;
  validation: Coverage;
  delays: Record<number, Coverage>;
  elevated: Coverage;
  efficient: Coverage;
  rounds: Array<{ minute: number; low: number; high: number; watch: Counts; elevated: Counts; brier: number }>;
}

interface PrimaryResults {
  delays: Record<number, Coverage>;
  elevated: Coverage;
  rounds: Array<{ minute: number; watch: Counts; elevated: Counts; brier: number; ece?: number }>;
}
export interface PrimaryReport {
  start: string;
  endExclusive: string;
  n: number;
  minutes?: number[];
  trainingYears?: number;
  low: number[];
  high: number[];
  fixed: Record<'rf' | 'xgb' | 'lgb', PrimaryResults>;
  walk: Record<'rf' | 'xgb' | 'lgb', PrimaryResults>;
}

export interface BacktestMetrics {
  primaryReport: PrimaryReport;
  siteAlertReport?: SiteAlertReport;
  watchReport: WatchReport;
  selectedModel: string;
  splitMethod: string;
  targetDefinition: string;
  dataset: {
    totalCatalogEvents: number;
    totalSequences: number;
    trainCount: number;
    valCount: number;
    testCount: number;
    trainDateRange: [string, string];
    testDateRange: [string, string];
  };
  byHour: Record<string, BacktestMetrics['models']>;
  models: Record<
    string,
    {
      threshold: number;
      accuracy: number;
      no_event_accuracy: number;
      confusion: { tp: number; fp: number; fn: number; tn: number };
      brier_score: number;
      log_loss: number;
      roc_auc: number;
      precision: number;
      recall: number;
      f1: number;
      false_alarm_rate: number;
      mae_count: number;
      rmse_count: number;
      calibration_bins: Array<{
        bin: string;
        count: number;
        mean_pred: number;
        obs_rate: number;
      }>;
    }
  >;
}

export interface SimulationFormValues {
  place: string;
  mag: number;
  magType: string;
  lat: number;
  lon: number;
  depth: number;
  regime: TectonicRegime;
  vpKmPerSec: number;
  vsKmPerSec: number;
  systemLatencySec: number;
  elapsedSec: number;
  observationHours: number;
  injectedAftershocks: number[];
  injectedHours: number[];
}

interface SiteAlertScore {
  alarms: number;
  alarmsPerSiteYear: number;
  /** Distinct earthquake sequences behind the felt-shaking counts. */
  feltSequences: number;
  alarmsFollowedByMmi3: number;
  alarmsFollowedByMmi4: number;
  eventsMmi3: number;
  missedMmi3: number;
  eventsMmi4: number;
  missedMmi4: number;
}

/** Back-test of "will an aftershock be felt at this site?" against the current V8 policy. */
export interface SiteAlertReport {
  delayMinutes: number;
  v8Timely: { alarms: number; followed: number; precision: number };
  testPeriod: { n: number; years: number };
  test: Record<'asean' | 'thailand', { v8: SiteAlertScore; site: SiteAlertScore }>;
}
