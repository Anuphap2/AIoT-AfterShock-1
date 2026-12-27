import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import train_matrix_v2 as v2  # noqa: E402


def test_matrix_counts_late_alarms_as_misses_and_quiet_alarms_as_false():
    times = [np.array([10., 50.]), np.array([10.]), np.array([]), np.array([]), np.array([5.])]
    first = np.array([30., 30., 1., v2.NEVER, v2.NEVER])
    assert v2.matrix(first, times, range(5)) == dict(tp=1, fp=1, fn=2, tn=1)
    assert v2.matrix(first, times, range(5), delay=25.) == dict(tp=0, fp=1, fn=3, tn=1)


def test_features_do_not_change_when_the_future_changes():
    t = np.array([-3000., -20., 2., 40., 2000.])
    m = np.array([4.2, 5., 3.6, 4.6, 4.1])
    a = v2.extra_features([(t, m)], np.array([5.5]))
    b = v2.extra_features([(t[:3], m[:3])], np.array([5.5]))
    early = [j for j, minute in enumerate(v2.MINUTES) if minute < 40]
    np.testing.assert_array_equal(a[0, early], b[0, early])
    assert (a[0, -1] != b[0, -1]).any()


def test_followers_count_similar_and_larger_events_but_not_small_or_earlier_ones():
    events = [(np.array([-5., 3., 60., 90.]), np.array([6., 3.9, 5.2, 4.]))]
    times = v2.followers(events)
    np.testing.assert_array_equal(times[0], [60., 90.])
    assert v2.labels(times)[0].tolist() == [minute < 90 for minute in v2.MINUTES]


def test_level_choice_keeps_precision():
    scores = np.zeros((100, len(v2.MINUTES)))
    scores[:40] = .8
    scores[40:80] = .4
    times = [np.array([2000.]) if i < 36 or 40 <= i < 50 else np.array([]) for i in range(100)]
    level = v2.choose(scores, times, range(100), "p75")
    assert .4 < level <= .8


def test_two_levels_watch_never_starts_after_sound():
    import measure_two_levels as two
    scores = np.tile(np.linspace(.1, .9, len(v2.MINUTES)), (2, 1))
    strict, netted, wide, notice = two.two_levels(scores, .8, .5, np.array([False, True]))
    assert (wide <= strict).all() and (notice <= netted).all()
    assert netted[0] == strict[0] and netted[1] == v2.MINUTES[0]
