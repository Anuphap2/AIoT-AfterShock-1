"""Audit the frozen high tier from saved walk-forward predictions, without tuning it."""
import json
from pathlib import Path

import numpy as np
import pandas as pd

OUT = Path(__file__).resolve().parent / "output" / "comparison"


def limits(pairs, minute):
    # A watch must arrive strictly earlier than a child. Any matching origin
    # suffices for that child, and any timely child suffices for an origin.
    def missed(key):
        return int((pairs.groupby(key).elapsed_minutes.max() <= minute).sum())
    return {"first_available_min": int(minute), "unreachable_sequences": missed("origin_id"),
            "unreachable_children": missed("child_id")}


def main():
    report = json.loads((OUT / "metrics.json").read_text())
    models = report["walk"]["results"]
    origins = pd.read_csv(OUT / "walk_origins.csv").set_index("event_id")
    if not origins.index.is_unique or len(origins) != report["n"]:
        raise ValueError("Incomplete or duplicated origin set")
    pairs = pd.read_csv(OUT / "walk_events.csv")
    minutes, high = np.array(report["minutes"]), np.array(report["high"])
    active = high < 1
    first = int(minutes[active].min())
    latest = np.searchsorted(minutes, pairs.elapsed_minutes, side="left") - 1
    np.testing.assert_array_equal(np.where(latest >= 0, minutes[latest], 0), pairs.latest_round)
    idx = origins.index.get_indexer(pairs.origin_id)
    if (idx < 0).any():
        raise ValueError("Unknown origin in replay")
    missed = {}
    any_high = np.zeros(len(pairs), bool)
    for name, model in models.items():
        scores = origins[[f"{name}_p_{m}m" for m in minutes]].to_numpy()
        hit = (latest >= 0) & active[latest] & (scores[idx, latest] >= high[latest])
        any_high |= hit
        fn = int((~pd.Series(hit).groupby(pairs.origin_id).any()).sum())
        missed_events = int((~pd.Series(hit).groupby(pairs.child_id).any()).sum())
        observed = model["elevated"]
        if fn != observed["confusion"]["fn"] or missed_events != observed["missed"]:
            raise ValueError(f"{name} replay mismatch")
        missed[name] = {"confusion": observed["confusion"], "missed_children": missed_events}
        if name == "xgb":
            pairs["xgb_high"] = hit
    pairs["any_high"] = any_high
    summary = pairs.groupby("origin_id").agg(
        first_child_min=("elapsed_minutes", "min"), last_child_min=("elapsed_minutes", "max"),
        children=("child_id", "nunique"), xgb_hit=("xgb_high", "any"), any_model_hit=("any_high", "any"))
    summary["reason"] = np.select(
        [summary.xgb_hit, summary.last_child_min <= first],
        ["timely", "no_active_round_before_child"], default="below_high_cutoff")
    deadline = limits(pairs, first)
    seq_n, child_n = len(summary), pairs.child_id.nunique()
    result = dict(start=report["start"], endExclusive=report["endExclusive"], origins=len(origins),
                  positive_sequences=seq_n, unique_children=child_n,
                  allowed_misses=dict(sequences=seq_n // 20, children=child_n // 20),
                  first_enabled_min=first, time_limit=deadline,
                  time_only=[limits(pairs, t) for t in sorted({5, 10, first, first+1, first+5})],
                  xgb_reasons=summary.reason.value_counts().to_dict(),
                  no_model_high_in_time=dict(sequences=int((~summary.any_model_hit).sum()),
                                            children=int((~pairs.groupby("child_id").any_high.any()).sum())),
                  models=missed)
    summary.join(origins[["origin_utc", "main_mag", "fold"]]).to_csv(
        OUT / "elevated_sequences.csv", lineterminator="\n")
    (OUT / "elevated_limits.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print({k: v for k, v in result.items() if k != "models"})


if __name__ == "__main__":
    main()
