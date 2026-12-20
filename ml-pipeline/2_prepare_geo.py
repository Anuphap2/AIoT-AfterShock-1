"""
Step 2: Prepare lightweight geospatial lookup assets for ASEAN:
  1. faults.geojson: GEM Global Active Faults (clipped to ASEAN + simplified)
     merged with DMR Thailand 16 Active Fault Zones.
     Copied to both ml-pipeline/output/faults.geojson and frontend-web/public/data/faults.geojson.
  2. vs30_grid.json: Compact 0.25-degree Vs30 lookup grid (160 x 196 = 31,360 cells)
     cropped from local USGS Global Vs30 GeoTIFF (if provided in data/global_vs30.tif)
     or constructed from an ASEAN geotechnical basin/highland proxy model with explicit provenance.
"""

from __future__ import annotations

import json
import math
import shutil
from pathlib import Path
from typing import Any

import numpy as np
import requests
from shapely.geometry import LineString, box, mapping, shape

ROOT_DIR = Path(__file__).parent
DATA_DIR = ROOT_DIR / "data"
OUTPUT_DIR = ROOT_DIR / "output"
FRONTEND_DATA_DIR = ROOT_DIR.parent / "frontend-web" / "public" / "data"
BACKEND_MODEL_DIR = ROOT_DIR.parent / "backend-api" / "src" / "model"

ASEAN_BOUNDS = (-11.0, 29.0, 92.0, 141.0)  # lat_min, lat_max, lon_min, lon_max
GEM_FAULTS_URL = (
    "https://raw.githubusercontent.com/GEMScienceTools/"
    "gem-global-active-faults/master/geojson/gem_active_faults.geojson"
)

