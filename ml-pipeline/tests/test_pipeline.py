import json
import subprocess
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "output"


def test_geospatial_assets_exist_and_valid():
    faults = json.loads((OUTPUT / "faults.geojson").read_text(encoding="utf-8"))
    assert faults["type"] == "FeatureCollection"
    dmr = [f for f in faults["features"] if f["properties"].get("source") == "DMR_TH"]
    assert len(dmr) == 16, f"Expected 16 DMR Thailand faults, got {len(dmr)}"

    vs30 = json.loads((OUTPUT / "vs30_grid.json").read_text(encoding="utf-8"))
    assert len(vs30["values"]) == vs30["rows"] * vs30["cols"]
    # Bangkok center (13.7563, 100.5018) must reflect soft clay (< 240 m/s)
    r = int((13.7563 - vs30["latMin"]) / vs30["step"])
    c = int((100.5018 - vs30["lonMin"]) / vs30["step"])
    bkk_vs30 = vs30["values"][r * vs30["cols"] + c]
    assert 140 <= bkk_vs30 <= 240, f"Unexpected Bangkok Vs30: {bkk_vs30}"


def test_model_bundle_size_and_js_execution():
    js_path = OUTPUT / "aftershock_model.js"
    assert js_path.exists()
    assert js_path.stat().st_size < 150 * 1024, "Model JS exceeds 150 KB Cloudflare Worker budget"

    samples = json.loads((OUTPUT / "parity.json").read_text(encoding="utf-8"))
    assert set(samples) == {"1", "6", "12", "24"}
    assert all(len(row) == 12 for data in samples.values() for row in data["inputs"])
    node_script = f"""
        import {{ predictAftershockProb }} from '{js_path.as_uri()}';
        import {{ readFileSync }} from 'node:fs';
        const examples = JSON.parse(readFileSync(0, 'utf8'));
        for (const [hours, {{inputs, scores}}] of Object.entries(examples)) {{
          inputs.forEach((features, i) => {{
            const p = predictAftershockProb(features, Number(hours));
            if (!Number.isFinite(p) || Math.abs(p - scores[i]) > 1e-10) process.exit(2);
          }});
        }}
    """
    subprocess.run(["node", "--input-type=module", "-e", node_script],
                   input=json.dumps(samples), text=True, check=True)
    assert js_path.read_bytes() == (ROOT.parent / "backend-api/src/model/aftershock_model.js").read_bytes()


def test_backtest_metrics_chronological_and_complete():
    report = json.loads((OUTPUT / "backtest_metrics.json").read_text(encoding="utf-8"))
    ds = report["dataset"]
    assert ds["trainDateRange"][1] <= ds["testDateRange"][0], "Chronological split violated"
    assert set(report["byHour"]) == {"1", "6", "12", "24"}
    for models in report["byHour"].values():
        for name in ("RJ89_Baseline", "Bayesian_RJ89", "RandomForest", "XGBoost", "Hybrid"):
            model = models[name]
            cm = model["confusion"]
            assert sum(cm.values()) == ds["testCount"]
            assert model["accuracy"] == (cm["tp"] + cm["tn"]) / ds["testCount"]
            assert model["recall"] == cm["tp"] / (cm["tp"] + cm["fn"])
            assert model["threshold"] == 0.5
            for key in ("brier_score", "log_loss", "roc_auc", "precision", "recall", "f1"):
                assert np.isfinite(models[name][key])


def test_local_history_calendar_boundaries_and_distance():
    import pandas as pd
    import importlib
    from sys import path

    path.insert(0, str(ROOT))
    try:
        pipeline = importlib.import_module("3_train_export")
    finally:
        path.pop(0)
    origin = pd.Timestamp("2024-02-29", tz="UTC")
    start = pd.Timestamp("2022-02-28", tz="UTC").value // 10**6
    end = origin.value // 10**6
    catalog = pd.DataFrame({
        "lat": [0] * 6, "lon": [0, 0, 0, 0, 0, 2], "mag": [7, 5, 4.4, 8, 9, 6],
        "time_ms": [start-1, start, end-1, end, end+1, end-2],
    })
    events = pd.DataFrame({"origin": [origin]*2, "time_ms": [end]*2, "lat": [0,12], "lon": [0,0]})
    assert pipeline.local_history(catalog, events).values.tolist() == [[1, 5], [0, 0]]
