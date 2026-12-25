import type { AlertEventRecord, AlertType } from './alertEngine';

export type ChannelName = 'discord' | 'line';

export interface NotificationEnv {
  DISCORD_WEBHOOK_URL?: string;
  LINE_CHANNEL_ACCESS_TOKEN?: string;
  LINE_TARGET_ID?: string;
  LINE_CHANNEL_SECRET?: string;
  PUBLIC_WEB_URL?: string;
}

export interface NotificationPayload {
  alertKey: string;
  alertType: AlertType;
  severity: 1 | 2 | 3;
  title: string;
  summary: string;
  mag: number;
  magType: string;
  depth: number;
  place: string;
  lat: number;
  lon: number;
  originMs: number;
  webUrl: string;
}

export interface ChannelSendResult {
  channel: ChannelName;
  ok: boolean;
  status?: number;
  error?: string;
}

type ChannelPayload = NotificationPayload | { motionText: string };

export interface NotificationChannel {
  readonly name: ChannelName;
  isConfigured(): boolean;
  send(payload: ChannelPayload, fetchFn?: typeof fetch): Promise<ChannelSendResult>;
}

export const DEFAULT_WEB_URL = 'https://asean-aftershock-web.syncspace-api.workers.dev';
const DISPATCH_TIMEOUT_MS = 5000;

export function formatThaiBangkokTime(epochMs: number): string {
  const bkk = new Date(epochMs + 7 * 3_600_000);
  const y = bkk.getUTCFullYear();
  const m = String(bkk.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bkk.getUTCDate()).padStart(2, '0');
  const hh = String(bkk.getUTCHours()).padStart(2, '0');
  const mm = String(bkk.getUTCMinutes()).padStart(2, '0');
  return `${d}/${m}/${y} ${hh}:${mm} น. (เวลาไทย)`;
}

function alertTypeHeadline(alertType: AlertType): string {
  switch (alertType) {
    case 'AFTERSHOCK_ELEVATED':
      return 'เฝ้าระวังแรงสั่นตามมา (ระดับสูง)';
    case 'ESCALATION':
      return 'อัปเดตเหตุแผ่นดินไหวแรงขึ้น';
    case 'MAINSHOCK_MAJOR':
    default:
      return 'แจ้งเตือนแผ่นดินไหวขนาดใหญ่';
  }
}

export function buildDiscordWebhookBody(payload: NotificationPayload): Record<string, unknown> {
  const color = payload.severity >= 3 ? 0xdc2626 : payload.severity === 2 ? 0xd97706 : 0x0f766e;
  return {
    username: 'เช็กแผ่นดินไหว อาเซียน',
    embeds: [
      {
        title: `${alertTypeHeadline(payload.alertType)} · ขนาด ${payload.mag.toFixed(1)}`,
        description: payload.summary,
        url: payload.webUrl,
        color,
        fields: [
          { name: 'พื้นที่', value: payload.place, inline: false },
          { name: 'ขนาด', value: `${payload.mag.toFixed(1)} (${payload.magType})`, inline: true },
          { name: 'ความลึก', value: `${Math.round(payload.depth)} กม.`, inline: true },
          { name: 'เวลาเกิดเหตุ', value: formatThaiBangkokTime(payload.originMs), inline: false },
        ],
        footer: {
          text: 'ใช้ติดตามและประเมินความเสี่ยงหลังเกิดเหตุเท่านั้น · ดูแผนที่สดได้จากลิงก์ด้านบน',
        },
        timestamp: new Date(payload.originMs).toISOString(),
      },
    ],
  };
}

export function buildLineMessageText(payload: NotificationPayload): string {
  return [
    `[${alertTypeHeadline(payload.alertType)}]`,
    `ขนาด ${payload.mag.toFixed(1)} ลึก ${Math.round(payload.depth)} กม.`,
    `พื้นที่: ${payload.place}`,
    `เวลา: ${formatThaiBangkokTime(payload.originMs)}`,
    payload.summary,
    `เช็กแผนที่และผลกระทบ: ${payload.webUrl}`,
  ].join('\n');
}

export class DiscordWebhookChannel implements NotificationChannel {
  readonly name: ChannelName = 'discord';
  private readonly webhookUrl: string;

  constructor(webhookUrl?: string) {
    this.webhookUrl = (webhookUrl ?? '').trim();
  }

  isConfigured(): boolean {
    return this.webhookUrl.startsWith('https://');
  }

