import json
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import site_hazard as sh  # noqa: E402

KERNEL = json.loads((ROOT / "output/elevated/context.json").read_text(encoding="utf-8"))["kernel"]


def test_shares_fall_with_distance_and_level():
    share = sh.site_shares(6., 10., [0, 50, 150, 400, 1000], 0., KERNEL)
    assert np.all(np.diff(share, axis=0) < 0) and np.all(share[:, 0] > share[:, 1])
    assert np.all((share >= 0) & (share <= 1))


def test_quadrature_agrees_with_monte_carlo():
    rng = np.random.default_rng(1)
    n, main, depth, dist = 400_000, 6., 10., 60.
    scale2 = KERNEL["D"] * np.exp(KERNEL["gamma"] * (main-4))
    radius2 = sh.wells_radius(main)**2
    u = rng.random(n) * radius2 / (radius2 + scale2)
    ring, angle = np.sqrt(scale2*u/(1-u)), rng.random(n)*2*np.pi
    mags = 4 - np.log10(1 - rng.random(n)*(1-10**(-4.5)))
    r = np.sqrt((dist-ring*np.cos(angle))**2 + (ring*np.sin(angle))**2 + depth**2)
    felt = sh.median_mmi(mags, r) + rng.normal(size=n)*sh.mmi_sigma(r)
    for level, share in zip((3, 4), sh.site_shares(main, depth, dist, 0., KERNEL)[0]):
        assert share == pytest.approx((felt >= level).mean(), rel=.05)


def test_report_and_worker_file_agree():
    report = json.loads((ROOT / "output/site_alert_report.json").read_text(encoding="utf-8"))
    worker = json.loads((ROOT.parent / "backend-api/src/model/site_alert.json").read_text(encoding="utf-8"))
    assert (worker["soundP4"], worker["watchP3"]) == (report["chosen"]["soundP4"], report["chosen"]["watchP3"])
    for period in ("selection", "test"):
        row = report[period]["result"]["asean"]["delays"]["8"]
        assert row["site"]["alarms"] < row["v8"]["alarms"]
        assert row["site"]["missedMmi4"] <= row["v8"]["missedMmi4"]
