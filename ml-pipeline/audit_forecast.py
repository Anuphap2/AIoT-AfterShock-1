"""Check active Python/Worker feature and forecast parity on recent historical events.
Run with uv run python audit_forecast.py after installing backend dependencies.
No writes or network requests. Scores here are parity checks, not test metrics.
"""
import importlib
import json
import subprocess

import numpy as np
import pandas as pd

p = importlib.import_module("3_train_export")
REPLAY = """
import { buildSync } from 'esbuild';
import { readFileSync } from 'node:fs';
const bundle = buildSync({
  entryPoints: ['src/services/mlInference.ts'], bundle: true,
  write: false, platform: 'node', format: 'esm'
}).outputFiles[0].contents;
const {runHybridPrediction} = await import('data:text/javascript;base64,'+Buffer.from(bundle).toString('base64'));
const rows = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify(rows.map(r => {
  const { mlComparison: result } = runHybridPrediction({
    mode:'live', id:'audit', place:'replay', lat:r.lat, lon:r.lon, mag:r.main_mag, depth:r.depth_km,
    timeMs:r.time_ms, nowMs:r.time_ms+r.hour*3600000, userLat:13.7563, userLon:100.5018,
    observedAftershocksCount:r.early_as_count, observedMaxAftershockMag:r.early_max_as_mag
  });
  return [result.history.count, result.history.maxMag, result.rfProb24hM4, result.hybridProb24hM4];
})));
"""


def main():
    catalog = pd.read_csv(p.RAW_CSV)
    df = catalog.loc[catalog.source == "USGS"]
    grid = json.loads(p.VS30_JSON.read_text(encoding="utf-8"))
    tree = p.load_fault_vertex_tree(p.FAULTS_GEOJSON)
    end = (pd.to_datetime(df.time_ms.max(), unit="ms", utc=True)
           - pd.Timedelta(hours=48)).floor("D")
    for hour in p.WINDOWS:
        rows, _ = p.build_sequence_dataset(df, tree, grid, obs_hours=hour)
        frame = rows.join(df.set_index("id")[["lat", "lon"]], on="event_id", validate="one_to_one")
        frame["origin"] = pd.to_datetime(frame.time_ms, unit="ms", utc=True)
        frame = frame.loc[(frame.origin >= end - pd.DateOffset(years=2)) & (frame.origin < end)]
        frame = frame.join(p.local_history(df, frame))
        forest = p.forest().fit(frame[p.FEATURE_COLUMNS].to_numpy(float), frame.y_aftershock_m4_24h)
        recent = frame.loc[frame.origin >= end - pd.Timedelta(days=50)].copy()
        recent["hour"] = hour
        rf = np.clip(forest.predict_proba(recent[p.FEATURE_COLUMNS].to_numpy(float))[:, 1], .001, .995)
        hybrid = np.clip(.6 * recent.bayesian_prob_24h + .4 * rf, .001, .995)
        result = subprocess.run(
            ["node", "--input-type=module", "-e", REPLAY], cwd=p.BACKEND_MODEL_DIR.parents[1],
            input=recent.drop(columns=["origin"]).to_json(orient="records", double_precision=15),
            text=True, stdout=subprocess.PIPE, check=True,
        )
        actual = np.array(json.loads(result.stdout), dtype=float)
        np.testing.assert_allclose(actual[:, :2], recent[p.HISTORY].to_numpy())
        np.testing.assert_allclose(actual[:, 2:], np.column_stack([rf, hybrid]), atol=0.000051)
        print(f"+{hour}h: {len(recent)} matching history, RF and hybrid predictions")


if __name__ == "__main__":
    main()