# 16 Active Fault Zones of Thailand (Department of Mineral Resources — DMR)
# Generalized active fault traces with Thai/English labels and dominant kinematics.
DMR_THAI_16_FAULTS: list[dict[str, Any]] = [
    {
        "id": "dmr-01",
        "name_th": "รอยเลื่อนแม่จัน",
        "name_en": "Mae Chan Fault",
        "slip_type": "Sinistral",
        "provinces": "เชียงใหม่, เชียงราย",
        "coords": [[99.18, 19.95], [99.55, 20.10], [99.85, 20.17], [100.32, 20.26]],
    },
    {
        "id": "dmr-02",
        "name_th": "รอยเลื่อนแม่อิง",
        "name_en": "Mae Ing Fault",
        "slip_type": "Sinistral",
        "provinces": "เชียงราย",
        "coords": [[99.98, 19.58], [100.18, 19.80], [100.38, 20.12]],
    },
    {
        "id": "dmr-03",
        "name_th": "รอยเลื่อนแม่ฮ่องสอน",
        "name_en": "Mae Hong Son Fault",
        "slip_type": "Dextral-Normal",
        "provinces": "แม่ฮ่องสอน, ตาก",
        "coords": [[97.92, 19.45], [97.95, 18.85], [97.93, 18.20], [97.88, 17.65]],
    },
    {
        "id": "dmr-04",
        "name_th": "รอยเลื่อนเมย",
        "name_en": "Moei Fault",
        "slip_type": "Sinistral",
        "provinces": "ตาก, กำแพงเพชร",
        "coords": [[98.05, 17.45], [98.52, 16.95], [99.02, 16.55], [99.45, 16.25]],
    },
    {
        "id": "dmr-05",
        "name_th": "รอยเลื่อนแม่ทา",
        "name_en": "Mae Tha Fault",
        "slip_type": "Normal-Dextral",
        "provinces": "เชียงใหม่, ลำพูน, เชียงราย",
        "coords": [[99.18, 19.20], [99.22, 18.82], [99.12, 18.55], [99.02, 18.30]],
    },
    {
        "id": "dmr-06",
        "name_th": "รอยเลื่อนเถิน",
        "name_en": "Thoen Fault",
        "slip_type": "Normal-Sinistral",
        "provinces": "ลำปาง, แพร่",
        "coords": [[99.15, 17.55], [99.45, 17.85], [99.78, 18.18]],
    },
    {
        "id": "dmr-07",
        "name_th": "รอยเลื่อนพะเยา",
        "name_en": "Phayao Fault",
        "slip_type": "Normal-Dextral",
        "provinces": "พะเยา, เชียงราย, ลำปาง",
        "coords": [[99.62, 19.65], [99.74, 19.35], [99.85, 19.05], [99.82, 18.72]],
    },
    {
        "id": "dmr-08",
        "name_th": "รอยเลื่อนปัว",
        "name_en": "Pua Fault",
        "slip_type": "Normal",
        "provinces": "น่าน",
        "coords": [[100.92, 19.45], [100.90, 19.12], [100.86, 18.75]],
    },
    {
        "id": "dmr-09",
        "name_th": "รอยเลื่อนอุตรดิตถ์",
        "name_en": "Uttaradit Fault",
        "slip_type": "Sinistral",
        "provinces": "อุตรดิตถ์, น่าน",
        "coords": [[100.12, 17.52], [100.45, 17.88], [100.78, 18.28]],
    },
    {
        "id": "dmr-10",
        "name_th": "รอยเลื่อนเจดีย์สามองค์",
        "name_en": "Three Pagodas Fault",
        "slip_type": "Dextral",
        "provinces": "กาญจนบุรี",
        "coords": [[98.38, 15.30], [98.78, 14.85], [99.22, 14.35], [99.60, 13.95]],
    },
    {
        "id": "dmr-11",
        "name_th": "รอยเลื่อนศรีสวัสดิ์",
        "name_en": "Sri Sawat Fault",
        "slip_type": "Dextral",
        "provinces": "กาญจนบุรี, อุทัยธานี, สุพรรณบุรี",
        "coords": [[98.72, 15.62], [99.05, 15.10], [99.35, 14.55], [99.65, 14.18]],
    },
    {
        "id": "dmr-12",
        "name_th": "รอยเลื่อนระนอง",
        "name_en": "Ranong Fault",
        "slip_type": "Sinistral",
        "provinces": "ประจวบคีรีขันธ์, ชุมพร, ระนอง, พังงา",
        "coords": [[99.45, 11.40], [99.02, 10.65], [98.65, 9.95], [98.35, 9.15]],
    },
    {
        "id": "dmr-13",
        "name_th": "รอยเลื่อนคลองมะรุ่ย",
        "name_en": "Khlong Marui Fault",
        "slip_type": "Sinistral",
        "provinces": "สุราษฎร์ธานี, กระบี่, พังงา, ภูเก็ต",
        "coords": [[99.35, 9.35], [98.95, 8.85], [98.58, 8.35], [98.30, 7.85]],
    },
    {
        "id": "dmr-14",
        "name_th": "รอยเลื่อนเพชรบูรณ์",
        "name_en": "Phetchabun Fault",
        "slip_type": "Normal",
        "provinces": "เพชรบูรณ์, เลย",
        "coords": [[101.20, 17.25], [101.18, 16.65], [101.12, 16.05]],
    },
    {
        "id": "dmr-15",
        "name_th": "รอยเลื่อนเวียงแหง",
        "name_en": "Wiang Haeng Fault",
        "slip_type": "Normal",
        "provinces": "เชียงใหม่",
        "coords": [[98.62, 19.72], [98.64, 19.38], [98.68, 19.05]],
    },
    {
        "id": "dmr-16",
        "name_th": "รอยเลื่อนแม่ลาว (ส่วนย่อยพะเยา-เชียงราย)",
        "name_en": "Mae Lao Fault",
        "slip_type": "Sinistral",
        "provinces": "เชียงราย",
        "coords": [[99.55, 19.68], [99.72, 19.78], [99.90, 19.86]],
    },
]


