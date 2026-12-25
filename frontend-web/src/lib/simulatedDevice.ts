import type { IoTStatusPayload, PredictionResult } from '../types';

/** DEFAULT_SAFETY_MARGIN_SEC in backend-api/src/services/alertEngine.ts. */
const SAFETY_MARGIN_SEC = 5;

/**
 * What the board would show for a simulated event. Same rules as evaluateIoTAlert and /api/iot/status
 * in backend-api, so practice mode never shows red where the real device stays quiet.
 */
export function simulatedDevice(prediction: PredictionResult): IoTStatusPayload {
  const { event, siteImpact: site, mlComparison: ml } = prediction;
  const watchLevel = ml.watch?.level ?? null;
  const critical = site.estimatedMmi >= 5 || (event.mag >= 6.5 && site.epicentralDistKm <= 500);
  const strong = critical || site.estimatedMmi >= 4 || (event.mag >= 5.5 && site.epicentralDistKm <= 300);
  const inTime = !site.blindZone && site.remainingSSec > SAFETY_MARGIN_SEC;
  const aftershock = watchLevel === 'ELEVATED' && (site.epicentralDistKm <= 300 || site.estimatedMmi >= 3);

  const [alertReason, buzzer] =
    strong && inTime
      ? critical ? ['SHAKE_CRITICAL', 3] as const : ['SHAKE_ALERT', 2] as const
      : aftershock
        ? ['AFTERSHOCK_ELEVATED', 2] as const
        : strong
          ? ['SHAKE_POST_ARRIVAL', 0] as const
          : watchLevel === 'WATCH' || watchLevel === 'ELEVATED'
            ? ['WATCH_SILENT', 0] as const
            : ['NORMAL', 0] as const;
  const shouldAlert = buzzer > 0;
  const led =
    site.alertLevel >= 3 || (watchLevel === 'ELEVATED' && shouldAlert)
      ? 'RED'
      : site.alertLevel === 2
        ? 'ORANGE'
        : watchLevel === 'WATCH' || watchLevel === 'ELEVATED' || site.alertLevel === 1
          ? 'YELLOW'
          : 'GREEN';

  return {
    level: site.alertLevel,
    label: site.alertLabel,
    led,
    buzzer,
    alertId: shouldAlert ? `${alertReason === 'AFTERSHOCK_ELEVATED' ? 'elevated' : 'shake'}:${event.id}` : null,
    shouldAlert,
    alertReason,
    fresh: true,
    eventId: event.id,
    place: event.place,
    mag: event.mag,
    magType: event.magType,
    distKm: site.epicentralDistKm,
    mmi: site.estimatedMmi,
    watchLevel,
    ensembleProb24hM4: ml.watch?.ensemble ?? null,
    asProb48hM4: ml.watch?.probability ?? null,
    asProb24hM4: ml.bayesianProb24hM4,
    checkpointHours: ml.checkpointHours,
    stale: false,
    updatedMs: ml.forecastStartMs,
  };
}
