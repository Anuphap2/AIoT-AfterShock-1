import { predictAftershockProb } from '../model/aftershock_model.js';
import backtestMetricsJson from '../model/backtest_metrics.json';
import modelParamsJson from '../model/modelParams.json';
import vs30GridJson from '../model/vs30_grid.json';
import type { PredictionResult, RJParams, TectonicRegime } from '../types';
import {
  DEFAULT_RJ_PARAMS,
  bayesianUpdateA,
  buildDecayCurve,
  classifyRegime,
  computeAftershockTiming,
  computeForecastWindows,
  computeRiskRadii,
  computeSiteImpact,
  dynamicWatchWindowDays,
  lookupVs30AndBasin,
  poissonAtLeastOne,
  rjExpectedCount,
  seismicEnergyJoules,
} from './seismic';
import type { Vs30GridData } from './seismic';

export const vs30Grid = vs30GridJson as Vs30GridData;
export const modelParams = modelParamsJson;
export const backtestMetrics = backtestMetricsJson;

export interface PredictInput {
  mode: 'live' | 'simulation';
  id: string;
  mag: number;
  magType?: string;
  lat: number;
  lon: number;
  depth: number;
  place: string;
  timeMs: number;
  regime?: TectonicRegime;
  observedAftershocksCount?: number;
  observedMaxAftershockMag?: number;
  observationHours?: number;
  distToFaultKm?: number;
  userLat: number;
  userLon: number;
  vpKmPerSec?: number;
  vsKmPerSec?: number;
  systemLatencySec?: number;
  nowMs?: number;
}

