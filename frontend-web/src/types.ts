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
    modelName: string;
    mlProb24hM4: number;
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
  label: 'NORMAL' | 'WATCH' | 'ALERT' | 'CRITICAL';
  led: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED';
  buzzer: number;
  eventId: string | null;
  place?: string;
  mag: number;
  magType: string;
  distKm: number;
  mmi: number;
  asProb24hM4: number;
  updatedMs: number;
}

export interface BacktestMetrics {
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
  models: Record<
    string,
    {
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
}
