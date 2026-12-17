import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { assignClusterAndRole, deduplicateIncoming, isDuplicateEvent } from './services/dedup';
import { fetchAllFeeds } from './services/fetcher';
import { backtestMetrics, modelParams, runHybridPrediction } from './services/mlInference';
import type { QuakeSource, SequenceRecord, StoredQuake, TectonicRegime } from './types';

const app = new Hono<{ Bindings: Env }>();

app.use(
  '/api/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
  })
);

function logJson(level: 'info' | 'error', payload: Record<string, unknown>): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, ...payload });
  if (level === 'error') console.error(line);
  else console.log(line);
}

function validateLatLon(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return 'Latitude must be between -90 and 90';
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) return 'Longitude must be between -180 and 180';
  return null;
}

interface QuakeRow {
  id: string;
  source: string;
  merged_sources: string;
  mag: number;
  mag_type: string;
  lat: number;
  lon: number;
  depth: number;
  place: string;
  time_ms: number;
  updated_ms: number;
  cluster_id: string | null;
  role: string;
  is_provisional: number;
  detail_url: string | null;
}

interface SequenceRow {
  cluster_id: string;
  mainshock_id: string;
  main_mag: number;
  lat: number;
  lon: number;
  depth: number;
  tectonic_regime: string;
  watch_until_ms: number;
  updated_ms: number;
  escalation_history: string;
}

function rowToQuake(row: QuakeRow): StoredQuake {
  let merged: string[] = [row.source];
  try {
    const parsed = JSON.parse(row.merged_sources);
    if (Array.isArray(parsed) && parsed.length > 0) merged = parsed;
  } catch {
    // keep default
  }
  return {
    id: row.id,
    source: row.source as QuakeSource,
    mergedSources: merged,
    mag: row.mag,
    magType: row.mag_type,
    lat: row.lat,
    lon: row.lon,
    depth: row.depth,
    place: row.place,
    timeMs: row.time_ms,
    updatedMs: row.updated_ms,
    clusterId: row.cluster_id,
    role: row.role as StoredQuake['role'],
    isProvisional: row.is_provisional === 1,
    detailUrl: row.detail_url ?? undefined,
  };
}

function rowToSequence(row: SequenceRow): SequenceRecord {
  let history = [];
  try {
    history = JSON.parse(row.escalation_history);
  } catch {
    history = [];
  }
  return {
    clusterId: row.cluster_id,
    mainshockId: row.mainshock_id,
    mainMag: row.main_mag,
    lat: row.lat,
    lon: row.lon,
    depth: row.depth,
    tectonicRegime: row.tectonic_regime as TectonicRegime,
    watchUntilMs: row.watch_until_ms,
    updatedMs: row.updated_ms,
    escalationHistory: Array.isArray(history) ? history : [],
  };
}