def build_faults_geojson() -> Path:
    """Download GEM Global Active Faults, clip to ASEAN, simplify, and merge DMR 16 faults."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    FRONTEND_DATA_DIR.mkdir(parents=True, exist_ok=True)

    lat_min, lat_max, lon_min, lon_max = ASEAN_BOUNDS
    asean_box = box(lon_min, lat_min, lon_max, lat_max)
    features: list[dict[str, Any]] = []

    gem_cache = DATA_DIR / "gem_active_faults_full.geojson"
    if not gem_cache.exists():
        print(f"[GEO] Downloading GEM Global Active Faults from GitHub...")
        try:
            resp = requests.get(GEM_FAULTS_URL, timeout=60)
            resp.raise_for_status()
            gem_cache.write_bytes(resp.content)
        except requests.RequestException as exc:
            print(f"  [WARN] Could not download GEM faults ({exc}); using DMR + major ASEAN faults.")

    if gem_cache.exists():
        gem_data = json.loads(gem_cache.read_text(encoding="utf-8"))
        gem_kept = 0
        for feat in gem_data.get("features", []):
            geom_raw = feat.get("geometry")
            if not geom_raw:
                continue
            try:
                geom = shape(geom_raw)
            except Exception:
                continue
            if not geom.intersects(asean_box):
                continue
            clipped = geom.intersection(asean_box)
            if clipped.is_empty:
                continue
            simplified = clipped.simplify(0.02, preserve_topology=False)
            if simplified.is_empty:
                continue
            props = feat.get("properties") or {}
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "name": props.get("name") or props.get("catalog_name") or "Active Fault",
                        "slip_type": props.get("slip_type") or "Unknown",
                        "source": "GEM",
                    },
                    "geometry": mapping(simplified),
                }
            )
            gem_kept += 1
        print(f"  [GEO] Clipped {gem_kept:,} GEM active fault segments inside ASEAN bbox.")

    # Add DMR Thailand 16 Active Fault Zones (higher priority styling on map)
    for f in DMR_THAI_16_FAULTS:
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": f["id"],
                    "name": f["name_en"],
                    "name_th": f["name_th"],
                    "slip_type": f["slip_type"],
                    "provinces": f["provinces"],
                    "source": "DMR_TH",
                },
                "geometry": mapping(LineString(f["coords"])),
            }
        )

    fc = {
        "type": "FeatureCollection",
        "metadata": {
            "bbox": [lon_min, lat_min, lon_max, lat_max],
            "dmr_count": len(DMR_THAI_16_FAULTS),
            "total_features": len(features),
        },
        "features": features,
    }

    out_path = OUTPUT_DIR / "faults.geojson"
    out_path.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    shutil.copy2(out_path, FRONTEND_DATA_DIR / "faults.geojson")
    size_kb = out_path.stat().st_size / 1024.0
    print(f"[GEO] Wrote faults.geojson ({len(features):,} features, {size_kb:.1f} KB)")
    return out_path


def _geotechnical_vs30_asean(lat: float, lon: float) -> int:
    """
    Deterministic ASEAN Vs30 baseline (m/s) when local global_vs30.tif is not supplied.
    Anchors major soft-soil alluvial basins and crystalline highlands across ASEAN.
    """
    # Base firm soil / weathered rock
    vs30 = 480.0

    # Key soft-soil sedimentary basins: (center_lat, center_lon, sigma_deg, target_vs30)
    basins = [
        (13.76, 100.52, 0.55, 175.0),  # Bangkok / Lower Chao Phraya soft marine clay
        (14.60, 100.40, 0.70, 240.0),  # Central Plains Thailand
        (18.79, 98.98, 0.35, 290.0),   # Chiang Mai Basin
        (19.91, 99.83, 0.30, 300.0),   # Chiang Rai / Mae Lao Basin
        (16.80, 96.15, 0.90, 200.0),   # Irrawaddy Delta / Yangon
        (21.95, 96.08, 0.65, 260.0),   # Mandalay / Sagaing alluvial corridor
        (10.30, 105.80, 1.10, 195.0),  # Mekong Delta
        (21.02, 105.85, 0.65, 225.0),  # Red River Delta (Hanoi)
        (-6.20, 106.85, 0.60, 220.0),  # Jakarta coastal plain
        (3.60, 98.67, 0.55, 260.0),    # Medan coastal plain
        (14.60, 121.00, 0.45, 245.0),  # Metro Manila / Marikina alluvial basin
    ]

    # Key bedrock / mountain belts (higher Vs30): (center_lat, center_lon, sigma_deg, boost)
    highlands = [
        (19.5, 98.2, 1.5, 220.0),   # Thanon Thong Chai / Shan highlands
        (17.5, 101.8, 1.4, 170.0),  # Phetchabun / Loei plateau
        (15.5, 103.5, 2.0, 140.0),  # Khorat Plateau sandstone
        (2.0, 101.8, 1.6, 160.0),   # Titiwangsa Range
        (-1.5, 101.0, 2.5, 150.0),  # Barisan Mountains Sumatra
        (4.5, 116.5, 2.5, 190.0),   # Borneo interior highlands
    ]

    for h_lat, h_lon, sigma, boost in highlands:
        d2 = ((lat - h_lat) ** 2 + (lon - h_lon) ** 2) / (2.0 * sigma * sigma)
        if d2 < 9.0:
            vs30 += boost * math.exp(-d2)

    for b_lat, b_lon, sigma, target in basins:
        d2 = ((lat - b_lat) ** 2 + (lon - b_lon) ** 2) / (2.0 * sigma * sigma)
        if d2 < 9.0:
            w = math.exp(-d2)
            blended = vs30 * (1.0 - w) + target * w
            vs30 = min(vs30, blended)

    return int(round(max(150.0, min(850.0, vs30))))


def build_vs30_grid(step: float = 0.125) -> Path:
    """
    Build compact flat-array Vs30 lookup grid for O(1) Worker inference.
    Uses land-preferring median aggregation from USGS Global Hybrid Vs30 GeoTIFF
    when data/global_vs30.tif is present (ignoring ocean/ice/lake flags 600-603
    whenever land pixels exist in the cell); otherwise falls back to proxy.
    """
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    lat_min, lat_max, lon_min, lon_max = ASEAN_BOUNDS
    rows = int(round((lat_max - lat_min) / step))
    cols = int(round((lon_max - lon_min) / step))

    tif_path = DATA_DIR / "global_vs30.tif"
    provenance = "ASEAN geotechnical basin-highland model (drop data/global_vs30.tif to crop USGS GeoTIFF)"
    values: list[int] = []

    if tif_path.exists():
        import rasterio

        print(f"[GEO] Aggregating USGS Global Hybrid Vs30 GeoTIFF ({step} deg land-median) from {tif_path}...")
        with rasterio.open(tif_path) as src:
            arr = src.read(1)
            height, width = arr.shape
            for r in range(rows):
                cell_lat_south = lat_min + r * step
                cell_lat_north = cell_lat_south + step
                py0, _ = src.index(lon_min, cell_lat_north)
                py1, _ = src.index(lon_min, cell_lat_south)
                y0 = max(0, min(height - 1, min(py0, py1)))
                y1 = max(y0 + 1, min(height, max(py0, py1)))
                for c in range(cols):
                    cell_lon_west = lon_min + c * step
                    cell_lon_east = cell_lon_west + step
                    _, px0 = src.index(cell_lon_west, cell_lat_north)
                    _, px1 = src.index(cell_lon_east, cell_lat_north)
                    x0 = max(0, min(width - 1, min(px0, px1)))
                    x1 = max(x0 + 1, min(width, max(px0, px1)))

                    sub = arr[y0:y1, x0:x1]
                    valid = sub[np.isfinite(sub) & (sub > 0)]
                    if valid.size == 0:
                        val = 450.0
                    else:
                        # Exclude USGS special water/ice flags (600 ocean, 601-603 ice/glacier/lake)
                        # whenever at least 10% of the cell is land so coastal cities stay accurate.
                        land = valid[(valid < 599.5) | (valid > 603.5)]
                        if land.size >= max(1, int(0.10 * valid.size)):
                            val = float(np.median(land))
                        else:
                            val = float(np.median(valid))
                    values.append(int(round(max(100.0, min(1200.0, val)))))
        provenance = (
            f"USGS Global Hybrid Vs30 Mosaic (Wald & Allen 2007 / Heath et al. 2020) "
            f"cropped to ASEAN ({step} deg land-median)"
        )
    else:
        print("[GEO] Building compact ASEAN Vs30 lookup grid (proxy fallback)...")
        for r in range(rows):
            lat = lat_min + (r + 0.5) * step
            for c in range(cols):
                lon = lon_min + (c + 0.5) * step
                values.append(_geotechnical_vs30_asean(lat, lon))

    grid = {
        "latMin": lat_min,
        "latMax": lat_max,
        "lonMin": lon_min,
        "lonMax": lon_max,
        "step": step,
        "rows": rows,
        "cols": cols,
        "provenance": provenance,
        "bangkokBasinBox": {
            "latMin": 13.45,
            "latMax": 14.15,
            "lonMin": 100.25,
            "lonMax": 100.85,
            "mmiOffset": 0.25,
        },
        "values": values,
    }

    out_path = OUTPUT_DIR / "vs30_grid.json"
    out_path.write_text(json.dumps(grid, separators=(",", ":")), encoding="utf-8")
    if BACKEND_MODEL_DIR.exists():
        shutil.copy2(out_path, BACKEND_MODEL_DIR / "vs30_grid.json")
    size_kb = out_path.stat().st_size / 1024.0
    print(f"[GEO] Wrote vs30_grid.json ({rows}x{cols} = {len(values):,} cells, {size_kb:.1f} KB)")
    return out_path


def main() -> None:
    build_faults_geojson()
    build_vs30_grid(step=0.125)


if __name__ == "__main__":
    main()
