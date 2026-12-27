import { ApiError } from './errors';
import { simulationPayload } from './validation';
import type {
  BacktestMetrics,
  IoTStatusPayload,
  PredictionResult,
  QuakesResponse,
  SimulationFormValues,
} from '../types';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new ApiError((errBody as { error?: string }).error ?? `API Error (${resp.status})`, resp.status);
  }
  return resp.json() as Promise<T>;
}

/** Requests carry the location rounded to about 1 km; the exact position stays in the browser. */
const coarse = (v: number) => Math.round(v * 100) / 100;

export function fetchQuakes(hours = 168, minMag = 2.0): Promise<QuakesResponse> {
  return apiJson<QuakesResponse>(`/api/quakes?hours=${hours}&minMag=${minMag}`);
}

export function triggerManualSync(): Promise<{
  status: string;
  /** True when the feeds were synced less than a minute ago, so the server skipped this one. */
  throttled?: boolean;
  retryAfterSec?: number;
  inserted?: number;
  merged?: number;
}> {
  return apiJson('/api/sync', { method: 'POST' });
}

export function fetchEventPrediction(
  eventId: string,
  userLat: number,
  userLon: number
): Promise<PredictionResult> {
  return apiJson<PredictionResult>(
    `/api/aftershock/${encodeURIComponent(eventId)}?userLat=${coarse(userLat)}&userLon=${coarse(userLon)}`
  );
}

export function runSimulation(
  sim: SimulationFormValues,
  userLat: number,
  userLon: number
): Promise<PredictionResult> {
  return apiJson<PredictionResult>('/api/simulate', {
    method: 'POST',
    body: JSON.stringify({
      ...simulationPayload(sim),
      userLat: coarse(userLat),
      userLon: coarse(userLon),
    }),
  });
}

export function fetchIoTStatus(lat: number, lon: number, id: string, signal?: AbortSignal): Promise<IoTStatusPayload> {
  return apiJson<IoTStatusPayload>(`/api/iot/status?lat=${coarse(lat)}&lon=${coarse(lon)}&eventId=${encodeURIComponent(id)}`, { signal });
}

export function fetchBacktestMetrics(): Promise<BacktestMetrics> {
  return apiJson<BacktestMetrics>('/api/metrics/backtest');
}

/** accountId is null until the LINE Official Account is set up on the Worker. */
export function fetchLineConfig(): Promise<{ accountId: string | null }> {
  return apiJson('/api/line/config');
}

/** null until the Worker has its web push keys. */
export async function fetchPushKey(): Promise<string | null> {
  return (await apiJson<{ publicKey: string | null }>('/api/push/config')).publicKey;
}

export function subscribePush(subscription: PushSubscriptionJSON, lat: number, lon: number, lang: string): Promise<unknown> {
  return apiJson('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({ subscription, lat: coarse(lat), lon: coarse(lon), lang }),
  });
}

export function unsubscribePush(endpoint: string): Promise<unknown> {
  return apiJson('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) });
}

export function sendPushTest(subscription: PushSubscriptionJSON, delaySec: number): Promise<unknown> {
  return apiJson('/api/push/test', { method: 'POST', body: JSON.stringify({ subscription, delaySec }) });
}
