import { buildNotificationChannels, formatThaiBangkokTime, type NotificationEnv } from './notifier';

export interface MotionReading {
  deviceId: string;
  measuredMs: number;
  x: number;
  y: number;
  z: number;
  peakMg: number;
  rmsMg: number;
  thresholdMg: number;
  alert: boolean;
  buzzerNoise: boolean;
}

export type MotionEnv = Env & NotificationEnv & {
  IOT_DEVICE_TOKEN?: string;
  MOTION_DEVICE_TOKEN?: string;
  IOT_DEVICE_ID?: string;
  MOTION_NOTIFY?: string;
};

export function parseMotion(input: unknown, expectedId: string, now: number): MotionReading | null {
  if (!input || typeof input !== 'object') return null;
  const { deviceId, measuredMs, x, y, z, peakMg, rmsMg, thresholdMg, alert, buzzerNoise } =
    input as MotionReading;
  if (deviceId !== expectedId || !Number.isSafeInteger(measuredMs) ||
      measuredMs < now - 5000 || measuredMs > now + 2000 ||
      ![x, y, z, peakMg, rmsMg, thresholdMg].every(Number.isFinite) ||
      [x, y, z].some(a => Math.abs(a) > 2100) ||
      rmsMg < 0 || peakMg < rmsMg || peakMg > 7400 || thresholdMg <= 0 || thresholdMg > 7400 ||
      typeof alert !== 'boolean' || typeof buzzerNoise !== 'boolean') return null;
  // Never forward arbitrary fields (including credentials) onto the public stream.
  return { deviceId, measuredMs, x, y, z, peakMg, rmsMg, thresholdMg, alert, buzzerNoise };
}

// One read-only public stream for the configured station. Only the authenticated
// Worker route can publish. No per-second database writes or replay of old samples.
export class MotionStream {
  private latest?: MotionReading;
  private lastNotice = 0;

  constructor(private state: DurableObjectState, private env: MotionEnv) {}

  async fetch(request: Request): Promise<Response> {
    if (request.method === 'GET') {
      const [client, socket] = Object.values(new WebSocketPair());
      this.state.acceptWebSocket(socket);
      if (this.latest && Date.now() - this.latest.measuredMs < 5000) {
        socket.send(JSON.stringify(this.latest));
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    const sample = await request.json<MotionReading>();
    if (this.latest && sample.measuredMs <= this.latest.measuredMs) {
      return new Response(null, { status: 409 });
    }
    const rising = sample.alert && !sample.buzzerNoise &&
      (!this.latest?.alert || sample.measuredMs - this.latest.measuredMs > 5000);
    this.latest = sample;
    const message = JSON.stringify(sample);
    for (const ws of this.state.getWebSockets()) {
      try { ws.send(message); } catch { ws.close(1011, 'Disconnected'); }
    }
    if (rising && this.env.MOTION_NOTIFY === '1' && sample.measuredMs - this.lastNotice >= 30000) {
      this.lastNotice = sample.measuredMs;
      this.state.waitUntil(this.notify(sample));
    }
    return new Response(null, { status: 204 });
  }

  webSocketMessage(socket: WebSocket) {
    socket.close(1008, 'Read-only stream');
  }

  private async notify(sample: MotionReading) {
    const text = [
      'ตรวจพบแรงสั่นที่เครื่อง ' + sample.deviceId,
      'RMS ' + sample.rmsMg.toFixed(1) + ' mg · Peak ' + sample.peakMg.toFixed(1) + ' mg',
      formatThaiBangkokTime(sample.measuredMs),
      'สัญญาณจากเซนเซอร์เฉพาะจุด ยังไม่ยืนยันว่าเกิดแผ่นดินไหว',
    ].join('\n');
    const channels = buildNotificationChannels(this.env)
      .filter(channel => channel.name !== 'line' || this.env.LINE_TARGET_ID?.trim());
    await Promise.all(channels.map(async channel => {
      const result = await channel.send({ motionText: text });
      if (!result.ok) console.warn('Motion notification failed', result.channel, result.status);
    }));
  }
}
