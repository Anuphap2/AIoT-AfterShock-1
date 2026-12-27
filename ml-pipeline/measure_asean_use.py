"""What the notification is worth inside ASEAN. Writes output/asean_use_report.json.

  where       USGS M>=5 events of one year by country named in the location, and which source covers them
  felt        city-events of one year where the formula gives median MMI >= 3 or 4 (62 cities, no soil term)
  aftershocks share of M>=4 aftershocks in 48 h, mainshock M>=5, that come after a notice sent at minute t
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

import compare_fast_sources as c
import eval_site_alerts as e
import measure_quake_alerts as q
import site_hazard as sh
import watch_fast_sources as w
from elevated_design import load
from fetch_fast_sources import FAST

REPORT = Path(__file__).parent / "output" / "asean_use_report.json"
COUNTRIES = ("Indonesia", "Philippines", "Myanmar", "Burma", "Thailand", "Laos", "Vietnam", "Malaysia", "Cambodia", "Singapore", "Brunei", "Timor Leste")
MINUTES = (3, 5, 11, 17, 30)


def country(place):
    return next((n for n in COUNTRIES if n.lower() in str(place).lower()), "outside ASEAN")


def share_after(series, minutes, step=None):
    counts = np.array([[(t[mags >= 4] > m).sum() for m in (0, *minutes)] for t, mags in series], float)
    total = counts.sum(0)
    pick = np.random.default_rng(0).integers(0, len(counts), (2000, len(counts)))
    boot = counts[pick].sum(1)
    return dict(mainshocks=len(counts), aftershocks=int(total[0]), pct={str(m): dict(
        value=round(100*total[i+1]/total[0], 1), ci95=np.percentile(100*boot[:, i+1]/boot[:, 0], [2.5, 97.5]).round(1).tolist())
        for i, m in enumerate(minutes)})


def main():
    raw = pd.read_csv(q.OUT / "usgs.txt", sep="|").set_index("#EventID").EventLocationName
    usgs = q.catalogue("usgs")
    usgs["country"] = [country(raw[i]) for i in usgs.id]
    m5 = usgs[usgs.mag >= 5].reset_index(drop=True)
    notice = pd.DataFrame(w.parse_warning((FAST / "bmkg_last30event.xml").read_text(encoding="utf-8"))).sort_values("ms").reset_index(drop=True)
    period = m5[m5.ms >= notice.ms.min()-1000].reset_index(drop=True)
    noticed = q.match(period, notice, q.SAME["seconds"], q.SAME["km"]) >= 0
    created = c.geofon_created()
    k = q.match(m5, created, q.SAME["seconds"], q.SAME["km"])
    where = {n: dict(m5=len(g), bmkgNotice=q.wilson(noticed[period.country == n].sum(), (period.country == n).sum()),
                     geofonCreated=q.spread(created.delay.iloc[k[g.index][k[g.index] >= 0]])) for n, g in m5.groupby("country")}

    sites = {**e.THAI, **e.ASEAN}
    felt = []
    for name, (lat, lon) in sites.items():
        d = q.km(usgs.lat, usgs.lon, lat, lon)
        offset = e.site_offset(lat, lon, json.loads(e.p.VS30_JSON.read_text(encoding="utf-8"))) if name == "Bangkok" else 0.
        mmi = sh.median_mmi(usgs.mag.to_numpy(), np.hypot(d, usgs.depth), offset)
        felt.append(pd.DataFrame(dict(city=name, thai=name in e.THAI, mmi=mmi, country=usgs.country, event=usgs.id))[mmi >= 3])
    felt = pd.concat(felt)
    felt_report = {area: {f"mmi{m}": dict(cityEvents=int((g.mmi >= m).sum()), earthquakes=int(g.event[g.mmi >= m].nunique())) for m in (3, 4)}
                   for area, g in (("asean", felt), ("thailand", felt[felt.thai]))}
    felt_report["earthquakesByCountry"] = {f"mmi{m}": felt[felt.mmi >= m].drop_duplicates("event").country.value_counts().to_dict() for m in (3, 4)}

    df, f, series = load()
    names = f.main_mag >= 5
    recent = f.origin >= f.origin.max() - pd.DateOffset(years=10)
    # the study area minus Japan, Taiwan and the open Pacific, where nobody in ASEAN is warned
    asean = (f.lat <= 21) & (f.lon <= 131) | (f.lat <= 1) | (f.lat <= 29) & (f.lon <= 102)
    pick = [(series[i][2], series[i][3]) for i in np.flatnonzero(names & recent & asean)]
    report = dict(method=__doc__, where=where, felt=felt_report, aftershocks=share_after(pick, MINUTES))
    REPORT.write_text(json.dumps(report, indent=2, allow_nan=False, default=lambda v: v.item()) + "\n", encoding="utf-8")
    for n, v in sorted(where.items(), key=lambda x: -x[1]["m5"]):
        print(n, v)
    print(felt_report); print(report["aftershocks"])


if __name__ == "__main__":
    main()
