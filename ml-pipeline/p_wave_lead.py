"""Paper estimate: seconds of warning before the S wave if P waves are picked at open real-time stations.

Argument: a file of live stations, one "packet age s|network|station|lat|lon|name" per line.
Past M>=6 earthquakes of ten years, 62 cities, cities with median MMI >= 4 only. Detection needs P at four
stations, each delayed by its own packet age, then WORK_S to locate, size and send. Constant speeds.
Optimistic: assumes every station is up and quiet, and that the first magnitude is right.
"""
import json
import sys

import numpy as np
import pandas as pd

import eval_site_alerts as e
import measure_quake_alerts as q
import site_hazard as sh
from elevated_design import load

VP, VS, STATIONS, WORK_S = 7., 4., 4, 10.
MYANMAR_2025 = dict(lat=22.0, lon=95.9, depth_km=10., main_mag=7.7)


def lead(event, stations, sites):
    """Seconds from message to S arrival per city, plus the shaking there."""
    r = np.hypot(q.km(event["lat"], event["lon"], stations.lat, stations.lon), event["depth_km"])
    sent = np.sort(r/VP + stations.age.to_numpy())[STATIONS-1] + WORK_S
    names = list(sites)
    lat, lon = np.array([sites[n] for n in names]).T
    d = np.hypot(q.km(event["lat"], event["lon"], lat, lon), event["depth_km"])
    grid = json.loads(e.p.VS30_JSON.read_text(encoding="utf-8"))
    offset = np.array([e.site_offset(*sites[n], grid) if n == "Bangkok" else 0. for n in names])
    return pd.DataFrame(dict(city=names, km=d, mmi=sh.median_mmi(event["main_mag"], d, offset), sent=sent, lead=d/VS-sent))


def main():
    rows = [line.split("|") for line in open(sys.argv[1], encoding="utf-8").read().splitlines()]
    stations = pd.DataFrame([dict(age=float(r[0]), name=r[2], lat=float(r[3]), lon=float(r[4])) for r in rows])
    stations = stations[stations.age < 180].drop_duplicates("name")
    sites = {**e.THAI, **e.ASEAN}
    df, f, _ = load()
    big = f[(f.main_mag >= 6) & (f.origin >= f.origin.max() - pd.DateOffset(years=10))]
    out = pd.concat([lead(r, stations, sites).assign(event=r["event_id"], mag=r["main_mag"]) for r in big.to_dict("records")])
    hit = out[out.mmi >= 4]
    print("stations", len(stations), "quakes", len(big), "city hits MMI4+", len(hit), "quakes with a hit", hit.event.nunique())
    print("seconds until message", hit.drop_duplicates("event").sent.describe()[["min", "50%", "max"]].round().to_dict())
    for s in (0, 10, 30):
        print(f"lead > {s}s:", q.wilson((hit.lead > s).sum(), len(hit)))
    print("lead quantiles", hit.lead.quantile([.1, .5, .9]).round().to_dict())
    for name, box in dict(Indonesia=(-11, 6, 95, 141), Philippines=(5, 20, 117, 127.5), mainland=(6, 29, 92, 106)).items():
        inside = big[big.lat.between(*box[:2]) & big.lon.between(*box[2:])].event_id
        part = hit[hit.event.isin(inside)]
        print(name, "hits", len(part), "with warning", int((part.lead > 0).sum()))
    m = lead(MYANMAR_2025, stations, sites)
    print(m[m.city.isin(["Bangkok", "Chiang Mai", "Chiang Rai", "Mae Hong Son", "Mandalay", "Yangon"])].round(1).to_string())


if __name__ == "__main__":
    main()
