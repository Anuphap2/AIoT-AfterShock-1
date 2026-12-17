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

    # Execute exported ES module in Node.js to verify valid JS and bounded probability
    sample = [6.3, 10.0, 5.0, 290.0, 0, 0, 8, 4.9, 0.72, 0.85]
    node_script = (
        f"import {{ predictAftershockProb }} from '{js_path.as_uri()}';\n"
        f"const p = predictAftershockProb({json.dumps(sample)});\n"
        f"if (!Number.isFinite(p) || p <= 0 || p >= 1) process.exit(2);\n"
        f"console.log(p);\n"
    )
    res = subprocess.run(
        ["node", "--input-type=module", "-e", node_script],
        capture_output=True,
        text=True,
        check=True,
    )
    prob = float(res.stdout.strip())
    assert 0.0 < prob < 1.0


def test_backtest_metrics_chronological_and_complete():
    report = json.loads((OUTPUT / "backtest_metrics.json").read_text(encoding="utf-8"))
    ds = report["dataset"]
    assert ds["trainDateRange"][1] <= ds["testDateRange"][0], "Chronological split violated"
    for model_name in ("RJ89_Baseline", "Bayesian_RJ89", "RandomForest", "XGBoost"):
        m = report["models"][model_name]
        for key in ("brier_score", "log_loss", "roc_auc", "precision", "recall", "f1", "mae_count"):
            assert key in m and np.isfinite(m[key])
