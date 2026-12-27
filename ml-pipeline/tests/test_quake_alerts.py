import json

import numpy as np
import pandas as pd

import measure_quake_alerts as q


def events(*rows):
    return pd.DataFrame([dict(id=str(i), source=s, ms=ms, lat=lat, lon=lon, mag=m) for i, (s, ms, lat, lon, m) in enumerate(rows)])


def test_distance():
    assert abs(q.km(0, 0, 0, 1) - 111.19) < .1


def test_match_takes_the_closest_and_respects_both_limits():
    a = events(("A", 0, 0, 100, 5), ("A", 10**7, 0, 100, 5), ("A", 2*10**7, 0, 100, 5))
    b = events(("B", 90_000, 0, 101, 5), ("B", 1000, 0, 100.1, 5), ("B", 10**7+121_000, 0, 100, 5), ("B", 2*10**7, 0, 103, 5))
    assert q.match(a, b, 120, 200).tolist() == [1, -1, -1]


def test_wilson_interval_never_claims_certainty():
    got = q.wilson(4, 4)
    assert got["pct"] == 100 and 50 < got["low"] < 52
    assert q.wilson(0, 0) is None


def test_duplicates_need_two_agencies():
    stored = events(("USGS", 0, 0, 100, 4.5), ("EMSC", 5000, 0, 100.6, 4.5), ("EMSC", 9000, 0, 100.6, 3.))
    assert [p["ids"] for p in q.duplicates(stored)] == [["0", "1"], ["0", "2"]]


def test_publication_ignores_tsunami_centres(tmp_path, monkeypatch):
    origin = lambda source, minute, mag: dict(source=source, status="UPDATE", updateTime=minute*60_000, magnitude=str(mag),
                                              latitude="0", longitude="100", depth="10")
    (tmp_path / "versions").mkdir()
    (tmp_path / "versions" / "x.json").write_text(json.dumps(dict(id="x", time=0, mag=5.4,
        origins=[origin("us", 90, 5.4), origin("at", -28, 6.7), origin("us", 15, 5.6)])))
    monkeypatch.setattr(q, "OUT", tmp_path)
    row = q.publication().iloc[0]
    assert (row.delay, row.firstMag, row.versions) == (15, 5.6, 2)
