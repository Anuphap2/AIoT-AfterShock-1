import { describe, expect, it } from 'vitest';
import { app } from '../src/index';
import {
  extractUsgsEventId,
  parseUsgsMomentTensorPayload,
  recordProspectiveMtObservations,
  shouldCheckMtEvent,
} from '../src/services/momentTensorLog';

const NOW = Date.UTC(2026, 11, 20, 4, 0, 0);

function makeInMemoryMtDb(receiptsByEventId: Record<string, number> = {}) {
  const rows: Array<Record<string, unknown>> = [];
  const seenKeys = new Set<string>();
  const DB = {
    prepare(sql: string) {
      const makeExec = (args: unknown[]) => ({
        first: async () => {
          if (sql.includes('FROM mt_observations') && sql.includes('ORDER BY checked_at_ms DESC')) {
            const eventId = String(args[0]);
            const matches = rows
              .filter((r) => r.event_id === eventId)
              .sort((a, b) => Number(b.checked_at_ms) - Number(a.checked_at_ms));
            return matches[0] ?? null;
          }
          if (sql.includes('MIN(first_mt_seen_at_ms)')) {
            const eventId = String(args[0]);
            const times = rows
              .filter((r) => r.event_id === eventId && r.first_mt_seen_at_ms != null)
              .map((r) => Number(r.first_mt_seen_at_ms));
            return { first_mt_ms: times.length ? Math.min(...times) : null };
          }
          if (sql.includes('FROM feed_receipts')) {
            const id = String(args[0]);
            return { first_rx: receiptsByEventId[id] ?? null };
          }
          return null;
        },
        all: async () => {
          if (sql.includes('FROM mt_observations')) {
            const filtered = sql.includes('WHERE event_id = ?')
              ? rows.filter((r) => r.event_id === String(args[0]))
              : [...rows];
            filtered.sort((a, b) => Number(b.checked_at_ms) - Number(a.checked_at_ms));
            return { results: filtered };
          }
          return { results: [] };
        },
        run: async () => {
          if (sql.includes('INSERT OR IGNORE INTO mt_observations')) {
            const key = `${String(args[0])}|${String(args[5])}|${String(args[13])}`;
            if (seenKeys.has(key)) return { meta: { changes: 0 } };
            seenKeys.add(key);
            rows.push({
              id: rows.length + 1,
              event_id: args[0],
              source: args[1],
              usgs_event_id: args[2],
              origin_time_ms: args[3],
              first_seen_at_ms: args[4],
              checked_at_ms: args[5],
              first_mt_seen_at_ms: args[6],
              mt_update_time_ms: args[7],
              fetch_status: args[8],
              mt_product_id: args[9],
              mt_type: args[10],
              mt_params_json: args[11],
              error_message: args[12],
              observation_hash: args[13],
              is_prospective: args[14],
            });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
      });
      return {
        ...makeExec([]),
        bind: (...args: unknown[]) => makeExec(args),
      };
    },
  } as unknown as D1Database;
  return { DB, rows };
}

describe('Prospective Moment Tensor Logging (Phase B)', () => {
  it('extracts USGS event IDs from both usgs_ IDs and merged EMSC detail URLs', () => {
    expect(extractUsgsEventId({ id: 'usgs_us7000abcd', detailUrl: null })).toBe('us7000abcd');
    expect(
      extractUsgsEventId({
        id: 'emsc_20261219_0000072',
        detailUrl: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000xyz1/executive',
      })
    ).toBe('us7000xyz1');
    expect(
      extractUsgsEventId({
        id: 'emsc_20261218_0000076',
        detailUrl: 'https://www.emsc-csem.org/Earthquake_information/earthquake.php?id=123',
      })
    ).toBeNull();
  });

  it('parses moment-tensor payloads without fabricating missing values and handles mt_not_found', () => {
    expect(parseUsgsMomentTensorPayload({ properties: { products: {} } })).toEqual({
      fetchStatus: 'mt_not_found',
      mtProductId: null,
      mtType: null,
      mtUpdateTimeMs: null,
      mtParams: null,
    });

    const parsed = parseUsgsMomentTensorPayload({
      properties: {
        products: {
          'focal-mechanism': [{ id: 'fm_1', type: 'focal-mechanism', updateTime: 1000, properties: {} }],
          'moment-tensor': [
            {
              id: 'mt_old',
              type: 'moment-tensor',
              updateTime: 2000,
              properties: { 'nodal-plane-1-strike': '10' },
            },
            {
              id: 'mt_new',
              type: 'moment-tensor',
              updateTime: 5000,
              properties: {
                'nodal-plane-1-strike': '355',
                'nodal-plane-1-dip': '42',
                'nodal-plane-1-rake': '-85',
                'percent-double-couple': '91.5',
              },
            },
          ],
        },
      },
    });
    expect(parsed.fetchStatus).toBe('mt_found');
    expect(parsed.mtProductId).toBe('mt_new');
    expect(parsed.mtUpdateTimeMs).toBe(5000);
    expect(parsed.mtParams?.nodalPlane1Strike).toBe(355);
    expect(parsed.mtParams?.nodalPlane2Strike).toBeNull();
  });

  it('appends mt_not_found, fetch_error, mt_found, preserves first_mt_seen_at_ms, never fabricates first_seen_at_ms, and deduplicates retries', async () => {
    const origin = NOW - 60 * 60_000;
    const { DB, rows } = makeInMemoryMtDb({ usgs_us1: origin + 180_000 });
    const ev = {
      id: 'usgs_us1',
      source: 'USGS',
      mag: 5.9,
      timeMs: origin,
      detailUrl: 'https://earthquake.usgs.gov/earthquakes/eventpage/us1',
    };
    const evNoReceipt = {
      id: 'emsc_no_usgs',
      source: 'EMSC',
      mag: 6.1,
      timeMs: origin,
      detailUrl: 'https://www.emsc-csem.org/Earthquake_information/earthquake.php?id=x',
    };

    // 1) Initial check: mt_not_found (recorded to prevent selection bias!) + no_usgs_id (first_seen=null)
    const r1 = await recordProspectiveMtObservations(
      DB,
      [ev, evNoReceipt],
      NOW,
      async () => new Response(JSON.stringify({ properties: { products: {} } }), { status: 200 })
    );
    expect(r1).toEqual({ checked: 2, inserted: 2, errors: 0 });
    expect(rows[0].fetch_status).toBe('mt_not_found');
    expect(rows[0].first_seen_at_ms).toBe(origin + 180_000);
    expect(rows[0].first_mt_seen_at_ms).toBeNull();
    expect(rows[1].fetch_status).toBe('no_usgs_id');
    expect(rows[1].first_seen_at_ms).toBeNull();

    // 2) Immediate retry within 5 min must be skipped by interval guard
    const rSkip = await recordProspectiveMtObservations(
      DB,
      [ev],
      NOW + 60_000,
      async () => new Response('{}', { status: 200 })
    );
    expect(rSkip).toEqual({ checked: 0, inserted: 0, errors: 0 });

    // 3) Unsuccessful fetch at +6 min -> recorded as fetch_error
    const tErr = NOW + 6 * 60_000;
    const rErr = await recordProspectiveMtObservations(
      DB,
      [ev],
      tErr,
      async () => new Response('Server error', { status: 503 })
    );
    expect(rErr).toEqual({ checked: 1, inserted: 1, errors: 1 });
    expect(rows[2].fetch_status).toBe('fetch_error');
    expect(rows[2].error_message).toBe('HTTP 503');

    // 4) First MT found at +12 min -> sets first_mt_seen_at_ms = tFound
    const tFound = NOW + 12 * 60_000;
    const rFound = await recordProspectiveMtObservations(
      DB,
      [ev],
      tFound,
      async () =>
        new Response(
          JSON.stringify({
            properties: {
              products: {
                'moment-tensor': [
                  { id: 'mt1', type: 'moment-tensor', updateTime: tFound - 10_000, properties: { 'nodal-plane-1-strike': '120' } },
                ],
              },
            },
          }),
          { status: 200 }
        )
    );
    expect(rFound).toEqual({ checked: 1, inserted: 1, errors: 0 });
    expect(rows[3].fetch_status).toBe('mt_found');
    expect(rows[3].first_mt_seen_at_ms).toBe(tFound);

    // 5) Revision at +45 min -> appends new row, preserves earliest first_mt_seen_at_ms = tFound
    const tRev = NOW + 45 * 60_000;
    const rRev = await recordProspectiveMtObservations(
      DB,
      [ev],
      tRev,
      async () =>
        new Response(
          JSON.stringify({
            properties: {
              products: {
                'moment-tensor': [
                  { id: 'mt1', type: 'moment-tensor', updateTime: tRev - 5_000, properties: { 'nodal-plane-1-strike': '122' } },
                ],
              },
            },
          }),
          { status: 200 }
        )
    );
    expect(rRev).toEqual({ checked: 1, inserted: 1, errors: 0 });
    expect(rows).toHaveLength(5);
    expect(rows[4].first_mt_seen_at_ms).toBe(tFound);
    expect(rows[4].mt_update_time_ms).toBe(tRev - 5_000);
    // Original history rows preserved untouched
    expect(rows[0].fetch_status).toBe('mt_not_found');
    expect(rows[2].fetch_status).toBe('fetch_error');

    // 6) GET /api/mt/observations aggregates properly
    const res = await app.request('/api/mt/observations', {}, { DB });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      totalObservationsReturned: number;
      totalEventsTracked: number;
      summaryByStatus: Record<string, number>;
      events: Array<{ eventId: string; firstMtSeenAtMs: number | null; checkCount: number }>;
    };
    expect(body.totalObservationsReturned).toBe(5);
    expect(body.totalEventsTracked).toBe(2);
    expect(body.summaryByStatus).toMatchObject({
      mt_found: 2,
      mt_not_found: 1,
      fetch_error: 1,
      no_usgs_id: 1,
    });
    const evSummary = body.events.find((e) => e.eventId === 'usgs_us1')!;
    expect(evSummary.firstMtSeenAtMs).toBe(tFound);
    expect(evSummary.checkCount).toBe(4);

    // Confirm recheck policy intervals
    expect(shouldCheckMtEvent({ lastCheckedAtMs: NOW, latestStatus: 'mt_not_found' }, NOW + 4 * 60_000)).toBe(false);
    expect(shouldCheckMtEvent({ lastCheckedAtMs: NOW, latestStatus: 'mt_not_found' }, NOW + 5 * 60_000)).toBe(true);
    expect(shouldCheckMtEvent({ lastCheckedAtMs: NOW, latestStatus: 'mt_found' }, NOW + 29 * 60_000)).toBe(false);
    expect(shouldCheckMtEvent({ lastCheckedAtMs: NOW, latestStatus: 'mt_found' }, NOW + 30 * 60_000)).toBe(true);
  });

  it('skips MIN(first_mt_seen_at_ms) and feed_receipts queries when recheck interval has not elapsed', async () => {
    const queries: string[] = [];
    const DB = {
      prepare(sql: string) {
        const makeExec = () => ({
          first: async () => {
            queries.push(sql);
            if (sql.includes('ORDER BY checked_at_ms DESC')) {
              return { checked_at_ms: NOW, fetch_status: 'mt_found' };
            }
            return null;
          },
          all: async () => ({ results: [] }),
          run: async () => ({ meta: { changes: 0 } }),
        });
        return { ...makeExec(), bind: () => makeExec() };
      },
    } as unknown as D1Database;

    const res = await recordProspectiveMtObservations(
      DB,
      [{ id: 'usgs_us1', source: 'USGS', mag: 6.0, timeMs: NOW - 10 * 60_000 }],
      NOW + 60_000,
      async () => {
        throw new Error('fetch should not be called');
      }
    );

    expect(res).toEqual({ checked: 0, inserted: 0, errors: 0 });
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('ORDER BY checked_at_ms DESC');
    expect(queries.some((q) => q.includes('MIN(first_mt_seen_at_ms)'))).toBe(false);
    expect(queries.some((q) => q.includes('feed_receipts'))).toBe(false);
  });
});
