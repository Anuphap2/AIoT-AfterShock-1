import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.integrate import dblquad

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import compare_watch as compare  # noqa: E402
import spatial_etas as sp  # noqa: E402


def test_disk_integral():
    assert np.isclose(sp.disk_mass(5., 0., 4.), 25/29)
    for offset in [2., 8.]:
        area, _ = dblquad(lambda angle, r: 4 * r / (
            np.pi * (r*r + offset**2 - 2*r*offset*np.cos(angle) + 4)**2
        ), 0., 5., 0., 2*np.pi)
        assert np.isclose(area, sp.disk_mass(5., offset, 4.))


def test_spatial_features_exclude_future_parents():
    origin = np.array([[1., 0., 0.]])
    loc = sp.Geometry(15., np.repeat(origin, 3, axis=0), np.empty((0, 3)))
    seq = (5., np.array([1, 2]), np.array([5., 5.01]), np.array([4.2, 8.]))
    temporal = dict(mu=.01, k=.1, alpha=.8, c=.03, decay=1.)
    kernel = dict(D=25., gamma=1.)
    full = sp.features(seq, loc, temporal, kernel)
    earlier = sp.features((5., *[a[:1] for a in seq[1:]]),
                          sp.Geometry(15., loc.positions[:2], loc.prior), temporal, kernel)
    np.testing.assert_allclose(full[0], earlier[0], atol=1e-12)
    assert full[1, 0] > earlier[1, 0]


def test_strict_48_hour_gap():
    start = pd.Timestamp("2026-01-01", tz="UTC")
    cutoff = start - pd.Timedelta(hours=48)
    end = start + pd.DateOffset(months=3)
    timestamps = pd.Series([cutoff - pd.DateOffset(years=2), cutoff - pd.Timedelta(seconds=1),
                            cutoff, start, end])
    tr, te = compare.partition(timestamps, start, end)
    np.testing.assert_array_equal(tr, [0, 1])
    np.testing.assert_array_equal(te, [3])


def test_both_constraints_and_minimum_fp():
    def row(fp, fn, missed):
        return {"delays": {"0": {"events": 100, "missed": missed,
                                 "confusion": {"fp": fp, "fn": fn, "tp": 100 - fn}}}}
    assert compare.ranked({"bad_seq": row(1, 6, 5), "best": row(7, 5, 5),
                           "other": row(10, 4, 4), "bad_events": row(2, 4, 6)}) == ["best", "other"]


def test_saved_replays():
    folder = compare.OUT
    report = json.loads((folder / "metrics.json").read_text())
    ref = json.loads(compare.audit.REPORT.read_text())
    for key in ("low", "high"):
        assert report[key] == [r[key] for r in ref["rounds"]]
    assert report["fixed"]["results"]["baseline"]["delays"] == ref["delays"]
    for protocol, count in [("fixed", 1), ("walk", 8)]:
        origins = pd.read_csv(folder / f"{protocol}_origins.csv").set_index("event_id")
        events = pd.read_csv(folder / f"{protocol}_events.csv")
        assert len(origins) == origins.index.nunique() == report["n"]
        assert (events.elapsed_minutes > events.latest_round).all()
        assert len(report[protocol]["logs"]) == count
        for fold, info in enumerate(report[protocol]["logs"], 1):
            left = pd.Timestamp(info["start"], tz="UTC")
            right = pd.Timestamp(info["endExclusive"], tz="UTC")
            cutoff = pd.Timestamp(info["trainEndExclusive"], tz="UTC")
            assert left - cutoff == pd.Timedelta(hours=48)
            assert cutoff - pd.DateOffset(years=2) == pd.Timestamp(info["trainStart"], tz="UTC")
            dates = pd.to_datetime(origins.loc[origins.fold == fold, "origin_utc"], format="ISO8601")
            assert len(dates) == info["test"] and dates.min() >= left and dates.max() < right
        for name, result in report[protocol]["results"].items():
            summary = result["delays"]["0"]
            assert origins[name].str.lower().value_counts().to_dict() == summary["confusion"]
            assert events.child_id.nunique() == summary["events"]
            assert events.loc[events[name] == 1, "child_id"].nunique() == summary["covered"]
            assert set(events.loc[events[name] == 1, "origin_id"]) == set(origins.index[origins[name] == "TP"])
            for minute, low in zip(report["minutes"], report["low"], strict=True):
                rows = events.loc[events.latest_round == minute]
                p = rows.origin_id.map(origins[f"{name}_p_{minute}m"])
                np.testing.assert_array_equal(rows[name], p >= low)


def test_first_quarter_matches_single_fit():
    fixed, walk = [pd.read_csv(compare.OUT / f"{mode}_origins.csv").set_index("event_id")
                   for mode in ("fixed", "walk")]
    assert fixed.index.equals(walk.index)
    first = walk.index[walk.fold == 1]
    columns = [c for c in walk.columns if "_p_" in c]
    np.testing.assert_allclose(fixed.loc[first, columns], walk.loc[first, columns], atol=1e-10)


def test_exported_ranking_and_all_rounds():
    frame = pd.read_csv(compare.OUT / "summary.csv")
    rounds = pd.read_csv(compare.OUT / "rounds.csv")
    assert len(rounds) == 2 * len(compare.NAMES) * 2 * 7
    assert (rounds[["tn", "tp", "fp", "fn"]].sum(axis=1) == 1120).all()
    for mode in ("fixed", "walk"):
        full = frame[(frame.protocol == mode) & (frame.period == "full") & (frame.delay_min == 0)]
        assert len(full) == len(compare.NAMES)
        expected = full[(full.missed_seq_pct <= 5) & (full.missed_event_pct <= 5)]
        best = expected.sort_values(["fp", "model"]).model.tolist()
        report = json.loads((compare.OUT / "metrics.json").read_text())
        assert best == report[mode]["qualifiedByFP"]
