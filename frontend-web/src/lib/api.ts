import type {
  BacktestMetrics,
  IoTStatusPayload,
  PredictionResult,
  QuakesResponse,
  SimulationFormValues,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export interface HealthResponse {
  status: string;
  service: string;
  model: string;
  models?: Record<string, string>;
  mcEstimated: number;
  notificationChannels?: { discord?: boolean; line?: boolean };
  storedEvents: number;
  lastIngestion: {
    ranAtMs: number;
    status: string;
    counts: { usgs: number; emsc: number; tmd: number };
    errors: Record<string, string>;
  } | null;
}

export interface AlertEventItem {
  alertId: string;
  eventId: string | null;
  level: string;
  title?: string;
  message?: string;
  place?: string;
  mag?: number;
  createdAtMs: number;
  active?: boolean;
}

export interface AlertsResponse {
  alerts: AlertEventItem[];
  activeCount: number;
  nowMs: number;
}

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
    throw new Error((errBody as { error?: string }).error ?? `API Error (${resp.status})`);
  }
  return resp.json() as Promise<T>;
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiJson<HealthResponse>('/api/health');
}

export function fetchAlerts(): Promise<AlertsResponse> {
  return apiJson<AlertsResponse>('/api/alerts');
}

export function fetchQuakes(hours = 168, minMag = 2.0): Promise<QuakesResponse> {
  return apiJson<QuakesResponse>(`/api/quakes?hours=${hours}&minMag=${minMag}`);
}

export function triggerManualSync(): Promise<{
  status: string;
  inserted: number;
  merged: number;
  counts: { usgs: number; emsc: number; tmd: number };
}> {
  return apiJson('/api/sync', { method: 'POST' });
}

export function fetchEventPrediction(
  eventId: string,
  userLat: number,
  userLon: number
): Promise<PredictionResult> {
  return apiJson<PredictionResult>(
    `/api/aftershock/${encodeURIComponent(eventId)}?userLat=${userLat}&userLon=${userLon}`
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
      ...sim,
      userLat,
      userLon,
    }),
  });
}

export function fetchIoTStatus(lat: number, lon: number, id: string, signal?: AbortSignal): Promise<IoTStatusPayload> {
  return apiJson<IoTStatusPayload>(`/api/iot/status?lat=${lat}&lon=${lon}&eventId=${encodeURIComponent(id)}`, { signal });
}

export function fetchBacktestMetrics(): Promise<BacktestMetrics> {
  return apiJson<BacktestMetrics>('/api/metrics/backtest');
}
