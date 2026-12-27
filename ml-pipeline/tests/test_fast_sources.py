import pandas as pd

import compare_fast_sources as c
import watch_fast_sources as w

NOTICE = """<info><event>Gempabumi</event><date>27-12-26</date><time>11:03:09 WIB</time>
<point><coordinates>127.17,-3.12</coordinates></point><magnitude>5.2</magnitude>
<eventid>20261227110557</eventid><subject>Gempa M>5</subject></info><info><event>no location</event></info>"""


def test_notice_times_are_converted_from_jakarta_time():
    (event,) = w.parse_warning(NOTICE)
    assert pd.Timestamp(event["ms"], unit="ms") == pd.Timestamp("2026-12-27 04:03:09")
    assert (event["lat"], event["lon"], event["mag"]) == (-3.12, 127.17, 5.2)
    assert c.issued(event["id"]) - event["ms"] == 168_000


def test_confirmed_list_is_utc_with_uneven_spaces():
    text = """<Infogempa><gempa><eventid>x</eventid><status>confirmed</status><waktu>2026/12/27  13:32:54.860</waktu>
    <lintang>-0.03</lintang><bujur>125.48</bujur><mag>3.6</mag></gempa></Infogempa>"""
    (event,) = w.parse_confirmed(text)
    assert pd.Timestamp(event["ms"], unit="ms") == pd.Timestamp("2026-12-27 13:32:54.860")


def test_history_skips_solutions_without_magnitude():
    text = """# header
2026-12-27 11:07:06|    1.45|  -9.53| 114.78|     10|   17|            |     |     |A
2026-12-27 11:07:06|    1.46|  -9.53| 114.78|     10|   17|           M| 4.24|   12|A
2026-12-27 11:07:41|    2.03|  -9.43| 114.79|     12|   20|         MLv| 4.27|    9|M"""
    log = c.read_history(text)
    assert log.delay.tolist() == [1.46, 2.03] and log.auto.tolist() == [True, False]


def test_fdsn_rows_without_magnitude_are_skipped():
    row = "a|2026-12-27T04:49:56.19|-6.1|130.8|105.9|||GFZ|a|mb|{}||Banda Sea|earthquake"
    assert [e["mag"] for e in w.parse_fdsn("\n".join(["#h", row.format("4.74"), row.format("")]))] == [4.74]
