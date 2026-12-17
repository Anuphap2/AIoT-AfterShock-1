import type { FetchAllResult } from './fetcher';

// Log before cross-agency deduplication, preserving independently observed delays.
export async function recordReceipts(db: D1Database, batch: FetchAllResult, startedMs: number) {
  const keys = ['usgs', 'emsc', 'tmd'] as const;
  const statements = keys.map(key => db.prepare(
    `INSERT INTO feed_polls(source, started_ms, completed_ms, status, event_count)
     VALUES(?, ?, ?, ?, ?)
     ON CONFLICT(source) DO UPDATE SET started_ms=excluded.started_ms,
     completed_ms=excluded.completed_ms, status=excluded.status, event_count=excluded.event_count
     WHERE excluded.completed_ms >= feed_polls.completed_ms`
  ).bind(key.toUpperCase(), startedMs, batch.completed[key], batch.errors[key] ? 'error' : 'ok', batch.counts[key]));
  const rows = batch.events.map(e => [
    e.source, e.id, e.timeMs, batch.completed[e.source.toLowerCase() as typeof keys[number]],
    e.publishedMs ?? null, e.sourceUpdatedMs ?? null,
  ]);
  // Keep D1 queries bounded, including on initial sync.
  for (let i = 0; i < rows.length; i += 150) {
    statements.push(db.prepare(
      `INSERT INTO feed_receipts
       SELECT value->>0, value->>1, value->>2, value->>3, value->>4, value->>5
       FROM json_each(?) WHERE true
       ON CONFLICT(source, source_id) DO UPDATE SET first_received_ms=excluded.first_received_ms
       WHERE excluded.first_received_ms < feed_receipts.first_received_ms`
    ).bind(JSON.stringify(rows.slice(i, i + 150))));
  }
  await db.batch(statements);
}
