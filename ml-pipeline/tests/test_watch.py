import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import train_watch as watch  # noqa: E402


def test_first_checkpoint_delay_and_larger_event_reset():
    sequence = (6., np.arange(4), np.array([5., 6., 10., 12.]), np.array([4.5, 4.6, 6.3, 4.5]))
    flags = np.ones((1, len(watch.MINUTES)), dtype=bool)
    result = watch.coverage(watch.opportunities([sequence]), flags)
    assert (result["events"], result["covered"], result["beforeFirst"]) == (2, 1, 1)
    assert result["confusion"]["tp"] == 1
    delayed = watch.coverage(watch.opportunities([sequence], 1), flags)
    assert delayed["covered"] == 0
    assert delayed["confusion"]["fn"] == delayed["watchedNoHit"] == 1


def test_count_unique_events_and_only_the_latest_watch():
    sequence = (6., np.array([12]), np.array([18.]), np.array([4.5]))
    empty = (6., np.array([], int), np.array([]), np.array([]))
    flags = np.zeros((4, len(watch.MINUTES)), dtype=bool)
    flags[0, 0] = flags[1, 1] = flags[2, 2] = True
    result = watch.coverage(watch.opportunities([sequence, sequence, empty, empty]), flags)
    assert result["confusion"] == dict(tn=1, tp=1, fp=1, fn=1)
    assert result["events"] == result["covered"] == 1
    assert result["watchedNoHit"] == 2


def test_no_future_parents():
    seq = (6., np.array([1, 2]), np.array([5., 5.01]), np.array([4., 7.]))
    params = dict(mu=.01, k=.1, alpha=.8, c=.03, decay=1.)
    assert watch.etas_features(seq, 5, params) == watch.etas_features(
        (6., seq[1][:1], seq[2][:1], seq[3][:1]), 5, params)


def test_exported_counts():
    report = json.loads((ROOT / "output/watch_report.json").read_text())
    assert [r["minute"] for r in report["rounds"]] == list(watch.MINUTES)
    for row in report["rounds"]:
        for key in ("watch", "elevated"):
            assert sum(row[key].values()) == report["n"]
        if row["high"] >= 1:
            assert row["elevated"]["tp"] + row["elevated"]["fp"] == 0
    for result in [*report["delays"].values(), report["efficient"], report["elevated"]]:
        assert sum(result["confusion"].values()) == report["n"]
        assert result["watchedNoHit"] + result["confusion"]["tp"] == result["watched"]
        assert result["missed"] + result["covered"] == result["events"]
        assert result["beforeFirst"] <= result["missed"]
