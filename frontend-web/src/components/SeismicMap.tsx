import L from 'leaflet';
import { Layers, MapPin, Pause, Play, RotateCcw, ShieldAlert, Waves } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatClockMMSS, formatThaiDuration } from '../lib/timeFormat';
import type { PredictionResult, StoredQuake } from '../types';

type BaseLayerKey = 'osm' | 'esri' | 'opentopo';

const TILE_LAYERS: Record<BaseLayerKey, { label: string; url: string; attribution: string }> = {
  osm: {
    label: 'OpenStreetMap',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  esri: {
    label: 'Esri World Topo',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
  opentopo: {
    label: 'OpenTopoMap',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenTopoMap (CC-BY-SA)',
  },
};

/** Move point along bearing toward user by distanceKm (clamped inside aftershock zone) */
function pointTowardUser(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  fraction: number
): [number, number] {
  const f = Math.max(0, Math.min(0.85, fraction));
  return [lat1 + (lat2 - lat1) * f, lon1 + (lon2 - lon1) * f];
}

interface SeismicMapProps {
  quakes: StoredQuake[];
  selectedQuakeId: string | null;
  prediction: PredictionResult | null;
  userLat: number;
  userLon: number;
  onSelectQuake: (quake: StoredQuake) => void;
  onChangeUserLocation: (lat: number, lon: number) => void;
}

export function SeismicMap({
  quakes,
  selectedQuakeId,
  prediction,
  userLat,
  userLon,
  onSelectQuake,
  onChangeUserLocation,
}: SeismicMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const faultsLayerRef = useRef<L.GeoJSON | null>(null);
  const ringsLayerRef = useRef<L.LayerGroup | null>(null);
  const waveLayerRef = useRef<L.LayerGroup | null>(null);
  const quakesLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.CircleMarker | null>(null);
  const tileErrorCountRef = useRef(0);

  // Wavefront circle refs for smooth 60fps updates without recreating layers
  const pWaveCircleRef = useRef<L.Circle | null>(null);
  const sWaveCircleRef = useRef<L.Circle | null>(null);
  const asWaveCircleRef = useRef<L.Circle | null>(null);
  const asOriginMarkerRef = useRef<L.CircleMarker | null>(null);

  const [baseLayer, setBaseLayer] = useState<BaseLayerKey>('osm');
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [showFaults, setShowFaults] = useState(true);
  const [faultCount, setFaultCount] = useState<number>(0);

  // Wave simulation animation state
  const [wavePlaying, setWavePlaying] = useState(false);
  const [waveSpeed, setWaveSpeed] = useState<1 | 5 | 15>(15);
  const [simElapsedSec, setSimElapsedSec] = useState(0);
  const [asWaveActive, setAsWaveActive] = useState(false);
  const [asElapsedSec, setAsElapsedSec] = useState(0);

  const isSimMode = prediction?.mode === 'simulation';
  const simKey = prediction
    ? `${prediction.mode}_${prediction.event.id}_${prediction.event.mag}_${prediction.event.lat}_${prediction.event.lon}_${prediction.event.depth}_${userLat}_${userLon}`
    : '';

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [15.5, 101.0],
      zoom: 5,
      minZoom: 4,
      maxZoom: 15,
      zoomControl: true,
    });

    ringsLayerRef.current = L.layerGroup().addTo(map);
    waveLayerRef.current = L.layerGroup().addTo(map);
    quakesLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onChangeUserLocation(Number(e.latlng.lat.toFixed(4)), Number(e.latlng.lng.toFixed(4)));
    });

    mapRef.current = map;

    fetch('/data/faults.geojson')
      .then((res) => (res.ok ? res.json() : null))
      .then((geojson) => {
        if (!geojson || !mapRef.current) return;
        const layer = L.geoJSON(geojson, {
          style: (feature) => {
            const isDmr = feature?.properties?.source === 'DMR_TH';
            return isDmr
              ? { color: '#b91c1c', weight: 2.6, opacity: 0.9 }
              : { color: '#92400e', weight: 1.1, opacity: 0.45 };
          },
          onEachFeature: (feature, fLayer) => {
            const p = feature.properties ?? {};
            const isDmr = p.source === 'DMR_TH';
            const title = isDmr ? `${p.name_th ?? p.name} (${p.name ?? ''})` : p.name ?? 'Active Fault';
            const extra = isDmr
              ? `กรมทรัพยากรธรณี (DMR) • ${p.provinces ?? ''} • ${p.slip_type ?? ''}`
              : `GEM Global Active Faults • ${p.slip_type ?? 'Unknown'}`;
            fLayer.bindTooltip(
              `<strong>${title}</strong><br/><span style="font-size:11px">${extra}</span>`,
              { sticky: true }
            );
          },
        }).addTo(mapRef.current);
        faultsLayerRef.current = layer;
        setFaultCount(Array.isArray(geojson.features) ? geojson.features.length : 0);
      })
      .catch(() => {});

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch tile layer with automatic 403/error fallback
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    tileErrorCountRef.current = 0;

    const cfg = TILE_LAYERS[baseLayer];
    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
    });

    layer.on('tileerror', () => {
      tileErrorCountRef.current += 1;
      if (baseLayer === 'osm' && tileErrorCountRef.current >= 3) {
        setFallbackNotice(
          'OpenStreetMap ตอบกลับช้าหรือติดข้อจำกัด Tile — สลับไปยัง Esri World Topo อัตโนมัติ'
        );
        setBaseLayer('esri');
      } else if (baseLayer === 'opentopo' && tileErrorCountRef.current >= 3) {
        setFallbackNotice('OpenTopoMap โหลดไม่สำเร็จ — สลับไปยัง Esri World Topo อัตโนมัติ');
        setBaseLayer('esri');
      }
    });

    layer.addTo(map);
    tileRef.current = layer;
  }, [baseLayer]);

  // Toggle active faults visibility
  useEffect(() => {
    const map = mapRef.current;
    const layer = faultsLayerRef.current;
    if (!map || !layer) return;
    if (showFaults) {
      if (!map.hasLayer(layer)) layer.addTo(map);
    } else if (map.hasLayer(layer)) {
      map.removeLayer(layer);
    }
  }, [showFaults]);

  // Render earthquake markers
  useEffect(() => {
    const group = quakesLayerRef.current;
    if (!group) return;
    group.clearLayers();

    for (const q of quakes) {
      const isSelected = q.id === selectedQuakeId;
      const radius = Math.max(4, Math.min(18, (q.mag - 1.5) * 3.1));
      const fillColor =
        q.mag >= 6.0 ? '#b91c1c' : q.mag >= 5.0 ? '#c2410c' : q.mag >= 4.0 ? '#ca8a04' : '#0f5c63';

      const marker = L.circleMarker([q.lat, q.lon], {
        radius: isSelected ? radius + 2.5 : radius,
        color: isSelected ? '#111827' : '#ffffff',
        weight: isSelected ? 2.5 : 1,
        fillColor,
        fillOpacity: isSelected ? 0.95 : 0.72,
      });

      marker.bindTooltip(
        `<strong>${q.magType} ${q.mag.toFixed(1)}</strong> — ${q.place}<br/>ลึก ${q.depth.toFixed(1)} กม. • แหล่งข้อมูล: ${q.mergedSources.join('+')}`,
        { direction: 'top' }
      );
      marker.on('click', () => onSelectQuake(q));
      marker.addTo(group);
    }
  }, [quakes, selectedQuakeId, onSelectQuake]);

  // Render static shaking rings, geodesic line to user, & setup wavefront circles
  useEffect(() => {
    const group = ringsLayerRef.current;
    const waveGroup = waveLayerRef.current;
    const map = mapRef.current;
    if (!group || !waveGroup || !map) return;

    group.clearLayers();
    waveGroup.clearLayers();
    pWaveCircleRef.current = null;
    sWaveCircleRef.current = null;
    asWaveCircleRef.current = null;
    asOriginMarkerRef.current = null;

    if (!prediction) return;

    const { lat, lon, mag, magType, place } = prediction.event;
    const { feltMmi3Km, moderateRiskMmi45Km, highRiskMmi6Km, aftershockZoneKm } = prediction.radii;

    if (feltMmi3Km > 0) {
      L.circle([lat, lon], {
        radius: feltMmi3Km * 1000,
        color: '#ca8a04',
        weight: 1.4,
        fillColor: '#eab308',
        fillOpacity: 0.06,
      }).addTo(group);
    }
    if (moderateRiskMmi45Km > 0) {
      L.circle([lat, lon], {
        radius: moderateRiskMmi45Km * 1000,
        color: '#c2410c',
        weight: 1.7,
        fillColor: '#f97316',
        fillOpacity: 0.12,
      }).addTo(group);
    }
    if (highRiskMmi6Km > 0) {
      L.circle([lat, lon], {
        radius: highRiskMmi6Km * 1000,
        color: '#b91c1c',
        weight: 2.1,
        fillColor: '#dc2626',
        fillOpacity: 0.18,
      }).addTo(group);
    }

    // Wells-Coppersmith aftershock zone (dashed teal ring)
    L.circle([lat, lon], {
      radius: aftershockZoneKm * 1000,
      color: '#0f5c63',
      weight: 2,
      dashArray: '6 6',
      fill: false,
    }).addTo(group);

    // Line from epicenter to user pin so wave arrival target is obvious
    L.polyline(
      [
        [lat, lon],
        [userLat, userLon],
      ],
      {
        color: '#334155',
        weight: 1.5,
        dashArray: '4 6',
        opacity: 0.75,
      }
    ).addTo(group);

    // Highlight active epicenter
    L.circleMarker([lat, lon], {
      radius: 8,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#b91c1c',
      fillOpacity: 1,
    })
      .bindTooltip(`ศูนย์กลาง: ${magType} ${mag.toFixed(1)} — ${place}`, { direction: 'top' })
      .addTo(group);

    // Create animated P-wave & S-wave circles for Simulation Mode
    if (prediction.mode === 'simulation') {
      pWaveCircleRef.current = L.circle([lat, lon], {
        radius: 0,
        color: '#0284c7',
        weight: 2.5,
        dashArray: '8 5',
        fillColor: '#38bdf8',
        fillOpacity: 0.05,
        interactive: false,
      }).addTo(waveGroup);

      sWaveCircleRef.current = L.circle([lat, lon], {
        radius: 0,
        color: '#dc2626',
        weight: 3.2,
        fillColor: '#ef4444',
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(waveGroup);

      // Fit both epicenter and user pin cleanly so user sees the wave travel all the way to them
      const bounds = L.latLngBounds([
        [lat, lon],
        [userLat, userLon],
      ]);
      map.fitBounds(bounds.pad(0.28), { maxZoom: 8, animate: true });
      setSimElapsedSec(0);
      setAsWaveActive(false);
      setAsElapsedSec(0);
      setWavePlaying(true);
    } else {
      setWavePlaying(false);
      setSimElapsedSec(0);
      setAsWaveActive(false);
      map.flyTo([lat, lon], mag >= 6.5 ? 6 : 7, { duration: 0.6 });
    }
  }, [simKey]);

  // Trigger aftershock wave pulse when user injects an aftershock in Simulation Mode
  const injectedCount = prediction?.simulationMeta?.injectedCount ?? 0;
  const prevInjectedRef = useRef(injectedCount);
  useEffect(() => {
    if (isSimMode && injectedCount > prevInjectedRef.current) {
      setAsWaveActive(true);
      setAsElapsedSec(0);
    }
    prevInjectedRef.current = injectedCount;
  }, [isSimMode, injectedCount]);

  // 60fps requestAnimationFrame wave propagation loop
  useEffect(() => {
    if (!isSimMode || !prediction) return;
    if (!wavePlaying && !asWaveActive) return;

    const vp = prediction.siteImpact.vpKmPerSec ?? 6.0;
    const vs = prediction.siteImpact.vsKmPerSec ?? 3.5;
    const depth = prediction.event.depth;
    const maxMainSec = Math.max(prediction.siteImpact.sWaveSec * 1.15, 25);
    const maxAsSec = Math.max(
      (prediction.aftershockTiming?.conditionalWaveArrival.minSSec ?? prediction.siteImpact.sWaveSec) * 1.2,
      20
    );

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dtReal = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const dtSim = dtReal * waveSpeed;

      if (wavePlaying) {
        setSimElapsedSec((prev) => {
          const next = prev + dtSim;
          if (next >= maxMainSec) {
            setWavePlaying(false);
            return maxMainSec;
          }
          return next;
        });
      }

      if (asWaveActive) {
        setAsElapsedSec((prev) => {
          const next = prev + dtSim;
          if (next >= maxAsSec) {
            setAsWaveActive(false);
            return maxAsSec;
          }
          return next;
        });
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isSimMode, prediction, wavePlaying, asWaveActive, waveSpeed]);

  // Sync Leaflet wavefront circle radii with current simElapsedSec & asElapsedSec
  useEffect(() => {
    if (!isSimMode || !prediction) return;
    const vp = prediction.siteImpact.vpKmPerSec ?? 6.0;
    const vs = prediction.siteImpact.vsKmPerSec ?? 3.5;
    const depth = prediction.event.depth;

    const pDistHyp = vp * simElapsedSec;
    const sDistHyp = vs * simElapsedSec;
    const pRadiusM = pDistHyp > depth ? Math.sqrt(pDistHyp * pDistHyp - depth * depth) * 1000 : 0;
    const sRadiusM = sDistHyp > depth ? Math.sqrt(sDistHyp * sDistHyp - depth * depth) * 1000 : 0;

    pWaveCircleRef.current?.setRadius(pRadiusM);
    sWaveCircleRef.current?.setRadius(sRadiusM);

    // Aftershock simulated wave originating on closest edge of Wells-Coppersmith zone
    const waveGroup = waveLayerRef.current;
    if (asWaveActive && waveGroup) {
      const epiDist = Math.max(1, prediction.siteImpact.epicentralDistKm);
      const frac = Math.min(0.75, prediction.radii.aftershockZoneKm / epiDist);
      const [asLat, asLon] = pointTowardUser(
        prediction.event.lat,
        prediction.event.lon,
        userLat,
        userLon,
        frac
      );

      if (!asWaveCircleRef.current) {
        asWaveCircleRef.current = L.circle([asLat, asLon], {
          radius: 0,
          color: '#d97706',
          weight: 2.8,
          dashArray: '5 4',
          fillColor: '#f59e0b',
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(waveGroup);
      }
      if (!asOriginMarkerRef.current) {
        asOriginMarkerRef.current = L.circleMarker([asLat, asLon], {
          radius: 5.5,
          color: '#ffffff',
          weight: 2,
          fillColor: '#d97706',
          fillOpacity: 1,
        })
          .bindTooltip('จุดกำเนิดคลื่น Aftershock จำลอง (ขอบเขตอาฟเตอร์ช็อกใกล้ผู้ใช้)', {
            direction: 'top',
          })
          .addTo(waveGroup);
      }
      const asHyp = vs * asElapsedSec;
      const asRadiusM = asHyp > depth ? Math.sqrt(asHyp * asHyp - depth * depth) * 1000 : 0;
      asWaveCircleRef.current.setLatLng([asLat, asLon]);
      asWaveCircleRef.current.setRadius(asRadiusM);
      asOriginMarkerRef.current.setLatLng([asLat, asLon]);
    } else if (!asWaveActive && asWaveCircleRef.current) {
      asWaveCircleRef.current.setRadius(0);
    }
  }, [isSimMode, prediction, simElapsedSec, asWaveActive, asElapsedSec, userLat, userLon]);

  // Render user/device pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng([userLat, userLon]);
    } else {
      userMarkerRef.current = L.circleMarker([userLat, userLon], {
        radius: 7,
        color: '#ffffff',
        weight: 2.5,
        fillColor: '#0f5c63',
        fillOpacity: 1,
      })
        .bindTooltip('ตำแหน่งผู้ใช้งาน / โหนด IoT (คลิกบนแผนที่เพื่อย้ายจุด)', { direction: 'top' })
        .addTo(map);
    }
  }, [userLat, userLon]);

  const pArrival = prediction?.siteImpact.pWaveSec ?? 0;
  const sArrival = prediction?.siteImpact.sWaveSec ?? 0;
  const pRem = Math.max(0, pArrival - simElapsedSec);
  const sRem = Math.max(0, sArrival - simElapsedSec);
  const sProgress = sArrival > 0 ? Math.min(100, (simElapsedSec / sArrival) * 100) : 100;

  const asMinS = prediction?.aftershockTiming?.conditionalWaveArrival.minSSec ?? sArrival;
  const asRem = Math.max(0, asMinS - asElapsedSec);

  return (
    <div className="bg-base-100 border border-base-300 rounded-box overflow-hidden flex flex-col">
      <div className="px-4 py-2.5 border-b border-base-300 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-primary shrink-0" />
          <h2 className="font-semibold text-sm sm:text-base">
            แผนที่แผ่นดินไหว แนวรอยเลื่อนมีพลัง และรัศมีแรงสั่นสะเทือน (อาเซียน)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setShowFaults((v) => !v)}
            className={`btn btn-xs min-h-8 ${showFaults ? 'btn-primary' : 'btn-ghost border border-base-300'}`}
          >
            <Layers className="w-3.5 h-3.5" />
            รอยเลื่อน ({faultCount > 0 ? `${faultCount}` : 'DMR+GEM'})
          </button>

          <select
            aria-label="เลือกชั้นแผนที่ฐาน"
            className="select select-xs select-bordered min-h-8"
            value={baseLayer}
            onChange={(e) => {
              setFallbackNotice(null);
              setBaseLayer(e.target.value as BaseLayerKey);
            }}
          >
            <option value="osm">OpenStreetMap</option>
            <option value="esri">Esri World Topo (สำรอง)</option>
            <option value="opentopo">OpenTopoMap (สำรอง)</option>
          </select>
        </div>
      </div>

      {/* Live Wave Propagation Animation Control & Countdown Bar (Simulation Mode) */}
      {isSimMode && prediction && (
        <div className="px-4 py-2.5 bg-base-200/80 border-b border-base-300 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (!wavePlaying && simElapsedSec >= sArrival * 1.1) {
                    setSimElapsedSec(0);
                  }
                  setWavePlaying((p) => !p);
                }}
                className="btn btn-xs btn-primary min-h-8"
              >
                {wavePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {wavePlaying ? 'หยุดคลื่น' : 'เล่นคลื่นจำลอง'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSimElapsedSec(0);
                  setWavePlaying(true);
                }}
                className="btn btn-xs btn-outline min-h-8"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                เริ่มใหม่
              </button>

              <div className="join border border-base-300 rounded">
                {([1, 5, 15] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setWaveSpeed(spd)}
                    className={`btn btn-xs join-item min-h-8 font-data ${
                      waveSpeed === spd ? 'btn-neutral' : 'btn-ghost'
                    }`}
                    title={spd === 1 ? 'ความเร็วเวลาจริง (1 วินาที = 1 วินาที)' : `เร่งความเร็ว ${spd} เท่า`}
                  >
                    {spd}×
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setAsElapsedSec(0);
                  setAsWaveActive(true);
                }}
                className="btn btn-xs btn-accent btn-outline min-h-8"
              >
                <Waves className="w-3.5 h-3.5" />
                ปล่อยคลื่น Aftershock จำลอง
              </button>
            </div>

            <div className="font-data text-xs text-base-content/80">
              เวลาจำลอง t = <strong>{formatClockMMSS(simElapsedSec)}</strong>
            </div>
          </div>

          {/* Live Minute/Second Arrival Readouts */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="bg-base-100 border border-[#0284c7]/40 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0284c7] inline-block" />
                คลื่น P ถึงจุดเรา
              </span>
              <span className="font-data font-semibold text-[#0284c7]">
                {pRem > 0 ? `อีก ${formatThaiDuration(pRem)}` : 'ถึงจุดเราแล้ว'}
              </span>
            </div>

            <div className="bg-base-100 border border-[#dc2626]/40 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626] inline-block" />
                คลื่น S (แรงสั่นหลัก)
              </span>
              <span className="font-data font-semibold text-error">
                {sRem > 0 ? `อีก ${formatThaiDuration(sRem)}` : 'คลื่น S ถึงจุดเราแล้ว!'}
              </span>
            </div>

            <div className="bg-base-100 border border-[#d97706]/40 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#d97706] inline-block" />
                คลื่น Aftershock (ถ้าเกิดขอบเขตใกล้สุด)
              </span>
              <span className="font-data font-semibold text-accent">
                {asWaveActive
                  ? asRem > 0
                    ? `อีก ${formatThaiDuration(asRem)}`
                    : 'ถึงจุดเราแล้ว'
                  : formatThaiDuration(asMinS)}
              </span>
            </div>
          </div>

          <progress
            className="progress progress-error w-full h-1.5"
            value={sProgress}
            max={100}
            aria-label="ความคืบหน้าคลื่น S ถึงตำแหน่งผู้ใช้"
          />
        </div>
      )}

      {fallbackNotice && (
        <div className="px-4 py-1.5 bg-warning/15 text-warning text-xs flex items-center gap-2 border-b border-base-300">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          <span>{fallbackNotice}</span>
        </div>
      )}

      <div ref={containerRef} className="w-full h-[380px] sm:h-[460px]" />

      <div className="px-4 py-2 border-t border-base-300 bg-base-200/60 flex flex-wrap items-center justify-between gap-2 text-xs text-base-content/80">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#b91c1c] inline-block" />
            MMI VI+ (เสี่ยงสูง)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#c2410c] inline-block" />
            MMI IV–V (เตือนภัย)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#ca8a04] inline-block" />
            MMI III (รับรู้ได้)
          </span>
          {isSimMode && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 border-t-2 border-dashed border-[#0284c7] inline-block" />
                คลื่น P
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 border-t-2 border-[#dc2626] inline-block" />
                คลื่น S
              </span>
            </>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-dashed border-[#0f5c63] inline-block" />
            เขตอาฟเตอร์ช็อก
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-[#b91c1c] inline-block" />
            16 รอยเลื่อนไทย (DMR)
          </span>
        </div>
        <span className="font-data text-[11px]">
          พิกัดผู้ใช้: {userLat.toFixed(4)}, {userLon.toFixed(4)} (คลิกบนแผนที่เพื่อย้ายจุด)
        </span>
      </div>
    </div>
  );
}
