"""Replay the M7.7 Mandalay earthquake of 2025-03-28 as if its recordings were arriving live.

Real vertical records from open EarthScope stations. At each second the system sees only samples that
would have arrived, given each station's delay. Needs obspy; run it in an environment that has it.
Settings were fixed before the first run: ordinary STA/LTA values, four stations to declare an event,
and the published Kuyuk & Allen (2013) magnitude relation. None of them were fitted to this earthquake.
  python replay_myanmar.py            the earthquake
  python replay_myanmar.py quiet1     three quiet hours, to count false detections
"""
import json
import sys
from pathlib import Path

import numpy as np
import obspy
from obspy import UTCDateTime
from obspy.geodetics import kilometers2degrees
from obspy.signal.trigger import recursive_sta_lta, trigger_onset
from obspy.taup import TauPyModel

HERE = Path(__file__).parent
DATA = HERE / "data" / "myanmar2025"
ORIGIN, EPICENTRE = UTCDateTime("2025-03-28T06:20:52.7"), (22.011, 95.936)
BANGKOK = (13.7563, 100.5018)
BANGKOK_OFFSET = .60
STA, LTA, ON, OFF = 1., 30., 8., 2.
BAND = (1., 8.)
NEED, MISFIT_S, WORK_S = 4, 3., 3.
DEPTH = 10.
MODEL = TauPyModel("iasp91")
DEGREES = np.arange(0, 20.01, .1)


def table(phases):
    return np.array([min([a.time for a in MODEL.get_travel_times(DEPTH, d, phases)] or [np.nan]) for d in np.maximum(DEGREES, .01)])


P_TIME, S_TIME = table(["p", "P", "Pn", "Pg"]), table(["s", "S", "Sn", "Sg"])


def km(lat1, lon1, lat2, lon2):
    a, b, c, d = (np.radians(v) for v in (lat1, lon1, lat2, lon2))
    return 2*6371*np.arcsin(np.sqrt(np.sin((c-a)/2)**2 + np.cos(a)*np.cos(c)*np.sin((d-b)/2)**2))


def travel(distance_km, times=P_TIME):
    return np.interp(kilometers2degrees(distance_km), DEGREES, times)


def mmi(mag, hypo_km, offset=0.):
    """Allen et al. (2012) median, as on the website."""
    rm = max(0., -.209 + 2.042*np.exp(mag-5))
    far = .078*np.log(max(hypo_km, 50)/50)
    return 2.085 + 1.428*mag - 1.402*np.log(np.hypot(hypo_km, rm)) + far + offset


def stations(name):
    """One vertical seismometer per station, plus its accelerometer where there is one."""
    info = {}
    for line in (DATA / "channels.txt").read_text().splitlines()[1:]:
        c = line.split("|")
        info[".".join(c[:4])] = (float(c[4]), float(c[5]), float(c[11]))
    stream, out = obspy.read(str(DATA / f"{name}.mseed")), {}
    for tr in stream:
        tr.data = tr.data.astype(float)
    stream.merge(fill_value="interpolate")
    for tr in stream:
        lat, lon, scale = info[tr.id]
        kind = tr.stats.channel
        site = out.setdefault(f"{tr.stats.network}.{tr.stats.station}", dict(lat=lat, lon=lon))
        tr.data = (tr.data - tr.data[:int(30*tr.stats.sampling_rate)].mean()) / scale
        key = "strong" if kind == "HNZ" else "weak"
        if key not in site or (kind == "HHZ" and tr.stats.npts > .9*site[key].stats.npts):
            site[key] = tr
    return {k: v for k, v in out.items() if "weak" in v}


def picks(tr):
    """Causal picks: the trigger looks back only."""
    t = tr.copy()
    t.filter("bandpass", freqmin=BAND[0], freqmax=BAND[1], corners=2, zerophase=False)
    rate = t.stats.sampling_rate
    ratio = recursive_sta_lta(t.data, int(STA*rate), int(LTA*rate))
    ratio[:int(2*LTA*rate)] = 0
    return [t.stats.starttime + i/rate for i, _ in trigger_onset(ratio, ON, OFF)]


def displacement(site):
    """Causal ground displacement in cm; strong-motion sensor preferred because it does not clip."""
    strong = "strong" in site
    t = site["strong" if strong else "weak"].copy()
    for _ in range(2 if strong else 1):
        t.filter("highpass", freq=.075, corners=2, zerophase=False)
        t.data = np.cumsum(t.data) / t.stats.sampling_rate
    t.filter("highpass", freq=.075, corners=2, zerophase=False)
    t.data *= 100
    return t


GRID = np.array([(a, b) for a in np.arange(5, 29.1, .25) for b in np.arange(90, 108.1, .25)])


def locate(seen):
    """Epicentre and origin time that explain the most picks; None when fewer than NEED agree."""
    names = list(seen)
    d = np.stack([km(GRID[:, 0], GRID[:, 1], seen[n]["lat"], seen[n]["lon"]) for n in names], 1)
    start = np.array([seen[n]["pick"].timestamp for n in names]) - travel(d)
    start[~np.isfinite(start)] = 1e18
    best = None
    for j in range(len(names)):
        ok = np.abs(start - start[:, [j]]) <= MISFIT_S
        count = ok.sum(1)
        error = np.where(ok, np.abs(start - start[:, [j]]), 0).sum(1) / count
        i = np.lexsort((error, -count))[0]
        if best is None or (-count[i], error[i]) < best[0]:
            best = ((-count[i], error[i]), i, ok[i])
    (n, _), i, ok = best
    if -n < NEED:
        return None
    return dict(lat=GRID[i, 0], lon=GRID[i, 1], origin=float(np.median(start[i][ok])), used=[m for m, y in zip(names, ok) if y])