export function runHybridPrediction(input: PredictInput): PredictionResult {
  const tStart = performance.now();
  const nowMs = input.nowMs ?? Date.now();
  const regime: TectonicRegime = input.regime ?? classifyRegime(input.lat, input.lon, input.depth);

  const regimeFromParams = modelParams.regimes?.[regime];
  const priorParams: RJParams = regimeFromParams
    ? {
        a: Number(regimeFromParams.a),
        b: Number(regimeFromParams.b),
        p: Number(regimeFromParams.p),
        c: Number(regimeFromParams.c),
        sigma_a: Number(regimeFromParams.sigma_a ?? 0.45),
      }
    : DEFAULT_RJ_PARAMS[regime];

  const obsHours = Math.max(0, input.observationHours ?? Math.max(0.25, (nowMs - input.timeMs) / 3_600_000));
  const obsDays = Math.min(30, obsHours / 24);
  const obsCount = Math.max(0, Math.floor(input.observedAftershocksCount ?? 0));
  const mcUsed = Number(modelParams.mcEstimated ?? 3.5);
  const bayesMc = Math.min(3.5, mcUsed);

  const bayes = bayesianUpdateA(input.mag, bayesMc, obsDays, obsCount, priorParams);
  const posteriorParams: RJParams = { ...priorParams, a: bayes.posteriorA };

  const startDay = Math.max(0, obsDays);
  const windows = computeForecastWindows(input.mag, startDay, posteriorParams);
  const decayCurve = buildDecayCurve(input.mag, priorParams, posteriorParams);
  const watchWindowDays = dynamicWatchWindowDays(input.mag, posteriorParams);

  // Prior vs Bayesian 24h probability of M >= 4.0 for Physics-Informed ML feature vector
  const priorN24 = rjExpectedCount(input.mag, 4.0, startDay, startDay + 1, priorParams);
  const priorProb24 = poissonAtLeastOne(priorN24);
  const bayesN24 = rjExpectedCount(input.mag, 4.0, startDay, startDay + 1, posteriorParams);
  const bayesProb24 = poissonAtLeastOne(bayesN24);

  const epiSite = lookupVs30AndBasin(vs30Grid, input.lat, input.lon);
  const distToFaultKm = input.distToFaultKm ?? 15.0;
  const maxObsMag = input.observedMaxAftershockMag ?? (obsCount > 0 ? Math.max(3.5, input.mag - 1.5) : 0);

  // Feature order matches ml-pipeline/3_train_export.py FEATURE_COLUMNS
  const featureVector = [
    input.mag,
    input.depth,
    distToFaultKm,
    epiSite.vs30,
    regime === 'subduction' ? 1 : 0,
    epiSite.inBangkokBasin ? 1 : 0,
    obsCount,
    maxObsMag,
    priorProb24,
    bayesProb24,
  ];

  const mlProb24 = Number(predictAftershockProb(featureVector));
  // Physics-informed blend: 60% Bayesian RJ89 + 40% ML model
  const hybridProb24 = Math.min(0.995, Math.max(0.001, 0.6 * bayesProb24 + 0.4 * mlProb24));

  // Uncertainty interval from 90% credible interval of Bayesian parameter `a`
  const lowA = bayes.credibleInterval90[0];
  const highA = bayes.credibleInterval90[1];
  const probLow = poissonAtLeastOne(
    rjExpectedCount(input.mag, 4.0, startDay, startDay + 1, { ...priorParams, a: lowA })
  );
  const probHigh = poissonAtLeastOne(
    rjExpectedCount(input.mag, 4.0, startDay, startDay + 1, { ...priorParams, a: highA })
  );

  const siteImpact = computeSiteImpact({
    eventLat: input.lat,
    eventLon: input.lon,
    eventDepthKm: input.depth,
    eventMag: input.mag,
    eventTimeMs: input.timeMs,
    nowMs,
    userLat: input.userLat,
    userLon: input.userLon,
    vs30Grid,
    vpKmPerSec: input.vpKmPerSec,
    vsKmPerSec: input.vsKmPerSec,
    systemLatencySec: input.systemLatencySec,
  });

  // Ground shaking radii around epicenter using regional site offset
  const radii = computeRiskRadii(input.mag, input.depth, epiSite.siteAmpMmi + epiSite.basinOffsetMmi);
  const aftershockTiming = computeAftershockTiming({
    mainMag: input.mag,
    startDay,
    posteriorParams,
    epicentralDistKm: siteImpact.epicentralDistKm,
    depthKm: input.depth,
    aftershockZoneKm: radii.aftershockZoneKm,
    vpKmPerSec: siteImpact.vpKmPerSec,
    vsKmPerSec: siteImpact.vsKmPerSec,
  });
  const inferenceMs = Number((performance.now() - tStart).toFixed(3));

  return {
    mode: input.mode,
    disclaimer:
      'การประเมินความเสี่ยงหลังเกิดแผ่นดินไหวหลักเชิงความน่าจะเป็น (Post-Mainshock Probabilistic Forecast) ไม่ใช่การทำนายวัน-เวลาเกิดแผ่นดินไหวล่วงหน้า',
    event: {
      id: input.id,
      mag: Number(input.mag.toFixed(2)),
      magType: input.magType ?? 'Mw',
      lat: Number(input.lat.toFixed(4)),
      lon: Number(input.lon.toFixed(4)),
      depth: Number(input.depth.toFixed(1)),
      place: input.place,
      timeMs: input.timeMs,
      regime,
      energyJoules: seismicEnergyJoules(input.mag),
    },
    bayesian: {
      priorA: priorParams.a,
      posteriorA: bayes.posteriorA,
      credibleInterval90: bayes.credibleInterval90,
      observedAftershocksCount: obsCount,
      observationHours: Number(obsHours.toFixed(2)),
      mcUsed,
    },
    bathExpectedMaxMag: Number(Math.max(1.0, input.mag - 1.2).toFixed(1)),
    bathNote:
      'ค่าเฉลี่ยตามกฎ Båth (Mm − 1.2) ไม่ใช่เพดานสูงสุด มีโอกาสรายกรณีที่ลูกตามมาจะมีขนาดใหญ่กว่าแผ่นดินไหวหลักชั่วคราว',
    watchWindowDays,
    aftershockTiming,
    windows,
    decayCurve,
    mlComparison: {
      modelName: String(modelParams.selectedModel ?? 'RandomForest'),
      mlProb24hM4: Number(mlProb24.toFixed(4)),
      bayesianProb24hM4: Number(bayesProb24.toFixed(4)),
      hybridProb24hM4: Number(hybridProb24.toFixed(4)),
      rjPriorProb24hM4: Number(priorProb24.toFixed(4)),
      uncertaintyRange24hM4: [
        Number(Math.min(probLow, hybridProb24).toFixed(4)),
        Number(Math.max(probHigh, hybridProb24).toFixed(4)),
      ],
      inferenceMs,
    },
    radii,
    siteImpact,
  };
}
