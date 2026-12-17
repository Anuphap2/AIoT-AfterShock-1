import json
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import audit_elevated as audit  # noqa: E402


def test_first_enabled_round_requires_strict_lead_time():
    pairs = pd.DataFrame({"origin_id": ["A", "B", "B", "C"],
                          "child_id": ["x", "x", "y", "z"],
                          "elapsed_minutes": [15., 16., 12., 1.]})
    # x is still reachable via B, although A is already too late.
    assert audit.limits(pairs, 15) == dict(first_available_min=15, unreachable_sequences=2,
                                         unreachable_children=2)


def test_saved_high_tier_reasons():
    report = json.loads((audit.OUT / "elevated_limits.json").read_text())
    rows = pd.read_csv(audit.OUT / "elevated_sequences.csv")
    cm = report["models"]["xgb"]["confusion"]
    assert rows.origin_id.nunique() == len(rows) == cm["tp"] + cm["fn"]
    assert int(rows.xgb_hit.sum()) == cm["tp"]
    assert not (rows.xgb_hit & ~rows.any_model_hit).any()
    assert report["no_model_high_in_time"]["sequences"] == int((~rows.any_model_hit).sum())
    assert report["time_limit"]["unreachable_sequences"] == int(
        (rows.last_child_min <= report["first_enabled_min"]).sum())
