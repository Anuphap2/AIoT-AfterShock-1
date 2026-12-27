import json

import numpy as np
import pandas as pd
import pytest

import lock_site_contest as lk
import score_site_contest as s

RULE = lk.RULE
OPEN = pd.Timestamp("2029-06-01", tz="UTC")


def contest(change3, change4, n=400, start="2027-01-01"):
    rng = np.random.default_rng(3)
    old = rng.uniform(.5, 1.5, n)
    noise = rng.normal(0, .02, n)
    loss = {("current", 3): old, ("current", 4): old, ("poisson", 3): old*(1+change3+noise), ("poisson", 4): old*(1+change4)}
    return loss, np.full(n, 9), pd.Series(pd.date_range(start, periods=n, freq="h", tz="UTC"))


def test_lock_is_intact_and_scoring_files_are_unchanged():
    lock, changed = s.read_lock()
    assert not changed, f"Scoring files changed after the lock: {changed}"
    assert lock["rule"] == RULE and lock["lockedAt"] < RULE["scoreFrom"]
    assert pd.Timestamp(lock["training"]["end"]) < pd.Timestamp(RULE["scoreFrom"])


def test_edited_lock_is_refused(tmp_path, monkeypatch):
    lock = json.loads(lk.LOCK.read_text(encoding="utf-8"))
    lock["poisson"]["bias"][0] += .001
    path = tmp_path / "lock.json"
    path.write_text(json.dumps(lock), encoding="utf-8")
    monkeypatch.setattr(lk, "LOCK", path)
    with pytest.raises(SystemExit):
        s.read_lock()


def test_no_verdict_before_the_look_opens():
    rows = s.verdicts(*contest(-.5, -.5), RULE, pd.Timestamp("2027-12-30", tz="UTC"))
    assert [r["verdict"] for r in rows] == ["waiting", "waiting"]


def test_clear_gain_wins_at_the_first_look_and_stops():
    assert [r["verdict"] for r in s.verdicts(*contest(-.1, -.05), RULE, OPEN)] == ["poisson wins"]


def test_unclear_gain_or_worse_mmi4_keeps_current():
    for pair in ((0., 0.), (-.1, .05)):
        assert [r["verdict"] for r in s.verdicts(*contest(*pair), RULE, OPEN)] == ["continue", "keep current"]


def test_later_origins_cannot_change_an_earlier_look():
    loss, cells, origin = contest(-.1, -.05)
    first = s.verdicts(loss, cells, origin, RULE, OPEN)[0]
    worse, more, late = contest(.9, .9, start="2028-02-01")
    both = {k: np.r_[loss[k], worse[k]] for k in loss}
    assert s.verdicts(both, np.r_[cells, more], pd.concat([origin, late], ignore_index=True), RULE, OPEN)[0] == first


def test_locked_poisson_formula():
    lock = dict(current=dict(weights=[[0.]]*9, bias=[0.]*9),
                poisson=dict(mean=[[1.]]*9, scale=[[2.]]*9, weights=[[.5]]*9, bias=[.1]*9, clipZ=8., maxCount=500.))
    scores, counts = s.predict(np.full((1, 9, 1), 5.), lock)
    assert np.allclose(scores, .5) and np.allclose(counts, np.exp(1.1))
