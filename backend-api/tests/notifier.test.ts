import { describe, expect, it, vi } from 'vitest';
import type { AlertEventRecord } from '../src/services/alertEngine';
import {
  buildDiscordWebhookBody,
  buildLineMessageText,
  dispatchAlertNotifications,
  getNotificationChannelStatus,
} from '../src/services/notifier';

const SAMPLE_ALERT: AlertEventRecord = {
  alertKey: 'elevated:eq_demo_1',
  eventId: 'eq_demo_1',
  clusterId: 'eq_demo_1',
  alertType: 'AFTERSHOCK_ELEVATED',
  severity: 3,
  title: 'เฝ้าระวังอาฟเตอร์ช็อกระดับสูง (82.0%)',
  summary: 'แผ่นดินไหวขนาดใหญ่และตื้น (ขนาด 6.1 ลึก 12 กม.) ควรระวังแรงสั่นตามมา',
  mag: 6.1,
  magType: 'Mw',
  lat: 19.75,
  lon: 99.72,
  depth: 12,
  place: 'Chiang Rai, Thailand',
  originMs: Date.UTC(2026, 11, 20, 10, 30, 0),
  createdMs: Date.UTC(2026, 11, 20, 10, 32, 0),
  expiresMs: Date.UTC(2026, 11, 22, 10, 30, 0),
  dispatchedChannels: [],
};

function makeMockDb(initialChannels: Record<string, string[]> = {}) {
  const store = new Map<string, string>(
    Object.entries(initialChannels).map(([k, v]) => [k, JSON.stringify(v)])
  );
  let reads = 0;
  let writes = 0;
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => {
              reads++;
              if (sql.includes('SELECT dispatched_channels')) {
                const key = String(args[0]);
                return store.has(key) ? { dispatched_channels: store.get(key) } : null;
              }
              return null;
            },
            run: async () => {
              writes++;
              if (sql.includes('UPDATE alert_events SET dispatched_channels')) {
                store.set(String(args[1]), String(args[0]));
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  return { db, store, getReads: () => reads, getWrites: () => writes };
}

describe('Discord & LINE notification adapter architecture', () => {
  it('incurs zero D1 reads and zero HTTP calls when no channel secrets are configured', async () => {
    const mock = makeMockDb();
    const fetchSpy = vi.fn();
    const res = await dispatchAlertNotifications(mock.db, [SAMPLE_ALERT], {}, fetchSpy as unknown as typeof fetch);

    expect(res).toEqual({ configuredChannels: [], sent: 0, skippedAlreadySent: 0, failed: 0 });
    expect(mock.getReads()).toBe(0);
    expect(mock.getWrites()).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getNotificationChannelStatus({})).toEqual({ discord: false, line: false });
  });

  it('formats plain-Thai payloads for Discord embed and LINE Messaging API', () => {
    const payload = { ...SAMPLE_ALERT, webUrl: 'https://asean-aftershock-web.syncspace-api.workers.dev' };
    const discordBody = buildDiscordWebhookBody(payload) as { embeds: Array<{ title: string; color: number }> };
    expect(discordBody.embeds[0].title).toContain('ขนาด 6.1');
    expect(discordBody.embeds[0].color).toBe(0xdc2626);

    const lineText = buildLineMessageText(payload);
    expect(lineText).toContain('ขนาด 6.1 ลึก 12 กม.');
    expect(lineText).toContain('Chiang Rai, Thailand');
    expect(lineText).toContain('17:30 น. (เวลาไทย)');
  });

  it('dispatches to Discord and LINE push idempotently and skips already-dispatched channels', async () => {
    const mock = makeMockDb();
    const calls: Array<{ url: string; body: string; auth?: string }> = [];
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url: String(input),
        body: String(init?.body ?? ''),
        auth: headers.Authorization,
      });
      return new Response(null, { status: 204 });
    });

    const env = {
      DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/123/abc',
      LINE_CHANNEL_ACCESS_TOKEN: 'line-secret-token',
      LINE_TARGET_ID: 'C1234567890',
    };

    const first = await dispatchAlertNotifications(mock.db, [SAMPLE_ALERT], env, fetchSpy as unknown as typeof fetch);
    expect(first).toEqual({
      configuredChannels: ['discord', 'line'],
      sent: 2,
      skippedAlreadySent: 0,
      failed: 0,
    });
    expect(calls.map((c) => c.url)).toEqual([
      'https://discord.com/api/webhooks/123/abc',
      'https://api.line.me/v2/bot/message/push',
    ]);
    expect(calls[1].auth).toBe('Bearer line-secret-token');
    expect(JSON.parse(mock.store.get(SAMPLE_ALERT.alertKey) ?? '[]')).toEqual(['discord', 'line']);

    // Second run on the exact same alertKey MUST skip both channels (no duplicate spam)
    const second = await dispatchAlertNotifications(mock.db, [SAMPLE_ALERT], env, fetchSpy as unknown as typeof fetch);
    expect(second).toEqual({
      configuredChannels: ['discord', 'line'],
      sent: 0,
      skippedAlreadySent: 2,
      failed: 0,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('uses LINE broadcast when LINE_TARGET_ID is omitted and preserves partial delivery on channel failure', async () => {
    const mock = makeMockDb();
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('discord.com')) {
        return new Response('rate limited', { status: 429 });
      }
      return new Response('{}', { status: 200 });
    });

    const env = {
      DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/123/abc',
      LINE_CHANNEL_ACCESS_TOKEN: 'line-secret-token',
    };

    const res = await dispatchAlertNotifications(mock.db, [SAMPLE_ALERT], env, fetchSpy as unknown as typeof fetch);
    expect(res).toEqual({
      configuredChannels: ['discord', 'line'],
      sent: 1,
      skippedAlreadySent: 0,
      failed: 1,
    });
    expect(fetchSpy.mock.calls[1][0]).toBe('https://api.line.me/v2/bot/message/broadcast');
    // Only LINE succeeded -> persisted as dispatched; Discord remains retryable next cycle
    expect(JSON.parse(mock.store.get(SAMPLE_ALERT.alertKey) ?? '[]')).toEqual(['line']);
  });
});
