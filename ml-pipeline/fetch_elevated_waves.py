"""Fetch public LHZ (1 Hz vertical) waveforms, summarize only past samples.
Run with uv run --no-project --python 3.12 --with obspy==1.5.2 --with pandas python fetch_elevated_waves.py
"""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import io
import time
import hashlib

import pandas as pd
import numpy as np
import requests
from obspy import read

ROOT = Path(__file__).parent
DATA = ROOT / "data"
CACHE = DATA / "elevated_wave_cache"
BASE = "https://service.earthscope.org/fdsnws/"


def inventory():
    path = CACHE / "channels.txt"
    if not path.exists():
        r = requests.get(BASE + "station/1/query", params=dict(network="IU,II,GE,G", channel="LHZ",
            level="channel", format="text", minlat=-12, maxlat=29, minlon=90, maxlon=143), timeout=40)
        r.raise_for_status()
        path.write_bytes(r.content)
    a = pd.read_csv(path, sep="|", skiprows=1, header=None, dtype=str, keep_default_na=False)
    a = a[(a[14].astype(float) == 1) & a[2].isin(["", "00"])].copy()
    a["site"] = a[0]+"."+a[1]+"."+a[2]+".LHZ"
    a["start"] = pd.to_datetime(a[15], utc=True, format="ISO8601")
    a["end"] = pd.to_datetime(a[16], utc=True, format="ISO8601", errors="coerce")
    return a


def assign(origins):
    a = inventory()
    lat, lon = np.radians(origins.lat.to_numpy()[:,None]), np.radians(origins.lon.to_numpy()[:,None])
    y, x = np.radians(a[4].astype(float).to_numpy()), np.radians(a[5].astype(float).to_numpy())
    dist = 12742*np.arcsin(np.sqrt(np.sin((lat-y)/2)**2+np.cos(lat)*np.cos(y)*np.sin((lon-x)/2)**2))
    t = origins.time_ms.to_numpy()[:,None]
    start = a.start.astype("datetime64[ms, UTC]").astype("int64").to_numpy()
    end = a.end.astype("datetime64[ms, UTC]").astype("int64").to_numpy()
    dist[(t < start) | ((end > 0) & (t >= end))] = np.inf
    nearest = dist.argmin(axis=1)
    origins["station_km"] = dist.min(axis=1)
    assert np.isfinite(origins.station_km).all()
    origins["site"] = a.site.to_numpy()[nearest]
    return origins


def request_batch(job):
    site, group = job
    param = " ".join(c or "--" for c in site.split("."))
    times = pd.to_datetime(group.time_ms, utc=True, unit="ms")
    body = "".join(f"{param} {t-pd.Timedelta(seconds=121):%Y-%m-%dT%H:%M:%S} {t+pd.Timedelta(seconds=301):%Y-%m-%dT%H:%M:%S}\n" for t in times)
    key = hashlib.sha256(body.encode()).hexdigest()[:16]
    ge = site.startswith("GE.")
    file = CACHE / (("gfz-" if ge else "")+key+".mseed")
    host = "https://geofon.gfz.de/fdsnws/" if ge else BASE
    if not file.exists():
        for attempt in range(3):
            try:
                r = requests.post(host+"dataselect/1/query", data=body, headers={"Content-Type":"text/plain"}, timeout=90)
                r.raise_for_status()
                if r.status_code == 204 or len(r.content) >= 256:
                    file.write_bytes(r.content)
                    break
            except requests.RequestException as exc:
                print("request",site,attempt, str(exc)[:90], flush=True)
                time.sleep(2**attempt)
    traces = []
    if file.exists() and file.stat().st_size:
        stream = read(io.BytesIO(file.read_bytes()), format="MSEED")
        for tr in stream:
            if tr.id == site and tr.stats.sampling_rate == 1:
                traces.append((tr.stats.starttime.timestamp, tr.data.astype(float)))
    output = []
    for row in group.itertuples():
        origin = row.time_ms / 1000
        samples = np.full(420, np.nan)
        for start, values in traces:
            if start + len(values) <= origin-120 or start >= origin+300:
                continue
            # Each integer bin contains a sample strictly earlier than its right edge.
            offset = int(np.floor(start-origin))+120
            lo, hi = max(0,offset), min(len(samples),offset+len(values))
            samples[lo:hi] = values[lo-offset:hi-offset]
        record = dict(event_id=row.event_id, station=site, station_km=row.station_km,
                      source_ok=int(file.exists()))
        baseline = samples[:120]
        for m in (1,3,5):
            post = samples[120:120+60*m]
            ok = np.isfinite(baseline).all() and np.isfinite(post).all() and np.std(baseline)>0
            record[f"available_{m}"] = int(ok)
            if ok:
                center, noise = np.median(baseline), np.std(baseline)
                snr = (post-center)/noise
                record[f"peak_{m}"] = np.log1p(np.max(np.abs(snr)))
                record[f"rms_{m}"] = np.log1p(np.sqrt(np.mean(snr**2)))
                record[f"tail_{m}"] = np.log1p(np.std(snr[-30:]))
        output.append(record)
    return output


def main():
    CACHE.mkdir(exist_ok=True)
    out = ROOT / "output/elevated"
    out.mkdir(exist_ok=True)
    f = assign(pd.read_csv(DATA / "elevated_raw_origins.csv"))
    jobs = [(site,g.iloc[i:i+120]) for site,g in f.groupby("site") for i in range(0,len(g),120)]
    jobs.sort(key=lambda x:x[1].time_ms.max(),reverse=True)
    print("batches",len(jobs),flush=True)
    rows = []
    with ThreadPoolExecutor(3) as gfz, ThreadPoolExecutor(2) as earthscope:
        futures = [(gfz if job[0].startswith("GE.") else earthscope).submit(request_batch, job) for job in jobs]
        for i, future in enumerate(futures,1):
            batch = future.result()
            rows.extend(batch)
            print(i,len(batch),batch[0]["station"],sum(x["available_5"] for x in batch),flush=True)
    results = pd.DataFrame(rows).set_index("event_id").loc[f.event_id]
    results.to_csv(out / "station_features.csv",lineterminator="\n")
    print(results[["source_ok","available_1","available_3","available_5"]].sum())


if __name__ == "__main__":
    main()