  async send(payload: ChannelPayload, fetchFn: typeof fetch = fetch): Promise<ChannelSendResult> {
    if (!this.isConfigured()) {
      return { channel: this.name, ok: false, error: 'not_configured' };
    }
    try {
      const resp = await fetchFn(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify('motionText' in payload
          ? { content: payload.motionText, allowed_mentions: { parse: [] } }
          : buildDiscordWebhookBody(payload)),
        signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
      });
      if (!resp.ok) {
        return { channel: this.name, ok: false, status: resp.status, error: `http_${resp.status}` };
      }
      return { channel: this.name, ok: true, status: resp.status };
    } catch (err) {
      return {
        channel: this.name,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

/**
 * LINE Messaging API adapter (replaces discontinued LINE Notify).
 * Uses /v2/bot/message/push when LINE_TARGET_ID is set, otherwise /v2/bot/message/broadcast.
 */
export class LineMessagingChannel implements NotificationChannel {
  readonly name: ChannelName = 'line';
  private readonly accessToken: string;
  private readonly targetId: string;

  constructor(accessToken?: string, targetId?: string) {
    this.accessToken = (accessToken ?? '').trim();
    this.targetId = (targetId ?? '').trim();
  }

  isConfigured(): boolean {
    return this.accessToken.length > 0;
  }

  async send(payload: ChannelPayload, fetchFn: typeof fetch = fetch): Promise<ChannelSendResult> {
    if (!this.isConfigured()) {
      return { channel: this.name, ok: false, error: 'not_configured' };
    }
    const endpoint = this.targetId
      ? 'https://api.line.me/v2/bot/message/push'
      : 'https://api.line.me/v2/bot/message/broadcast';
    const messages = [{ type: 'text', text: 'motionText' in payload ? payload.motionText : buildLineMessageText(payload) }];
    const body = this.targetId ? { to: this.targetId, messages } : { messages };
    try {
      const resp = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.accessToken}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
      });
      if (!resp.ok) {
        return { channel: this.name, ok: false, status: resp.status, error: `http_${resp.status}` };
      }
      return { channel: this.name, ok: true, status: resp.status };
    } catch (err) {
      return {
        channel: this.name,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

export function buildNotificationChannels(env: NotificationEnv): NotificationChannel[] {
  const candidates: NotificationChannel[] = [
    new DiscordWebhookChannel(env.DISCORD_WEBHOOK_URL),
    new LineMessagingChannel(env.LINE_CHANNEL_ACCESS_TOKEN, env.LINE_TARGET_ID),
  ];
  // With the webhook set up, lineBot.ts messages each subscriber by location. Broadcasting too would
  // send everyone every large ASEAN event twice and use up the monthly quota.
  const perUserLine = Boolean(env.LINE_CHANNEL_SECRET?.trim()) && !env.LINE_TARGET_ID?.trim();
  return candidates.filter((ch) => ch.isConfigured() && !(ch.name === 'line' && perUserLine));
}

export function getNotificationChannelStatus(env: NotificationEnv): Record<ChannelName, boolean> {
  return {
    discord: new DiscordWebhookChannel(env.DISCORD_WEBHOOK_URL).isConfigured(),
    line: new LineMessagingChannel(env.LINE_CHANNEL_ACCESS_TOKEN, env.LINE_TARGET_ID).isConfigured(),
  };
}

function parseDispatchedChannels(raw: string | null | undefined): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.map(String));
  } catch {
    // ignore malformed json
  }
  return new Set();
}

export interface DispatchSummary {
  configuredChannels: ChannelName[];
  sent: number;
  skippedAlreadySent: number;
  failed: number;
}

/**
 * Idempotently dispatches actionable alerts to all configured push channels (Discord / LINE).
 * Zero D1 reads and zero network calls when no external channel secret is configured.
 */
export async function dispatchAlertNotifications(
  db: D1Database,
  alerts: AlertEventRecord[],
  env: NotificationEnv,
  fetchFn: typeof fetch = fetch
): Promise<DispatchSummary> {
  const channels = buildNotificationChannels(env);
  if (channels.length === 0 || alerts.length === 0) {
    return {
      configuredChannels: channels.map((c) => c.name),
      sent: 0,
      skippedAlreadySent: 0,
      failed: 0,
    };
  }

  const webUrl = (env.PUBLIC_WEB_URL ?? DEFAULT_WEB_URL).replace(/\/$/, '');
  let sent = 0;
  let skippedAlreadySent = 0;
  let failed = 0;

  for (const alert of alerts) {
    let dispatchedSet = new Set<string>(alert.dispatchedChannels);
    try {
      const row = await db
        .prepare('SELECT dispatched_channels FROM alert_events WHERE alert_key = ?')
        .bind(alert.alertKey)
        .first<{ dispatched_channels?: string }>();
      if (row?.dispatched_channels) {
        dispatchedSet = parseDispatchedChannels(row.dispatched_channels);
      }
    } catch {
      // Proceed safely if read fails in minimal mock DB
    }

    const pending = channels.filter((ch) => !dispatchedSet.has(ch.name));
    skippedAlreadySent += channels.length - pending.length;
    if (pending.length === 0) continue;

    const payload: NotificationPayload = {
      alertKey: alert.alertKey,
      alertType: alert.alertType,
      severity: alert.severity,
      title: alert.title,
      summary: alert.summary,
      mag: alert.mag,
      magType: alert.magType,
      depth: alert.depth,
      place: alert.place,
      lat: alert.lat,
      lon: alert.lon,
      originMs: alert.originMs,
      webUrl,
    };

    const settled = await Promise.all(pending.map((ch) => ch.send(payload, fetchFn)));
    let updated = false;
    for (const res of settled) {
      if (res.ok) {
        dispatchedSet.add(res.channel);
        sent++;
        updated = true;
      } else {
        failed++;
      }
    }

    if (updated) {
      try {
        await db
          .prepare('UPDATE alert_events SET dispatched_channels = ? WHERE alert_key = ?')
          .bind(JSON.stringify([...dispatchedSet]), alert.alertKey)
          .run();
      } catch {
        // Non-fatal in read-only mock DBs
      }
    }
  }

  return {
    configuredChannels: channels.map((c) => c.name),
    sent,
    skippedAlreadySent,
    failed,
  };
}
