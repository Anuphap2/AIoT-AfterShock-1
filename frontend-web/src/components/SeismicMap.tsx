import L from 'leaflet';
import {
  Crosshair,
  Hand,
  Layers,
  LocateFixed,
  MapPin,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Waves,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SimulatedAftershock } from '../lib/aftershockSim';
import { formatClockMMSS, formatThaiDuration } from '../lib/timeFormat';
import type { PredictionResult, StoredQuake } from '../types';

type BaseLayerKey = 'esri' | 'esri-street' | 'osm';
type MapClickMode = 'browse' | 'pick-user' | 'pick-epicenter';

const TILE_LAYERS: Record<BaseLayerKey, { label: string; url: string; attribution: string }> = {
  esri: {
    label: 'แผนที่ภูมิประเทศ',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
  'esri-street': {
    label: 'แผนที่ถนนและเมือง',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
  osm: {
    label: 'OpenStreetMap',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
};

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

function makeUserPinIcon(label: string) {
  return L.divIcon({
    className: 'custom-user-pin',
    iconSize: [180, 44],
    iconAnchor: [90, 36],
    html: `
      <div style="width:180px;display:flex;flex-direction:column;align-items:center;pointer-events:auto;cursor:grab;">
        <div style="background:#0f5c63;color:#ffffff;font-family:'IBM Plex Sans Thai',sans-serif;font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.3);white-space:nowrap;">
          คุณอยู่ที่นี่ (${label})
        </div>
        <div style="width:14px;height:14px;border-radius:999px;background:#0f5c63;border:3px solid #ffffff;box-shadow:0 0 0 3px rgba(15,92,99,0.32),0 2px 6px rgba(0,0,0,0.35);margin-top:2px;"></div>
      </div>
    `,
  });
}

function makeEpicenterPinIcon(magText: string) {
  return L.divIcon({
    className: 'custom-epicenter-pin',
    iconSize: [140, 46],
    iconAnchor: [70, 12],
    html: `
      <div style="width:140px;display:flex;flex-direction:column;align-items:center;pointer-events:none;">
        <div style="width:18px;height:18px;border-radius:999px;background:#b91c1c;border:3px solid #ffffff;box-shadow:0 0 0 4px rgba(185,28,28,0.3);"></div>
        <div style="margin-top:3px;background:#991b1b;color:#ffffff;font-family:'IBM Plex Sans Thai',sans-serif;font-size:10px;font-weight:700;padding:2px 7px;border-radius:4px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.28);">
          ศูนย์กลาง ${magText}
        </div>
      </div>
    `,
  });
}

interface SeismicMapProps {
  quakes: StoredQuake[];
  selectedQuakeId: string | null;
  prediction: PredictionResult | null;
  userLat: number;
  userLon: number;
  locationLabel: string;
  simulatedAftershocks?: SimulatedAftershock[];
  activeSimAftershockId?: string | null;
  onSelectQuake: (quake: StoredQuake) => void;
  onChangeUserLocation: (lat: number, lon: number, label?: string) => void;
  onPickSimEpicenter?: (lat: number, lon: number) => void;
}

export function SeismicMap({
  quakes,
  selectedQuakeId,
  prediction,
  userLat,
  userLon,
  locationLabel,
  simulatedAftershocks = [],
  activeSimAftershockId = null,
  onSelectQuake,
  onChangeUserLocation,
  onPickSimEpicenter,
}: SeismicMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const faultsLayerRef = useRef<L.GeoJSON | null>(null);
  const ringsLayerRef = useRef<L.LayerGroup | null>(null);
  const waveLayerRef = useRef<L.LayerGroup | null>(null);
  const quakesLayerRef = useRef<L.LayerGroup | null>(null);
  const simAsLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const userHaloRef = useRef<L.Circle | null>(null);
  const hoverLayerRef = useRef<L.LayerGroup | null>(null);
  const hoverRingRef = useRef<L.Circle | null>(null);
  const hoverDotRef = useRef<L.CircleMarker | null>(null);
  const tileErrorCountRef = useRef(0);

  const pWaveCircleRef = useRef<L.Circle | null>(null);
  const sWaveCircleRef = useRef<L.Circle | null>(null);
  const asWaveCircleRef = useRef<L.Circle | null>(null);
  const asOriginMarkerRef = useRef<L.CircleMarker | null>(null);

  const [baseLayer, setBaseLayer] = useState<BaseLayerKey>('esri');
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [showFaults, setShowFaults] = useState(true);
  const [faultCount, setFaultCount] = useState<number>(0);
  const [clickMode, setClickMode] = useState<MapClickMode>('browse');
  const [hoverCoords, setHoverCoords] = useState<[number, number] | null>(null);

  const clickModeRef = useRef<MapClickMode>('browse');
  clickModeRef.current = clickMode;
  const onChangeUserRef = useRef(onChangeUserLocation);
  onChangeUserRef.current = onChangeUserLocation;
  const onPickSimRef = useRef(onPickSimEpicenter);
  onPickSimRef.current = onPickSimEpicenter;
  const aftershockZoneKmRef = useRef(prediction?.radii.aftershockZoneKm ?? 35);
  aftershockZoneKmRef.current = prediction?.radii.aftershockZoneKm ?? 35;

  // Wave simulation animation state
  const [wavePlaying, setWavePlaying] = useState(false);
  const [waveSpeed, setWaveSpeed] = useState<1 | 5 | 15>(15);
  const [simElapsedSec, setSimElapsedSec] = useState(0);
  const [asWaveActive, setAsWaveActive] = useState(false);
  const [asElapsedSec, setAsElapsedSec] = useState(0);
  const [asOriginOverride, setAsOriginOverride] = useState<[number, number] | null>(null);

  const isSimMode = prediction?.mode === 'simulation';
  const simKey = prediction
    ? `${prediction.mode}_${prediction.event.id}_${prediction.event.mag}_${prediction.event.lat}_${prediction.event.lon}_${prediction.event.depth}_${userLat}_${userLon}`
    : '';

  useEffect(() => {
    if (!isSimMode && clickMode === 'pick-epicenter') {
      setClickMode('browse');
    }
  }, [isSimMode, clickMode]);

  // Clear hover target ring whenever exiting pick mode
  useEffect(() => {
    if (clickMode === 'browse') {
      hoverLayerRef.current?.clearLayers();
      hoverRingRef.current = null;
      hoverDotRef.current = null;
      setHoverCoords(null);
    }
    // Re-sync Leaflet tile viewport whenever banner height changes
    window.setTimeout(() => mapRef.current?.invalidateSize(), 50);
  }, [clickMode, isSimMode, fallbackNotice]);

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [15.5, 101.0],
      zoom: 5,
      minZoom: 4,
      maxZoom: 15,
      zoomControl: true,
    });

    ringsLayerRef.current = L.layerGroup().addTo(map);
    waveLayerRef.current = L.layerGroup().addTo(map);
    quakesLayerRef.current = L.layerGroup().addTo(map);
    simAsLayerRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);
    hoverLayerRef.current = L.layerGroup().addTo(map);

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      const mode = clickModeRef.current;
      const hLayer = hoverLayerRef.current;
      if (mode === 'browse' || !hLayer) return;

      const lat = Number(e.latlng.lat.toFixed(4));
      const lon = Number(e.latlng.lng.toFixed(4));
      setHoverCoords([lat, lon]);

      const isUserPick = mode === 'pick-user';
      const color = isUserPick ? '#0f5c63' : '#dc2626';
      const fillColor = isUserPick ? '#14b8a6' : '#ef4444';
      const radiusM = isUserPick ? 28_000 : Math.max(20, aftershockZoneKmRef.current) * 1000;

      if (!hoverRingRef.current) {
        hoverRingRef.current = L.circle([lat, lon], {
          radius: radiusM,
          color,
          weight: 2.2,
          dashArray: '6 5',
          fillColor,
          fillOpacity: 0.16,
          interactive: false,
        }).addTo(hLayer);
      } else {
        hoverRingRef.current.setLatLng([lat, lon]);
        hoverRingRef.current.setRadius(radiusM);
        hoverRingRef.current.setStyle({ color, fillColor });
      }

      if (!hoverDotRef.current) {
        hoverDotRef.current = L.circleMarker([lat, lon], {
          radius: 7,
          color: '#ffffff',
          weight: 2.5,
          fillColor: color,
          fillOpacity: 0.95,
          interactive: false,
        }).addTo(hLayer);
      } else {
        hoverDotRef.current.setLatLng([lat, lon]);
        hoverDotRef.current.setStyle({ fillColor: color });
      }
    });

    map.on('mouseout', () => {
      if (clickModeRef.current !== 'browse') {
        hoverLayerRef.current?.clearLayers();
        hoverRingRef.current = null;
        hoverDotRef.current = null;
        setHoverCoords(null);
      }
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      const lat = Number(e.latlng.lat.toFixed(4));
      const lon = Number(e.latlng.lng.toFixed(4));
      if (clickModeRef.current === 'pick-user') {
        onChangeUserRef.current(lat, lon, 'จุดที่ปักบนแผนที่');
        setClickMode('browse');
      } else if (clickModeRef.current === 'pick-epicenter' && onPickSimRef.current) {
        onPickSimRef.current(lat, lon);
        setClickMode('browse');
      }
    });

    const resizeObs = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObs.observe(el);

    mapRef.current = map;

    fetch('/data/faults.geojson')
      .then((res) => (res.ok ? res.json() : null))
      .then((geojson) => {
        if (!geojson || !mapRef.current) return;
        const layer = L.geoJSON(geojson, {
          style: (feature) => {
            const isDmr = feature?.properties?.source === 'DMR_TH';
            return isDmr
              ? { color: '#b91c1c', weight: 2.5, opacity: 0.9 }
              : { color: '#92400e', weight: 1.0, opacity: 0.35 };
          },
          onEachFeature: (feature, fLayer) => {
            const p = feature.properties ?? {};
            const isDmr = p.source === 'DMR_TH';
            const title = isDmr ? `${p.name_th ?? p.name}` : p.name ?? 'แนวรอยเลื่อน';
            const extra = isDmr
              ? `รอยเลื่อนไทย (กรมทรัพยากรธรณี) ${p.provinces ?? ''}`
              : `แนวรอยเลื่อนอาเซียน (GEM)`;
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
      resizeObs.disconnect();
      userMarkerRef.current = null;
      userHaloRef.current = null;
      hoverRingRef.current = null;
      hoverDotRef.current = null;
      tileRef.current = null;
      faultsLayerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch tile layer with fast automatic fallback
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) map.removeLayer(tileRef.current);
    tileErrorCountRef.current = 0;

    const cfg = TILE_LAYERS[baseLayer];
    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
      crossOrigin: true,
    });

    layer.on('tileerror', () => {
      tileErrorCountRef.current += 1;
      if (tileErrorCountRef.current >= 3) {
        if (baseLayer === 'osm') {
          setFallbackNotice('OpenStreetMap ตอบกลับช้า ระบบสลับไปใช้แผนที่ภูมิประเทศให้อัตโนมัติ');
          setBaseLayer('esri');
        } else if (baseLayer === 'esri') {
          setFallbackNotice('สลับไปใช้แผนที่ถนนสำรองอัตโนมัติ');
          setBaseLayer('esri-street');
        }
      }
    });

    layer.addTo(map);
    tileRef.current = layer;
    map.invalidateSize();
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

  // Render live earthquake markers
  useEffect(() => {
    const group = quakesLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (isSimMode) return;

    for (const q of quakes) {
      const isSelected = q.id === selectedQuakeId;
      const radius = Math.max(4.5, Math.min(16, (q.mag - 1.5) * 2.9));
      const fillColor =
        q.mag >= 6.0 ? '#b91c1c' : q.mag >= 5.0 ? '#c2410c' : q.mag >= 4.0 ? '#ca8a04' : '#64748b';

      const marker = L.circleMarker([q.lat, q.lon], {
        radius: isSelected ? radius + 2.5 : radius,
        color: isSelected ? '#111827' : '#ffffff',
        weight: isSelected ? 2.5 : 1.2,
        fillColor,
        fillOpacity: isSelected ? 0.95 : 0.72,
      });

      marker.bindTooltip(
        `<strong>${q.magType} ${q.mag.toFixed(1)}</strong> — ${q.place}<br/>ลึก ${q.depth.toFixed(0)} กม. (คลิกเพื่อดูรายละเอียด)`,
        { direction: 'top' }
      );
      marker.on('click', () => {
        if (clickModeRef.current === 'browse') onSelectQuake(q);
      });
      marker.addTo(group);
    }
  }, [quakes, selectedQuakeId, isSimMode, onSelectQuake]);

  // Render simulated aftershock markers on map inside the Wells-Coppersmith zone
  useEffect(() => {
    const group = simAsLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!isSimMode || simulatedAftershocks.length === 0) return;

    for (const item of simulatedAftershocks) {
      const isActive = item.id === activeSimAftershockId;
      const radius = Math.max(5.5, Math.min(13, (item.mag - 2.5) * 3.2));
      const marker = L.circleMarker([item.lat, item.lon], {
        radius: isActive ? radius + 2.5 : radius,
        color: isActive ? '#7c2d12' : '#ffffff',
        weight: isActive ? 2.8 : 1.5,
        fillColor: '#f59e0b',
        fillOpacity: isActive ? 1 : 0.85,
      });
      marker.bindTooltip(
        `<strong>อาฟเตอร์ช็อกจำลอง #${item.index} (M${item.mag.toFixed(1)})</strong><br/>หลังเหตุหลัก +${item.hoursAfterMainshock.toFixed(2)} ชม. · ห่างคุณ ${item.distToUserKm} กม.<br/><span style="font-size:10px">คลิกเพื่อปล่อยคลื่นจากจุดนี้</span>`,
        { direction: 'top' }
      );
      marker.on('click', () => {
        if (clickModeRef.current !== 'browse') return;
        setAsOriginOverride([item.lat, item.lon]);
        setAsElapsedSec(0);
        setAsWaveActive(true);
      });
      marker.addTo(group);
    }
  }, [isSimMode, simulatedAftershocks, activeSimAftershockId]);

  useEffect(() => {
    if (!isSimMode || !activeSimAftershockId) return;
    const hit = simulatedAftershocks.find((s) => s.id === activeSimAftershockId);
    if (hit) {
      setAsOriginOverride([hit.lat, hit.lon]);
      setAsElapsedSec(0);
      setAsWaveActive(true);
    }
  }, [isSimMode, activeSimAftershockId, simulatedAftershocks]);

  // Render shaking rings, connector line, epicenter marker, & wavefront setup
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

    const { lat, lon, mag, magType } = prediction.event;
    const { feltMmi3Km, moderateRiskMmi45Km, highRiskMmi6Km, aftershockZoneKm } = prediction.radii;

    if (feltMmi3Km > 0) {
      L.circle([lat, lon], {
        radius: feltMmi3Km * 1000,
        color: '#ca8a04',
        weight: 1.3,
        fillColor: '#eab308',
        fillOpacity: 0.06,
        interactive: false,
      }).addTo(group);
    }
    if (moderateRiskMmi45Km > 0) {
      L.circle([lat, lon], {
        radius: moderateRiskMmi45Km * 1000,
        color: '#c2410c',
        weight: 1.6,
        fillColor: '#f97316',
        fillOpacity: 0.11,
        interactive: false,
      }).addTo(group);
    }
    if (highRiskMmi6Km > 0) {
      L.circle([lat, lon], {
        radius: highRiskMmi6Km * 1000,
        color: '#b91c1c',
        weight: 2.0,
        fillColor: '#dc2626',
        fillOpacity: 0.17,
        interactive: false,
      }).addTo(group);
    }

    L.circle([lat, lon], {
      radius: aftershockZoneKm * 1000,
      color: '#0f5c63',
      weight: 2,
      dashArray: '6 6',
      fill: false,
      interactive: false,
    }).addTo(group);

    L.polyline(
      [
        [lat, lon],
        [userLat, userLon],
      ],
      {
        color: '#0f5c63',
        weight: 1.8,
        dashArray: '5 6',
        opacity: 0.75,
        interactive: false,
      }
    ).addTo(group);

    L.marker([lat, lon], {
      icon: makeEpicenterPinIcon(`${magType} ${mag.toFixed(1)}`),
      interactive: false,
      zIndexOffset: 500,
    }).addTo(group);

    if (prediction.mode === 'simulation') {
      pWaveCircleRef.current = L.circle([lat, lon], {
        radius: 0,
        color: '#0284c7',
        weight: 2.4,
        dashArray: '8 5',
        fillColor: '#38bdf8',
        fillOpacity: 0.05,
        interactive: false,
      }).addTo(waveGroup);

      sWaveCircleRef.current = L.circle([lat, lon], {
        radius: 0,
        color: '#dc2626',
        weight: 3.0,
        fillColor: '#ef4444',
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(waveGroup);

      const bounds = L.latLngBounds([
        [lat, lon],
        [userLat, userLon],
      ]);
      map.fitBounds(bounds.pad(0.28), { maxZoom: 8, animate: true });
      setSimElapsedSec(0);
      setAsWaveActive(false);
      setAsElapsedSec(0);
      setAsOriginOverride(null);
      setWavePlaying(true);
    } else {
      setWavePlaying(false);
      setSimElapsedSec(0);
      setAsWaveActive(false);
      const bounds = L.latLngBounds([
        [lat, lon],
        [userLat, userLon],
      ]);
      map.fitBounds(bounds.pad(0.25), { maxZoom: 7, animate: true });
    }
  }, [simKey]);

  const injectedCount = prediction?.simulationMeta?.injectedCount ?? 0;
  const prevInjectedRef = useRef(injectedCount);
  useEffect(() => {
    if (isSimMode && injectedCount > prevInjectedRef.current && simulatedAftershocks.length === 0) {
      setAsOriginOverride(null);
      setAsWaveActive(true);
      setAsElapsedSec(0);
    }
    prevInjectedRef.current = injectedCount;
  }, [isSimMode, injectedCount, simulatedAftershocks.length]);

  useEffect(() => {
    if (!isSimMode || !prediction) return;
    if (!wavePlaying && !asWaveActive) return;

    const maxMainSec = Math.max(prediction.siteImpact.sWaveSec * 1.15, 25);
    const maxAsSec = Math.max(
      (prediction.aftershockTiming?.conditionalWaveArrival.minSSec ?? prediction.siteImpact.sWaveSec) * 1.25,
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

    const waveGroup = waveLayerRef.current;
    if (asWaveActive && waveGroup) {
      const epiDist = Math.max(1, prediction.siteImpact.epicentralDistKm);
      const frac = Math.min(0.75, prediction.radii.aftershockZoneKm / epiDist);
      const [asLat, asLon] =
        asOriginOverride ??
        pointTowardUser(prediction.event.lat, prediction.event.lon, userLat, userLon, frac);

      if (!asWaveCircleRef.current) {
        asWaveCircleRef.current = L.circle([asLat, asLon], {
          radius: 0,
          color: '#d97706',
          weight: 2.8,
          dashArray: '5 4',
          fillColor: '#f59e0b',
          fillOpacity: 0.16,
          interactive: false,
        }).addTo(waveGroup);
      }
      if (!asOriginMarkerRef.current) {
        asOriginMarkerRef.current = L.circleMarker([asLat, asLon], {
          radius: 6,
          color: '#ffffff',
          weight: 2,
          fillColor: '#d97706',
          fillOpacity: 1,
          interactive: false,
        }).addTo(waveGroup);
      }
      const asHyp = vs * asElapsedSec;
      const asRadiusM = asHyp > depth ? Math.sqrt(asHyp * asHyp - depth * depth) * 1000 : 0;
      asWaveCircleRef.current.setLatLng([asLat, asLon]);
      asWaveCircleRef.current.setRadius(asRadiusM);
      asOriginMarkerRef.current.setLatLng([asLat, asLon]);
    } else if (!asWaveActive && asWaveCircleRef.current) {
      asWaveCircleRef.current.setRadius(0);
    }
  }, [isSimMode, prediction, simElapsedSec, asWaveActive, asElapsedSec, asOriginOverride, userLat, userLon]);

  // Render unmistakable draggable "คุณอยู่ที่นี่" pin + visible teal halo ring
  useEffect(() => {
    const group = userLayerRef.current;
    if (!group) return;

    if (userHaloRef.current) {
      userHaloRef.current.setLatLng([userLat, userLon]);
    } else {
      userHaloRef.current = L.circle([userLat, userLon], {
        radius: 30_000,
        color: '#0f5c63',
        weight: 2,
        dashArray: '4 4',
        fillColor: '#14b8a6',
        fillOpacity: 0.16,
        interactive: false,
      }).addTo(group);
    }

    const icon = makeUserPinIcon(locationLabel);
    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng([userLat, userLon]);
      userMarkerRef.current.setIcon(icon);
    } else {
      const marker = L.marker([userLat, userLon], {
        icon,
        draggable: true,
        zIndexOffset: 1000,
      }).addTo(group);
      marker.on('drag', () => {
        const pos = marker.getLatLng();
        userHaloRef.current?.setLatLng(pos);
      });
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onChangeUserRef.current(
          Number(pos.lat.toFixed(4)),
          Number(pos.lng.toFixed(4)),
          'จุดที่ลากหมุดบนแผนที่'
        );
      });
      userMarkerRef.current = marker;
    }
  }, [userLat, userLon, locationLabel]);

  const handleFitBoth = () => {
    const map = mapRef.current;
    if (!map) return;
    if (prediction) {
      const bounds = L.latLngBounds([
        [prediction.event.lat, prediction.event.lon],
        [userLat, userLon],
      ]);
      map.fitBounds(bounds.pad(0.28), { maxZoom: 8, animate: true });
    } else {
      map.flyTo([userLat, userLon], 7, { duration: 0.5 });
    }
  };

  const handleFocusUser = () => {
    mapRef.current?.flyTo([userLat, userLon], 8, { duration: 0.5 });
  };

  const pArrival = prediction?.siteImpact.pWaveSec ?? 0;
  const sArrival = prediction?.siteImpact.sWaveSec ?? 0;
  const pRem = Math.max(0, pArrival - simElapsedSec);
  const sRem = Math.max(0, sArrival - simElapsedSec);
  const sProgress = sArrival > 0 ? Math.min(100, (simElapsedSec / sArrival) * 100) : 100;
  const asMinS = prediction?.aftershockTiming?.conditionalWaveArrival.minSSec ?? sArrival;
  const asRem = Math.max(0, asMinS - asElapsedSec);

  return (
    <div className="bg-base-100 border border-base-300 rounded-box overflow-hidden flex flex-col">
      {/* Clear Map Mode & Action Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-base-300 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="join border border-base-300 rounded-box" role="group" aria-label="โหมดคลิกแผนที่">
            <button
              type="button"
              onClick={() => setClickMode('browse')}
              className={`btn btn-xs join-item min-h-[34px] ${
                clickMode === 'browse' ? 'btn-neutral' : 'btn-ghost'
              }`}
              title="เลื่อนดูแผนที่และคลิกดูเหตุแผ่นดินไหว โดยไม่เผลอย้ายหมุดของคุณ"
            >
              <Hand className="w-3.5 h-3.5" />
              ดูแผนที่
            </button>
            <button
              type="button"
              onClick={() => setClickMode((m) => (m === 'pick-user' ? 'browse' : 'pick-user'))}
              className={`btn btn-xs join-item min-h-[34px] ${
                clickMode === 'pick-user' ? 'btn-primary' : 'btn-ghost'
              }`}
              title="แตะบนแผนที่เพื่อเลือกจุดที่คุณอยู่"
            >
              <MapPin className="w-3.5 h-3.5" />
              ปักจุดของฉัน
            </button>
            {isSimMode && onPickSimEpicenter && (
              <button
                type="button"
                onClick={() => setClickMode((m) => (m === 'pick-epicenter' ? 'browse' : 'pick-epicenter'))}
                className={`btn btn-xs join-item min-h-[34px] ${
                  clickMode === 'pick-epicenter' ? 'btn-error' : 'btn-ghost'
                }`}
                title="แตะบนแผนที่เพื่อย้ายจุดเกิดแผ่นดินไหวจำลอง"
              >
                <Crosshair className="w-3.5 h-3.5" />
                ปักจุดแผ่นดินไหว
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleFitBoth}
            className="btn btn-xs btn-outline min-h-[34px]"
            title="ซูมให้เห็นทั้งศูนย์กลางแผ่นดินไหวและจุดของคุณ"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            เห็นทั้ง 2 จุด
          </button>

          <button
            type="button"
            onClick={handleFocusUser}
            className="btn btn-xs btn-ghost border border-base-300 min-h-[34px]"
            title="เลื่อนแผนที่ไปที่หมุดของคุณ"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            จุดของฉัน
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setShowFaults((v) => !v)}
            className={`btn btn-xs min-h-[34px] ${
              showFaults ? 'btn-primary btn-outline' : 'btn-ghost border border-base-300'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            แนวรอยเลื่อน {faultCount > 0 ? `(${faultCount})` : ''}
          </button>

          <select
            aria-label="เลือกรูปแบบแผนที่"
            className="select select-xs select-bordered w-auto min-h-[34px]"
            value={baseLayer}
            onChange={(e) => {
              setFallbackNotice(null);
              setBaseLayer(e.target.value as BaseLayerKey);
            }}
          >
            <option value="esri">แผนที่ภูมิประเทศ</option>
            <option value="esri-street">แผนที่ถนนและเมือง</option>
            <option value="osm">OpenStreetMap</option>
          </select>
        </div>
      </div>

      {/* Explicit Pin-Drop Guidance Banner with Live Hover Coordinates */}
      {clickMode !== 'browse' && (
        <div
          className={`px-4 py-2 text-xs font-medium flex flex-wrap items-center justify-between gap-2 border-b border-base-300 ${
            clickMode === 'pick-user'
              ? 'bg-primary/12 text-primary'
              : 'bg-error/12 text-error'
          }`}
        >
          <span>
            {clickMode === 'pick-user'
              ? 'เลื่อนเมาส์เพื่อดูวงเป้าหมายสีเขียว แล้วคลิกเพื่อย้ายหมุด “คุณอยู่ที่นี่” (หรือจะลากหมุดเดิมตรง ๆ ก็ได้)'
              : 'เลื่อนเมาส์เพื่อดูวงเป้าหมายสีแดง (เขตรัศมีอาฟเตอร์ช็อก) แล้วคลิกเพื่อวางศูนย์กลางแผ่นดินไหวจำลอง'}
          </span>
          <div className="flex items-center gap-2">
            {hoverCoords && (
              <span className="badge badge-sm bg-base-100 font-data text-base-content">
                เป้า: {hoverCoords[0].toFixed(2)}, {hoverCoords[1].toFixed(2)}
              </span>
            )}
            <button
              type="button"
              onClick={() => setClickMode('browse')}
              className="btn btn-xs btn-ghost"
            >
              ยกเลิก
            </button>
          </div>
        </div>
      )}

      {/* Wave Propagation Animation Bar (Simulation Mode) */}
      {isSimMode && prediction && (
        <div className="px-4 py-2.5 bg-base-200/75 border-b border-base-300 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (!wavePlaying && simElapsedSec >= sArrival * 1.1) setSimElapsedSec(0);
                  setWavePlaying((p) => !p);
                }}
                className="btn btn-xs btn-primary min-h-8"
              >
                {wavePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {wavePlaying ? 'หยุดคลื่น' : 'เล่นคลื่นเหตุหลัก'}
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
                  >
                    {spd}×
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setAsOriginOverride(null);
                  setAsElapsedSec(0);
                  setAsWaveActive(true);
                }}
                className="btn btn-xs btn-accent min-h-8"
              >
                <Waves className="w-3.5 h-3.5" />
                ปล่อยคลื่นอาฟเตอร์ช็อก
              </button>
            </div>

            <div className="font-data text-xs text-base-content/80">
              เวลาคลื่น t = <strong>{formatClockMMSS(simElapsedSec)}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="bg-base-100 border border-[#0284c7]/40 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0284c7] inline-block" />
                คลื่นนำหน้า (P)
              </span>
              <span className="font-data font-semibold text-[#0284c7]">
                {pRem > 0 ? `อีก ${formatThaiDuration(pRem)}` : 'ถึงจุดคุณแล้ว'}
              </span>
            </div>

            <div className="bg-base-100 border border-[#dc2626]/40 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626] inline-block" />
                แรงสั่นหลัก (คลื่น S)
              </span>
              <span className="font-data font-semibold text-error">
                {sRem > 0 ? `อีก ${formatThaiDuration(sRem)}` : 'ถึงจุดคุณแล้ว'}
              </span>
            </div>

            <div className="bg-base-100 border border-[#d97706]/40 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#d97706] inline-block" />
                คลื่นอาฟเตอร์ช็อกจำลอง
              </span>
              <span className="font-data font-semibold text-accent">
                {asWaveActive
                  ? asRem > 0
                    ? `อีก ${formatThaiDuration(asRem)}`
                    : 'ถึงจุดคุณแล้ว'
                  : formatThaiDuration(asMinS)}
              </span>
            </div>
          </div>

          <progress
            className="progress progress-error w-full h-1.5"
            value={sProgress}
            max={100}
            aria-label="ความคืบหน้าคลื่นแรงสั่นหลักถึงตำแหน่งคุณ"
          />
        </div>
      )}

      {fallbackNotice && (
        <div className="px-4 py-1.5 bg-warning/15 text-warning text-xs flex items-center gap-2 border-b border-base-300">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          <span>{fallbackNotice}</span>
        </div>
      )}

      {/* Outer wrapper owns dynamic cursor & clipping so React NEVER overwrites Leaflet's container classes */}
      <div
        className={`relative overflow-hidden isolate w-full h-[380px] sm:h-[460px] ${
          clickMode !== 'browse' ? 'map-picking-mode' : ''
        }`}
      >
        <div ref={containerRef} className="w-full h-full" />
      </div>

      {/* Plain-Thai Legend */}
      <div className="px-4 py-2.5 border-t border-base-300 bg-base-200/50 flex flex-wrap items-center justify-between gap-2 text-xs text-base-content/80">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-primary">
            <span className="w-3 h-3 rounded-full bg-[#0f5c63] border-2 border-white shadow-sm inline-block" />
            คุณอยู่ที่นี่ (วงสีเขียว · ลากหมุดได้)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#b91c1c] inline-block" />
            สั่นแรงมาก
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#c2410c] inline-block" />
            สั่นชัดเจน
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#ca8a04] inline-block" />
            สั่นเบา ๆ
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-dashed border-[#0f5c63] inline-block" />
            เขตอาฟเตอร์ช็อก
          </span>
          {isSimMode && simulatedAftershocks.length > 0 && (
            <span className="inline-flex items-center gap-1.5 font-medium text-accent">
              <span className="w-3 h-3 rounded-full bg-[#f59e0b] border border-white inline-block" />
              อาฟเตอร์ช็อกจำลอง ({simulatedAftershocks.length})
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-[#b91c1c] inline-block" />
            16 รอยเลื่อนไทย
          </span>
        </div>
      </div>
    </div>
  );
}
