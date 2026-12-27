import json

import numpy as np

import train_site_models as t


def test_only_bangkok_keeps_an_offset():
    grid = json.loads(t.p.VS30_JSON.read_text(encoding="utf-8"))
    sites = {**t.e.THAI, **t.e.ASEAN}
    offset = dict(zip(sites, t.offsets_without_soil(sites, grid)))
    assert offset.pop("Bangkok") == t.e.site_offset(*t.e.THAI["Bangkok"], grid) > 0
    assert not any(offset.values())


def test_next_day_count_window_and_larger_event():
    small = (5.5, None, np.array([1., 2., 1441., 1442.]), np.full(4, 4.5))
    assert t.next_day_counts([small])[0, 0] == 2  # after 1 min, up to and including 1441 min
    larger = (5.5, None, np.array([2., 10., 20.]), np.array([4.5, 6., 4.5]))
    assert t.next_day_counts([larger])[0, 0] == 2


def test_calibration_recovers_known_shift():
    rate = np.geomspace(.001, 1, 400)
    a, b = t.fit_calibration(rate, t.calibrated(rate, (.5, .8)))
    assert np.allclose((a, b), (.5, .8), atol=.01)


def test_report_follows_the_rule_fixed_in_advance():
    report = json.loads((t.p.OUTPUT_DIR / "site_model_report.json").read_text(encoding="utf-8"))
    table = report["selection"]
    assert report["best"] == min(table, key=lambda n: table[n]["mmi4"]["logLoss"])
    assert report["clearGain"] == (table[report["best"]]["mmi4"]["changePct95"][2] < 0)
