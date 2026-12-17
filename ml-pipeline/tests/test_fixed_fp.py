import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import audit_fixed_fp as audit  # noqa: E402


def test_history_excludes_future_and_preserves_calendar_boundary():
    now = pd.Timestamp("2024-02-29", tz="UTC").value // 1_000_000
    start = pd.Timestamp("2022-02-28", tz="UTC").value // 1_000_000
    df = pd.DataFrame(dict(time_ms=[start - 1, start, now - 1, now, now + 1],
                           lat=0., lon=0., depth=10., mag=4.2))
    origins = pd.DataFrame([dict(time_ms=now, lat=0., lon=0., depth_km=10.)])
    np.testing.assert_allclose(audit.spatial_history(df, origins), np.log1p([[2, 2, 1, 1, 2]]))


def test_fixed_cutoffs_and_independent_counts():
    output = ROOT / "output"
    report = json.loads((output / "fixed_fp.json").read_text())
    ref = json.loads((output / "watch_report.json").read_text())
    assert report["referenceSha256"] == audit.digest(audit.REPORT)
    assert report["results"]["baseline"]["delays"] == ref["delays"]
    for k in ("low", "high"):
        assert report[k] == [r[k] for r in ref["rounds"]]
    origins = pd.read_csv(output / "fixed_fp_sequences.csv")
    events = pd.read_csv(output / "fixed_fp_events.csv")
    assert origins.event_id.nunique() == len(origins) == ref["n"]
    assert (events.latest_round < events.elapsed_minutes).all()
    assert (events.latest_round == 0).equals(events.elapsed_minutes <= 5)
    for name, result in report["results"].items():
        r = result["delays"]["0"]
        pred = origins.set_index("event_id")[name]
        assert pred.value_counts().to_dict() == {k.upper(): v for k, v in r["confusion"].items()}
        assert events.child_id.nunique() == r["events"]
        assert events[events[name] == 1].child_id.nunique() == r["covered"]
        assert set(events[events[name] == 1].origin_id) == set(pred[pred == "TP"].index)
        assert set(events.origin_id) == set(pred[pred.isin(["TP", "FN"])].index)
        for minute, cutoff in zip(report["minutes"], report["low"], strict=True):
            rows = events[events.latest_round == minute]
            probs = origins.set_index("event_id")[f"{name}_p_{minute}m"]
            np.testing.assert_array_equal(rows[name], rows.origin_id.map(probs) >= cutoff)