export async function runIngestionCycle(env: Env): Promise<{
  inserted: number;
  merged: number;
  counts: { usgs: number; emsc: number; tmd: number };
  errors: Record<string, string>;
}> {
  const nowMs = Date.now();
  const fetched = await fetchAllFeeds();
  const dedupedBatch = deduplicateIncoming(fetched.events);

  // Load recent existing quakes (last 48h) and active sequences for cross-cycle dedup & clustering
  const recentRows = await env.DB.prepare(
    'SELECT * FROM earthquakes WHERE time_ms >= ? ORDER BY time_ms DESC LIMIT 400'
  )
    .bind(nowMs - 48 * 3_600_000)
    .all<QuakeRow>();
  const existingRecent = (recentRows.results ?? []).map(rowToQuake);

  const seqRows = await env.DB.prepare(
    'SELECT * FROM sequences WHERE watch_until_ms >= ? ORDER BY main_mag DESC LIMIT 100'
  )
    .bind(nowMs - 7 * 86_400_000)
    .all<SequenceRow>();
  const activeSequences = (seqRows.results ?? []).map(rowToSequence);

  let inserted = 0;
  let merged = 0;

  for (const ev of dedupedBatch) {
    const dup = existingRecent.find((ex) => ex.id === ev.id || isDuplicateEvent(ex, ev));
    if (dup) {
      const unionSources = Array.from(new Set([...dup.mergedSources, ...ev.mergedSources]));
      if (unionSources.length !== dup.mergedSources.length || ev.updatedMs > dup.updatedMs) {
        await env.DB.prepare(
          'UPDATE earthquakes SET merged_sources = ?, updated_ms = ? WHERE id = ?'
        )
          .bind(JSON.stringify(unionSources), Math.max(dup.updatedMs, ev.updatedMs), dup.id)
          .run();
        dup.mergedSources = unionSources;
        merged++;
      }
      continue;
    }

    const decision = assignClusterAndRole(ev, activeSequences);
    ev.clusterId = decision.clusterId;
    ev.role = decision.role;

    if (decision.reclassifyClusterToForeshock && decision.escalatedSequence) {
      await env.DB.prepare(
        "UPDATE earthquakes SET role = 'foreshock' WHERE cluster_id = ? AND time_ms < ?"
      )
        .bind(decision.clusterId, ev.timeMs)
        .run();

      const seq = decision.escalatedSequence;
      await env.DB.prepare(
        `UPDATE sequences
         SET mainshock_id = ?, main_mag = ?, lat = ?, lon = ?, depth = ?,
             tectonic_regime = ?, watch_until_ms = ?, updated_ms = ?, escalation_history = ?
         WHERE cluster_id = ?`
      )
        .bind(
          seq.mainshockId,
          seq.mainMag,
          seq.lat,
          seq.lon,
          seq.depth,
          seq.tectonicRegime,
          seq.watchUntilMs,
          seq.updatedMs,
          JSON.stringify(seq.escalationHistory),
          seq.clusterId
        )
        .run();

      const idx = activeSequences.findIndex((s) => s.clusterId === seq.clusterId);
      if (idx >= 0) activeSequences[idx] = seq;
    } else if (decision.newSequence) {
      const seq = decision.newSequence;
      await env.DB.prepare(
        `INSERT OR REPLACE INTO sequences
         (cluster_id, mainshock_id, main_mag, lat, lon, depth, tectonic_regime, watch_until_ms, updated_ms, escalation_history)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          seq.clusterId,
          seq.mainshockId,
          seq.mainMag,
          seq.lat,
          seq.lon,
          seq.depth,
          seq.tectonicRegime,
          seq.watchUntilMs,
          seq.updatedMs,
          JSON.stringify(seq.escalationHistory)
        )
        .run();
      activeSequences.push(seq);
    }

    await env.DB.prepare(
      `INSERT OR IGNORE INTO earthquakes
       (id, source, merged_sources, mag, mag_type, lat, lon, depth, place, time_ms, updated_ms, cluster_id, role, is_provisional, detail_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        ev.id,
        ev.source,
        JSON.stringify(ev.mergedSources),
        ev.mag,
        ev.magType,
        ev.lat,
        ev.lon,
        ev.depth,
        ev.place,
        ev.timeMs,
        ev.updatedMs,
        ev.clusterId,
        ev.role,
        ev.isProvisional ? 1 : 0,
        ev.detailUrl ?? null
      )
      .run();

    existingRecent.push(ev);
    inserted++;
  }

  const status =
    Object.keys(fetched.errors).length === 0
      ? 'ok'
      : fetched.events.length > 0
        ? 'partial'
        : 'fallback_cached';

  await env.DB.prepare(
    `INSERT INTO ingestion_runs
     (ran_at_ms, usgs_count, emsc_count, tmd_count, inserted_count, merged_count, status, error_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      nowMs,
      fetched.counts.usgs,
      fetched.counts.emsc,
      fetched.counts.tmd,
      inserted,
      merged,
      status,
      Object.keys(fetched.errors).length ? JSON.stringify(fetched.errors) : null
    )
    .run();

  logJson('info', {
    message: 'ingestion_cycle_complete',
    status,
    counts: fetched.counts,
    inserted,
    merged,
    errors: fetched.errors,
  });

  return { inserted, merged, counts: fetched.counts, errors: fetched.errors };
}

app.get('/api/health', async (c) => {
  const countRow = await c.env.DB.prepare('SELECT COUNT(*) as total FROM earthquakes').first<{
    total: number;
  }>();
  const lastRun = await c.env.DB.prepare(
    'SELECT * FROM ingestion_runs ORDER BY ran_at_ms DESC LIMIT 1'
  ).first<{
    ran_at_ms: number;
    status: string;
    usgs_count: number;
    emsc_count: number;
    tmd_count: number;
    error_json: string | null;
  }>();

  return c.json({
    status: 'ok',
    service: 'asean-aftershock-api',
    model: modelParams.selectedModel,
    mcEstimated: modelParams.mcEstimated,
    storedEvents: countRow?.total ?? 0,
    lastIngestion: lastRun
      ? {
          ranAtMs: lastRun.ran_at_ms,
          status: lastRun.status,
          counts: {
            usgs: lastRun.usgs_count,
            emsc: lastRun.emsc_count,
            tmd: lastRun.tmd_count,
          },
          errors: lastRun.error_json ? JSON.parse(lastRun.error_json) : {},
        }
      : null,
  });
});

app.post('/api/sync', async (c) => {
  try {
    const result = await runIngestionCycle(c.env);
    return c.json({ status: 'ok', ...result });
  } catch (err) {
    logJson('error', { message: 'manual_sync_failed', error: String(err) });
    return c.json({ status: 'error', message: 'External feed sync failed; cached D1 data remains available.' }, 502);
  }
});

app.get('/api/quakes', async (c) => {
  const hours = Math.min(720, Math.max(1, Number(c.req.query('hours') ?? 168)));
  const minMag = Math.max(0, Number(c.req.query('minMag') ?? 2.0));
  const limit = Math.min(300, Math.max(1, Number(c.req.query('limit') ?? 120)));
  const sinceMs = Date.now() - hours * 3_600_000;

  let rows = await c.env.DB.prepare(
    'SELECT * FROM earthquakes WHERE time_ms >= ? AND mag >= ? ORDER BY time_ms DESC LIMIT ?'
  )
    .bind(sinceMs, minMag, limit)
    .all<QuakeRow>();

  // If D1 is completely empty on first startup, trigger a safe live fetch once
  if ((rows.results?.length ?? 0) === 0) {
    const total = await c.env.DB.prepare('SELECT COUNT(*) as total FROM earthquakes').first<{ total: number }>();
    if ((total?.total ?? 0) === 0) {
      try {
        await runIngestionCycle(c.env);
        rows = await c.env.DB.prepare(
          'SELECT * FROM earthquakes WHERE time_ms >= ? AND mag >= ? ORDER BY time_ms DESC LIMIT ?'
        )
          .bind(sinceMs, minMag, limit)
          .all<QuakeRow>();
      } catch (err) {
        logJson('error', { message: 'bootstrap_sync_failed', error: String(err) });
      }
    }
  }

  const events = (rows.results ?? []).map(rowToQuake);
  const last24hMs = Date.now() - 24 * 3_600_000;
  const recent24h = events.filter((e) => e.timeMs >= last24hMs);

  const lastRun = await c.env.DB.prepare(
    'SELECT ran_at_ms, status FROM ingestion_runs ORDER BY ran_at_ms DESC LIMIT 1'
  ).first<{ ran_at_ms: number; status: string }>();

  return c.json({
    events,
    stale: !lastRun || Date.now() - lastRun.ran_at_ms > 20 * 60_000 || lastRun.status === 'fallback_cached',
    lastSyncedMs: lastRun?.ran_at_ms ?? null,
    mcEstimated: modelParams.mcEstimated,
    cumulativeCounts24h: {
      note: 'ยอดนับสะสมซ้อนกัน (Cumulative) ห้ามนำแต่ละระดับขนาดมาบวกกัน และสะท้อนเฉพาะเหตุการณ์ที่เครือข่ายตรวจพบ',
      m2Plus: recent24h.filter((e) => e.mag >= 2.0).length,
      m3Plus: recent24h.filter((e) => e.mag >= 3.0).length,
      m4Plus: recent24h.filter((e) => e.mag >= 4.0).length,
      m5Plus: recent24h.filter((e) => e.mag >= 5.0).length,
    },
  });
});

app.get('/api/aftershock/:id', async (c) => {
  const id = c.req.param('id');
  const userLat = Number(c.req.query('userLat') ?? 13.7563);
  const userLon = Number(c.req.query('userLon') ?? 100.5018);
  const latLonErr = validateLatLon(userLat, userLon);
  if (latLonErr) return c.json({ error: latLonErr }, 400);

  const row = await c.env.DB.prepare('SELECT * FROM earthquakes WHERE id = ?').bind(id).first<QuakeRow>();
  if (!row) return c.json({ error: 'Earthquake event not found' }, 404);

  const quake = rowToQuake(row);
  let observedCount = 0;
  let maxObsMag = 0;

  if (quake.clusterId) {
    const asRows = await c.env.DB.prepare(
      'SELECT mag FROM earthquakes WHERE cluster_id = ? AND id != ? AND time_ms > ?'
    )
      .bind(quake.clusterId, quake.id, quake.timeMs)
      .all<{ mag: number }>();
    const list = asRows.results ?? [];
    observedCount = list.length;
    maxObsMag = list.reduce((mx, r) => Math.max(mx, r.mag), 0);
  }

  const prediction = runHybridPrediction({
    mode: 'live',
    id: quake.id,
    mag: quake.mag,
    magType: quake.magType,
    lat: quake.lat,
    lon: quake.lon,
    depth: quake.depth,
    place: quake.place,
    timeMs: quake.timeMs,
    observedAftershocksCount: observedCount,
    observedMaxAftershockMag: maxObsMag,
    userLat,
    userLon,
  });

  return c.json(prediction);
});

app.post('/api/predict', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const mag = Number(body.mag);
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  const depth = Number(body.depth ?? 10);
  const userLat = Number(body.userLat ?? 13.7563);
  const userLon = Number(body.userLon ?? 100.5018);
  const vp = body.vpKmPerSec !== undefined ? Number(body.vpKmPerSec) : 6.0;
  const vs = body.vsKmPerSec !== undefined ? Number(body.vsKmPerSec) : 3.5;

  if (!Number.isFinite(mag) || mag < 1.0 || mag > 9.5) {
    return c.json({ error: 'Magnitude must be between 1.0 and 9.5' }, 400);
  }
  if (!Number.isFinite(depth) || depth < 0 || depth > 700) {
    return c.json({ error: 'Depth must be between 0 and 700 km' }, 400);
  }
  const evErr = validateLatLon(lat, lon);
  if (evErr) return c.json({ error: `Event ${evErr}` }, 400);
  const usrErr = validateLatLon(userLat, userLon);
  if (usrErr) return c.json({ error: `User ${usrErr}` }, 400);
  if (!Number.isFinite(vp) || !Number.isFinite(vs) || vs <= 0 || vp <= vs) {
    return c.json({ error: 'Wave velocities must satisfy Vp > Vs > 0' }, 400);
  }

  const prediction = runHybridPrediction({
    mode: body.mode === 'simulation' ? 'simulation' : 'live',
    id: String(body.id ?? `req_${Date.now()}`),
    mag,
    magType: String(body.magType ?? 'Mw'),
    lat,
    lon,
    depth,
    place: String(body.place ?? 'Custom Coordinate'),
    timeMs: Number.isFinite(Number(body.timeMs)) ? Number(body.timeMs) : Date.now() - 3_600_000,
    regime: body.regime === 'crustal' || body.regime === 'subduction' ? body.regime : undefined,
    observedAftershocksCount: Number(body.observedAftershocksCount ?? 0),
    observedMaxAftershockMag: Number(body.observedMaxAftershockMag ?? 0),
    observationHours: body.observationHours !== undefined ? Number(body.observationHours) : undefined,
    distToFaultKm: body.distToFaultKm !== undefined ? Number(body.distToFaultKm) : undefined,
    userLat,
    userLon,
    vpKmPerSec: vp,
    vsKmPerSec: vs,
    systemLatencySec: body.systemLatencySec !== undefined ? Number(body.systemLatencySec) : 5.0,
  });

  return c.json(prediction);
});

app.post('/api/simulate', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }
  const mag = Number(body.mag);
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  const depth = Number(body.depth ?? 10);
  const userLat = Number(body.userLat ?? 13.7563);
  const userLon = Number(body.userLon ?? 100.5018);
  const vp = body.vpKmPerSec !== undefined ? Number(body.vpKmPerSec) : 6.0;
  const vs = body.vsKmPerSec !== undefined ? Number(body.vsKmPerSec) : 3.5;
  const systemLatencySec = body.systemLatencySec !== undefined ? Number(body.systemLatencySec) : 5.0;

  if (!Number.isFinite(mag) || mag < 2.0 || mag > 9.5) {
    return c.json({ error: 'Magnitude must be between 2.0 and 9.5' }, 400);
  }
  if (!Number.isFinite(depth) || depth < 0 || depth > 700) {
    return c.json({ error: 'Depth must be between 0 and 700 km' }, 400);
  }
  const evErr = validateLatLon(lat, lon);
  if (evErr) return c.json({ error: `Event ${evErr}` }, 400);
  const usrErr = validateLatLon(userLat, userLon);
  if (usrErr) return c.json({ error: `User ${usrErr}` }, 400);
  if (!Number.isFinite(vp) || !Number.isFinite(vs) || vs <= 0 || vp <= vs) {
    return c.json({ error: 'Wave velocities must satisfy Vp > Vs > 0' }, 400);
  }
  if (!Number.isFinite(systemLatencySec) || systemLatencySec < 0) {
    return c.json({ error: 'System latency must be non-negative' }, 400);
  }

  const injected: number[] = Array.isArray(body.injectedAftershocks)
    ? body.injectedAftershocks.map(Number).filter((m: number) => Number.isFinite(m) && m >= 1.0)
    : [];
  const obsHours = Math.max(0.5, Number(body.observationHours ?? 6));
  const simElapsedSec = Math.max(0, Number(body.elapsedSec ?? 8));

  // Check if an injected event is larger than initial mainshock -> Foreshock Escalation!
  const maxInjected = injected.reduce((mx, m) => Math.max(mx, m), 0);
  let effectiveMag = mag;
  let escalated = false;
  let escalationNote: string | null = null;
  if (maxInjected > mag + 0.1) {
    escalated = true;
    escalationNote = `ตรวจพบเหตุการณ์จำลองขนาด M${maxInjected.toFixed(1)} ใหญ่กว่าลูกแรก M${mag.toFixed(1)} ระบบปรับสถานะลูกแรกเป็น Foreshock และใช้ M${maxInjected.toFixed(1)} เป็น Mainshock ชั่วคราวใหม่`;
    effectiveMag = maxInjected;
  }

  const nowMs = Date.now();
  const prediction = runHybridPrediction({
    mode: 'simulation',
    id: String(body.id ?? 'sim_scenario'),
    mag: effectiveMag,
    magType: String(body.magType ?? 'Mw'),
    lat,
    lon,
    depth,
    place: String(body.place ?? 'Simulated Scenario'),
    timeMs: nowMs - simElapsedSec * 1000,
    regime: body.regime === 'crustal' || body.regime === 'subduction' ? body.regime : undefined,
    observedAftershocksCount: injected.length,
    observedMaxAftershockMag: maxInjected,
    observationHours: obsHours,
    userLat,
    userLon,
    vpKmPerSec: vp,
    vsKmPerSec: vs,
    systemLatencySec,
    nowMs,
  });

  return c.json({
    ...prediction,
    simulationMeta: {
      injectedCount: injected.length,
      escalated,
      escalationNote,
    },
  });
});

app.get('/api/iot/status', async (c) => {
  const lat = Number(c.req.query('lat') ?? 13.7563);
  const lon = Number(c.req.query('lon') ?? 100.5018);
  const latLonErr = validateLatLon(lat, lon);
  if (latLonErr) return c.json({ error: latLonErr }, 400);

  // Pick the most impactful recent event (last 72h, M >= 3.5) for compact IoT polling
  const sinceMs = Date.now() - 72 * 3_600_000;
  const rows = await c.env.DB.prepare(
    'SELECT * FROM earthquakes WHERE time_ms >= ? AND mag >= 3.5 ORDER BY mag DESC, time_ms DESC LIMIT 10'
  )
    .bind(sinceMs)
    .all<QuakeRow>();

  const candidates = (rows.results ?? []).map(rowToQuake);
  if (candidates.length === 0) {
    return c.json({
      level: 0,
      label: 'NORMAL',
      led: 'GREEN',
      buzzer: 0,
      eventId: null,
      mag: 0,
      magType: '-',
      distKm: 0,
      mmi: 1.0,
      asProb24hM4: 0,
      updatedMs: Date.now(),
    });
  }

  // Evaluate each candidate at device location and choose highest MMI impact
  let top = runHybridPrediction({
    mode: 'live',
    id: candidates[0].id,
    mag: candidates[0].mag,
    magType: candidates[0].magType,
    lat: candidates[0].lat,
    lon: candidates[0].lon,
    depth: candidates[0].depth,
    place: candidates[0].place,
    timeMs: candidates[0].timeMs,
    userLat: lat,
    userLon: lon,
  });

  for (let i = 1; i < candidates.length; i++) {
    const cand = runHybridPrediction({
      mode: 'live',
      id: candidates[i].id,
      mag: candidates[i].mag,
      magType: candidates[i].magType,
      lat: candidates[i].lat,
      lon: candidates[i].lon,
      depth: candidates[i].depth,
      place: candidates[i].place,
      timeMs: candidates[i].timeMs,
      userLat: lat,
      userLon: lon,
    });
    if (cand.siteImpact.estimatedMmi > top.siteImpact.estimatedMmi) {
      top = cand;
    }
  }

  const ledMap = ['GREEN', 'YELLOW', 'ORANGE', 'RED'] as const;
  return c.json({
    level: top.siteImpact.alertLevel,
    label: top.siteImpact.alertLabel,
    led: ledMap[top.siteImpact.alertLevel],
    buzzer: top.siteImpact.alertLevel >= 2 ? top.siteImpact.alertLevel : 0,
    eventId: top.event.id,
    place: top.event.place,
    mag: top.event.mag,
    magType: top.event.magType,
    distKm: top.siteImpact.epicentralDistKm,
    mmi: top.siteImpact.estimatedMmi,
    asProb24hM4: top.mlComparison.hybridProb24hM4,
    updatedMs: Date.now(),
  });
});

app.get('/api/metrics/backtest', (c) => {
  return c.json(backtestMetrics);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runIngestionCycle(env).catch((err) => {
        logJson('error', { message: 'cron_ingestion_failed', error: String(err) });
      })
    );
  },
} satisfies ExportedHandler<Env>;

export { app };
