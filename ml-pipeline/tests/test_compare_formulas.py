import json

import numpy as np
import pandas as pd

import compare_formulas as f


def test_far_fit_ignores_event_offsets():
    r = np.array([60., 120., 300.]*2)
    d = pd.DataFrame(dict(event=["a"]*3 + ["b"]*3, r=r, rock=4.))
    d["cdi"] = 4 - .4*np.log(r/50) + np.repeat([1., -2.], 3)
    assert np.isclose(f.fit_far(d), -.4)


def test_far_term_is_zero_within_50_km():
    assert (f.far(np.array([5., 50.])) == 0).all()


def test_report_separates_fit_and_decision_events():
    report = json.loads((f.c.e.p.OUTPUT_DIR / "formula_comparison.json").read_text(encoding="utf-8"))
    assert report["farTerm"]["events"] == report["fitPeriod"]["events"]
    assert set(f.NAMES) <= set(report["decision"])
