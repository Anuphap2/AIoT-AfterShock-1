"""Reference shaking must use the same definition as the forecast, and never touch the Worker by default."""
import json

import numpy as np
import pandas as pd
import pytest

import compare_dyfi as dyfi
import eval_site_alerts as e
import fetch_dyfi


def period():
    q = object.__new__(e.Period)
    q.n, q.sites = 2, {"a": (0, 0), "b": (0, 0)}
    q.chance_seq, q.chance_at = np.array([0, 0]), np.array([30., 90.])
    q.chance = np.array([[[.5, 0.], [.1, 0.]], [[.5, .2], [.1, 0.]]])
    return q


def test_any_reach_combines_only_selected_aftershocks():
    q = period()
    np.testing.assert_allclose(q.any_reach(3, [True, True]), [[.75, .2], [0, 0]], atol=1e-9)
    np.testing.assert_allclose(q.any_reach(4, q.chance_at > 60), [[.1, 0], [0, 0]], atol=1e-9)


def test_label_audit_is_consistent_with_stored_report():
    audit = json.loads((e.p.OUTPUT_DIR / "site_label_audit.json").read_text(encoding="utf-8"))
    stored = json.loads((e.p.OUTPUT_DIR / "site_alert_report.json").read_text(encoding="utf-8"))
    for level in ("3", "4"):
        assert audit["test"][f"mmi{level}"]["medianReference"] == stored["test"]["calibration"][level]["observed"]


def test_bias_counts_each_event_once():
    d = pd.DataFrame(dict(event=["x"]*9 + ["y"], res=[1.]*9 + [-1.], sigma=1.))
    assert dyfi.summary(d)["bias"] == 0


def test_cell_center_ignores_closing_point():
    ring = [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]
    np.testing.assert_allclose(dyfi.center(dict(geometry=dict(coordinates=[ring]))), [1, 1])


def test_download_refuses_other_hosts():
    with pytest.raises(ValueError):
        fetch_dyfi.get("https://example.com/x")
