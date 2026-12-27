"""The 10-year back-test must not use ETAS parameters fitted on its own test years."""
import json
from pathlib import Path

import numpy as np
import pandas as pd

import eval_ten_year_backtest as ten
import spatial_etas as sp
import train_watch as w
from elevated_data import END, GAP, MINUTES

REPORT = Path(__file__).parents[1] / "output" / "ten_year_backtest_report.json"


def test_cutoff_precedes_first_validation_year():
    ten_start = END - pd.DateOffset(years=10)
    first_validation = ten_start - GAP - pd.DateOffset(years=1)
    assert ten.etas_cutoff(ten_start) + GAP <= first_validation


def test_report_etas_window_ends_before_test_and_validation():
    report = json.loads(REPORT.read_text(encoding="utf-8"))
    end = pd.Timestamp(report["etas"]["trainEndExclusive"])
    assert end + GAP <= pd.Timestamp(report["start"]) - GAP - pd.DateOffset(years=1)
    for key in ("baseline10y", "policyV8_10y", "watch10y"):
        assert sum(report[key][c] for c in ("tp", "fp", "fn", "tn")) == report["n"]


def test_replace_etas_changes_only_etas_columns_and_keeps_input():
    temporal = dict(mu=1e-6, k=.02, alpha=.4, c=.02, decay=1.2)
    kernel = dict(D=80., gamma=.6)
    seq = (5.5, np.array([0]), np.array([4.]), np.array([4.2]))
    xyz = w.p.latlon_to_unit_xyz(np.array([10., 10.1]), np.array([95., 95.1]))
    loc = sp.Geometry(30., xyz, np.array([[-3., 4.5, 20.]]))
    x = np.full((1, len(MINUTES), 27), 7.)
    out = ten.replace_etas(x, [seq], [loc], temporal, kernel)
    assert (x == 7).all()
    kept = np.r_[0:12, 14:23]
    assert (out[:, :, kept] == 7).all()
    expected = np.log1p([w.etas_features(seq, m, temporal) for m in MINUTES])
    np.testing.assert_allclose(out[0][:, 12:14], expected)
    np.testing.assert_allclose(out[0][:, 23:27], sp.features(seq, loc, temporal, kernel, MINUTES))