def magnitude(found, sites, seen, delay, now):
    """Median Kuyuk & Allen (2013) magnitude from the P waves received so far, up to the S wave."""
    out = {}
    for n in found["used"]:
        s = sites[n]
        d = float(km(found["lat"], found["lon"], s["lat"], s["lon"]))
        begin = seen[n]["pick"]
        end = min(now - delay[n], UTCDateTime(found["origin"] + float(travel(d, S_TIME))))
        if end - begin >= 1:
            t = s["disp"]
            a, b = (int((v - t.stats.starttime)*t.stats.sampling_rate) for v in (begin, end))
            peak = np.abs(t.data[a:b] - t.data[a]).max(initial=0)
            if peak > 0:
                out[n] = 5.39 + 1.23*np.log10(peak) + 1.38*np.log10(np.hypot(d, DEPTH))
    return (float(np.median(list(out.values()))), out) if out else (None, {})


def replay(sites, delay, begin, end, step=1., stop=True):
    """What the system would say at each second of clock time."""
    log, now = [], begin
    all_picks = {n: s["picks"] for n, s in sites.items() if n in delay}
    while now < end:
        seen = {}
        for n, times in all_picks.items():
            ready = [p for p in times if p + STA + delay[n] <= now and p > now - 240]
            if ready:
                seen[n] = dict(pick=ready[0], lat=sites[n]["lat"], lon=sites[n]["lon"])
        found = locate(seen) if len(seen) >= NEED else None
        if found:
            size, each = magnitude(found, sites, seen, delay, now)
            log.append(dict(clock=now + WORK_S, mag=size, each=each, **found))
        now += step
    return log


def delays(sites):
    ages = {}
    for line in (DATA / "latency.rows").read_text(encoding="utf-8").splitlines():
        r = line.split("|")
        ages[f"{r[1]}.{r[2]}"] = float(r[0])
    today = {n: ages[n] for n in sites if ages.get(n, 1e9) < 180}
    return {"stations and delays of today": today, "all 2025 stations, 10 s delay": {n: 10. for n in sites}}


def main():
    name = sys.argv[1] if len(sys.argv) > 1 else "event"
    sites = stations(name)
    for s in sites.values():
        s["picks"], s["disp"] = picks(s["weak"]), displacement(s)
    if name != "event":
        hours = 3
        print(name, "single-station triggers", sum(len(s["picks"]) for s in sites.values()), "from", len(sites), "stations")
        for label, delay in delays(sites).items():
            first = min(s["weak"].stats.starttime for s in sites.values())
            log = replay(sites, delay, first + 60, first + hours*3600, step=5.)
            print(" ", label, "| false detections:", len({round(r["origin"]/30) for r in log}), [(str(UTCDateTime(r["origin"]))[11:19], r["lat"], r["lon"], r["mag"]) for r in log[:3]])
        return
    print("first pick after origin, against the P time expected from the final epicentre")
    for n, s in sorted(sites.items(), key=lambda x: km(*EPICENTRE, x[1]["lat"], x[1]["lon"])):
        d = km(*EPICENTRE, s["lat"], s["lon"])
        after = [p - ORIGIN for p in s["picks"] if p > ORIGIN - 5]
        print(f"  {n:8} {d:6.0f} km  expected {travel(d):6.1f}  picked {after[0] if after else float('nan'):6.1f}  earlier false picks {sum(p < ORIGIN-5 for p in s['picks'])}")
    to_bangkok = float(km(*EPICENTRE, *BANGKOK))
    print("Bangkok", round(to_bangkok), "km, S expected", round(float(travel(to_bangkok, S_TIME)), 1), "s")
    report = {}
    for label, delay in delays(sites).items():
        log = replay(sites, delay, ORIGIN - 60, ORIGIN + 420)
        print("\n" + label, "| stations", len(delay))
        shown = []
        for r in log:
            after = r["clock"] - ORIGIN
            d = float(km(r["lat"], r["lon"], *BANGKOK))
            row = dict(after=round(after), used=len(r["used"]), errorKm=round(float(km(r["lat"], r["lon"], *EPICENTRE))),
                       mag=r["mag"] and round(r["mag"], 1), bangkokMmi=r["mag"] and round(float(mmi(r["mag"], np.hypot(d, DEPTH), BANGKOK_OFFSET)), 1))
            shown.append(row)
        report[label] = dict(stations=len(delay), timeline=shown)
        for i, row in enumerate(shown):
            if i == 0 or i % 15 == 0 and i < 200:
                print("  ", row)
        for level in (3, 4):
            first = next((r for r in shown if r["bangkokMmi"] and r["bangkokMmi"] >= level), None)
            print(f"   first Bangkok MMI {level}+:", first)
    (HERE / "output" / "myanmar_replay.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
