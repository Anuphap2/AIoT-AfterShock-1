import L from 'leaflet';
import {
  Crosshair,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  Waves,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SimulatedAftershock } from '../lib/aftershockSim';
import { useI18n } from '../lib/i18n';
import { formatClockMMSS, formatThaiDuration } from '../lib/timeFormat';
import type { PredictionResult, StoredQuake } from '../types';
import { SafetyPictogram, type SafetyPose } from './SafetyPictogram';

type BaseLayerKey = 'esri' | 'esri-street' | 'osm';
export type MapClickMode = 'browse' | 'pick-user' | 'pick-epicenter';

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

function makeUserPinIcon(label: string, prefix = 'คุณอยู่ที่นี่') {
  return L.divIcon({
    className: 'custom-user-pin',
    iconSize: [180, 44],
    iconAnchor: [90, 36],
    html: `
      <div style="width:180px;display:flex;flex-direction:column;align-items:center;pointer-events:auto;cursor:grab;">
        <div style="background:#0f5c63;color:#ffffff;font-family:'IBM Plex Sans Thai',sans-serif;font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.28);white-space:nowrap;">
          ${prefix} (${label})
        </div>
        <div style="width:14px;height:14px;border-radius:999px;background:#0f5c63;border:3px solid #ffffff;box-shadow:0 0 0 3px rgba(15,92,99,0.32),0 2px 6px rgba(0,0,0,0.35);margin-top:2px;"></div>
      </div>
    `,
  });
}

function makeEpicenterPinIcon(magText: string, prefix = 'จุดเกิดเหตุ') {
  return L.divIcon({
    className: 'custom-epicenter-pin',
    iconSize: [140, 46],
    iconAnchor: [70, 12],
    html: `
      <div style="width:140px;display:flex;flex-direction:column;align-items:center;pointer-events:none;">
        <div style="width:18px;height:18px;border-radius:999px;background:#b91c1c;border:3px solid #ffffff;box-shadow:0 0 0 4px rgba(185,28,28,0.3);"></div>
        <div style="margin-top:3px;background:#991b1b;color:#ffffff;font-family:'IBM Plex Sans Thai',sans-serif;font-size:10px;font-weight:700;padding:2px 7px;border-radius:4px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.28);">
          ${prefix} ${magText}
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
  clickMode: MapClickMode;
  onChangeClickMode: (mode: MapClickMode) => void;
  simulatedAftershocks?: SimulatedAftershock[];
  activeSimAftershockId?: string | null;
  onSelectQuake: (quake: StoredQuake) => void;
  onChangeUserLocation: (lat: number, lon: number, label?: string) => void;
  onPickSimEpicenter?: (lat: number, lon: number, placeLabel?: string) => void;
  onUseGps?: () => void;
  onOpenLocationPicker?: () => void;
  toolbarExtra?: React.ReactNode;
}

export function SeismicMap({
  quakes,
  selectedQuakeId,
  prediction,
  userLat,
  userLon,
  locationLabel,
  clickMode,
  onChangeClickMode,
  simulatedAftershocks = [],
  activeSimAftershockId = null,
  onSelectQuake,
  onChangeUserLocation,
  onPickSimEpicenter,
  onUseGps,
  onOpenLocationPicker,
  toolbarExtra,
}: SeismicMapProps) {
  const { lang, pick } = useI18n();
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
  const [tilesLoading, setTilesLoading] = useState(true);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  // Default OFF so everyday users see clean cities/borders instead of 1,060 fault lines
  const [showFaults, setShowFaults] = useState(false);
  const [faultCount, setFaultCount] = useState<number>(0);
  const [showLayersMenu, setShowLayersMenu] = useState(false);
  const [showEpicenterSearch, setShowEpicenterSearch] = useState(false);
  const [epiQuery, setEpiQuery] = useState('');
  const [epiResults, setEpiResults] = useState<
    Array<{ place_id: number; display_name: string; lat: string; lon: string }>
  >([]);
  const [epiSearching, setEpiSearching] = useState(false);
  const [epiError, setEpiError] = useState<string | null>(null);
  const [showRingGuide, setShowRingGuide] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 640
  );
  const [hoverCoords, setHoverCoords] = useState<[number, number] | null>(null);

  const clickModeRef = useRef<MapClickMode>(clickMode);
  clickModeRef.current = clickMode;
  const onChangeClickModeRef = useRef(onChangeClickMode);
  onChangeClickModeRef.current = onChangeClickMode;
  const onChangeUserRef = useRef(onChangeUserLocation);
  onChangeUserRef.current = onChangeUserLocation;
  const onPickSimRef = useRef(onPickSimEpicenter);
  onPickSimRef.current = onPickSimEpicenter;
  const aftershockZoneKmRef = useRef(prediction?.radii.aftershockZoneKm ?? 35);
  aftershockZoneKmRef.current = prediction?.radii.aftershockZoneKm ?? 35;

  const [wavePlaying, setWavePlaying] = useState(false);
  const [waveSpeed, setWaveSpeed] = useState<1 | 5 | 15>(1);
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
      onChangeClickMode('browse');
    }
  }, [isSimMode, clickMode, onChangeClickMode]);

  useEffect(() => {
    if (clickMode === 'browse') {
      hoverLayerRef.current?.clearLayers();
      hoverRingRef.current = null;
      hoverDotRef.current = null;
      setHoverCoords(null);
    }
    window.setTimeout(() => mapRef.current?.invalidateSize(), 50);
  }, [clickMode, isSimMode, fallbackNotice]);

  // Allow pressing Escape to cancel pin-drop mode immediately (P1·08)
  useEffect(() => {
    if (clickMode === 'browse') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onChangeClickMode('browse');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clickMode, onChangeClickMode]);

  // Worldwide Nominatim search for moving simulated epicenter
  useEffect(() => {
    if (!showEpicenterSearch) return;
    const trimmed = epiQuery.trim();
    if (trimmed.length < 2) {
      setEpiResults([]);
      setEpiError(null);
      setEpiSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setEpiSearching(true);
      setEpiError(null);
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&accept-language=th,en&q=${encodeURIComponent(trimmed)}`;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Array<{
          place_id: number;
          display_name: string;
          lat: string;
          lon: string;
        }>;
        setEpiResults(data);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setEpiError('ค้นหาไม่สำเร็จ ลองพิมพ์ใหม่หรือแตะเลือกบนแผนที่');
        }
      } finally {
        setEpiSearching(false);
      }
    }, 380);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [epiQuery, showEpicenterSearch]);

  const handleSelectEpicenterPlace = (lat: number, lon: number, label: string) => {
    if (!onPickSimEpicenter) return;
    onPickSimEpicenter(lat, lon, label);
    onChangeClickMode('browse');
    setShowEpicenterSearch(false);
    setEpiQuery('');
    setEpiResults([]);
    mapRef.current?.flyTo([lat, lon], Math.max(mapRef.current.getZoom(), 6), { duration: 0.7 });
  };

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
        onChangeClickModeRef.current('browse');
      } else if (clickModeRef.current === 'pick-epicenter' && onPickSimRef.current) {
        onPickSimRef.current(lat, lon);
        onChangeClickModeRef.current('browse');
      }
    });

    const resizeObs = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObs.observe(el);

    mapRef.current = map;

    // Preload fault layer lazily (not added to map until user toggles showFaults ON)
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
        });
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
    setTilesLoading(true);
    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
      crossOrigin: true,
    });

    const clearLoading = () => setTilesLoading(false);
    layer.on('load', clearLoading);
    layer.on('tileload', clearLoading);

    layer.on('tileerror', () => {
      tileErrorCountRef.current += 1;
      if (tileErrorCountRef.current >= 3) {
        if (baseLayer === 'osm') {
          setFallbackNotice('OpenStreetMap ตอบกลับช้า ระบบสลับเป็นแผนที่ภูมิประเทศให้แล้ว');
          setBaseLayer('esri');
        } else if (baseLayer === 'esri') {
          setFallbackNotice('สลับเป็นแผนที่ถนนสำรองให้แล้ว');
          setBaseLayer('esri-street');
        } else {
          setTilesLoading(false);
        }
      }
    });

    const fallbackTimer = window.setTimeout(clearLoading, 5000);
    layer.addTo(map);
    tileRef.current = layer;
    map.invalidateSize();
    return () => {
      window.clearTimeout(fallbackTimer);
    };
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
  }, [showFaults, faultCount]);

  // Render live earthquake markers
  useEffect(() => {
    const group = quakesLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (isSimMode) return;

    for (const q of quakes) {
      const isSelected = q.id === selectedQuakeId;
      const radius = Math.max(4.5, Math.min(15, (q.mag - 1.5) * 2.8));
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
        `<strong>ขนาด ${q.mag.toFixed(1)}</strong> — ${q.place}<br/>ลึก ${q.depth.toFixed(0)} กม. (คลิกเพื่อดู)`,
        { direction: 'top' }
      );
      marker.on('click', () => {
        if (clickModeRef.current === 'browse') onSelectQuake(q);
      });
      marker.addTo(group);
    }
  }, [quakes, selectedQuakeId, isSimMode, onSelectQuake]);

  // Render simulated aftershock markers on map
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
        `<strong>อาฟเตอร์ช็อกจำลอง #${item.index} (M${item.mag.toFixed(1)})</strong><br/>หลังเหตุหลัก +${item.hoursAfterMainshock.toFixed(1)} ชม. · ห่างคุณ ${item.distToUserKm} กม.<br/><span style="font-size:10px">คลิกเพื่อปล่อยคลื่นจากจุดนี้</span>`,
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

    const { lat, lon, mag } = prediction.event;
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
        opacity: 0.72,
        interactive: false,
      }
    ).addTo(group);

    L.marker([lat, lon], {
      icon: makeEpicenterPinIcon(`M ${mag.toFixed(1)}`, pick('จุดเกิดเหตุ', 'Epicenter', '震中')),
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
      map.fitBounds(bounds.pad(0.28), {
        maxZoom: 8,
        paddingTopLeft: [48, 48],
        paddingBottomRight: [28, 32],
        animate: true,
      });
      setSimElapsedSec(0);
      setAsWaveActive(false);
      setAsElapsedSec(0);
      setAsOriginOverride(null);
      setWavePlaying(false);
    } else {
      setWavePlaying(false);
      setSimElapsedSec(0);
      setAsWaveActive(false);
      const bounds = L.latLngBounds([
        [lat, lon],
        [userLat, userLon],
      ]);
      map.fitBounds(bounds.pad(0.25), {
        maxZoom: 7,
        paddingTopLeft: [48, 48],
        paddingBottomRight: [28, 32],
        animate: true,
      });
    }
  }, [simKey, lang]);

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
    const pRadiusM =
      simElapsedSec > 0
        ? Math.max(2500, pDistHyp > depth ? Math.sqrt(pDistHyp * pDistHyp - depth * depth) * 1000 : pDistHyp * 400)
        : 0;
    const sRadiusM =
      simElapsedSec > 0
        ? Math.max(1500, sDistHyp > depth ? Math.sqrt(sDistHyp * sDistHyp - depth * depth) * 1000 : sDistHyp * 300)
        : 0;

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

  // Render draggable "คุณอยู่ที่นี่" pin + visible teal halo ring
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

    const icon = makeUserPinIcon(locationLabel, pick('คุณอยู่ที่นี่', 'You are here', '您的位置'));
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
          'จุดที่ปักบนแผนที่'
        );
      });
      userMarkerRef.current = marker;
    }
  }, [userLat, userLon, locationLabel, lang]);

  const handleFitBoth = () => {
    const map = mapRef.current;
    if (!map) return;
    if (prediction) {
      const bounds = L.latLngBounds([
        [prediction.event.lat, prediction.event.lon],
        [userLat, userLon],
      ]);
      map.fitBounds(bounds.pad(0.28), {
        maxZoom: 8,
        paddingTopLeft: [48, 48],
        paddingBottomRight: [28, 32],
        animate: true,
      });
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
    <div className="obs-panel overflow-hidden flex flex-col h-full">
      {/* Compact iOS-style Map Header Bar — single non-wrapping row on mobile */}
      <div className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 border-b border-base-300/70 flex items-center justify-between gap-1.5 relative bg-base-100/80 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowLayersMenu((v) => !v)}
            aria-expanded={showLayersMenu}
            aria-label={pick('ชั้นข้อมูลแผนที่', 'Map Layers', '地图图层')}
            title={pick('ชั้นข้อมูลแผนที่', 'Map Layers', '地图图层')}
            className={`btn btn-xs sm:btn-sm min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 shrink-0 whitespace-nowrap ${
              showLayersMenu || showFaults ? 'btn-primary btn-outline' : 'btn-outline border-base-300'
            }`}
          >
            <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="sm:hidden">{pick('ชั้น', 'Layers', '图层')}</span>
            <span className="hidden sm:inline">{pick('ชั้นข้อมูล', 'Layers', '图层')}</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeClickMode(clickMode === 'pick-user' ? 'browse' : 'pick-user')}
            aria-label={pick('ปักตำแหน่งฉัน', 'My Location', '我的位置')}
            title={pick('ปักตำแหน่งฉัน', 'My Location', '我的位置')}
            className={`btn btn-xs sm:btn-sm min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 shrink-0 whitespace-nowrap ${
              clickMode === 'pick-user' ? 'btn-primary' : 'btn-ghost border border-base-300'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="sm:hidden">
              {clickMode === 'pick-user' ? pick('แตะแผนที่...', 'Tap...', '点选') : pick('หมุดฉัน', 'Me', '我')}
            </span>
            <span className="hidden sm:inline">
              {clickMode === 'pick-user'
                ? pick('แตะแผนที่...', 'Tap map...', '点选地图...')
                : pick('ปักตำแหน่งฉัน', 'My Location', '我的位置')}
            </span>
          </button>

          {isSimMode && onPickSimEpicenter && (
            <button
              type="button"
              onClick={() => {
                setShowLayersMenu(false);
                setShowEpicenterSearch((v) => !v);
              }}
              aria-expanded={showEpicenterSearch}
              aria-label={pick('ย้ายจุดเกิดเหตุ', 'Move Epicenter', '移动震中')}
              title={pick('ย้ายจุดเกิดเหตุ', 'Move Epicenter', '移动震中')}
              className={`btn btn-xs sm:btn-sm min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 shrink-0 whitespace-nowrap ${
                showEpicenterSearch || clickMode === 'pick-epicenter'
                  ? 'btn-error text-white'
                  : 'btn-ghost border border-base-300'
              }`}
            >
              <Crosshair className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${showEpicenterSearch || clickMode === 'pick-epicenter' ? 'text-white' : 'text-error'}`} />
              <span className="sm:hidden">
                {clickMode === 'pick-epicenter' ? pick('ย้าย...', 'Move...', '移动') : pick('ย้ายจุด', 'Move', '震中')}
              </span>
              <span className="hidden sm:inline">
                {clickMode === 'pick-epicenter'
                  ? pick('กำลังย้าย...', 'Moving...', '移动中...')
                  : pick('ย้ายจุดเกิดเหตุ', 'Epicenter', '移动震中')}
              </span>
            </button>
          )}
        </div>

        {toolbarExtra}

        <button
          type="button"
          onClick={handleFitBoth}
          aria-label={pick('จัดมุมมอง', 'Fit View', '重置视角')}
          className="btn btn-xs sm:btn-sm btn-ghost border border-base-300 min-h-[34px] sm:min-h-[38px] px-2 sm:px-3 shrink-0 whitespace-nowrap"
          title={pick('จัดมุมมองให้เห็นทั้งจุดเกิดเหตุและตำแหน่งของคุณ', 'Fit epicenter and your location', '自适应视角')}
        >
          <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          <span className="sm:hidden">{pick('พอดีจอ', 'Fit', '视角')}</span>
          <span className="hidden sm:inline">{pick('จัดมุมมอง', 'Fit View', '重置视角')}</span>
        </button>

        {/* Searchable Epicenter Picker Popover (Nominatim Worldwide + Tap-on-Map) */}
        {isSimMode && onPickSimEpicenter && showEpicenterSearch && (
          <>
            <div
              aria-hidden="true"
              className="fixed inset-0 z-20"
              onMouseDown={() => setShowEpicenterSearch(false)}
            />
            <div className="absolute left-3 right-3 sm:right-auto sm:left-36 top-14 z-30 sm:w-80 obs-float ios-sheet-enter p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-base-content flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5 text-error" />
                  ค้นหาหรือย้ายจุดเกิดเหตุจำลอง
                </span>
                <button
                  type="button"
                  aria-label="ปิดหน้าต่างค้นหาจุดเกิดเหตุ"
                  onClick={() => setShowEpicenterSearch(false)}
                  className="btn btn-xs btn-ghost btn-circle"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Spotlight Search Input */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-secondary-ink absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={epiQuery}
                  onChange={(e) => setEpiQuery(e.target.value)}
                  placeholder="พิมพ์ชื่อเมือง รอยเลื่อน หรือประเทศ..."
                  className="input input-sm input-bordered w-full pl-8 pr-8 rounded-full bg-base-200/70 focus:bg-base-100 text-xs"
                />
                {epiSearching ? (
                  <Loader2 className="w-3.5 h-3.5 text-primary animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                ) : epiQuery ? (
                  <button
                    type="button"
                    aria-label="ล้างคำค้นหา"
                    onClick={() => {
                      setEpiQuery('');
                      setEpiResults([]);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-secondary-ink hover:text-base-content cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : null}
              </div>

              {/* Search Results */}
              {epiError && <p className="text-[11px] text-error px-1">{epiError}</p>}

              {epiResults.length > 0 && (
                <ul className="max-h-48 overflow-y-auto divide-y divide-base-300/60 border-t border-base-300/60 pt-1">
                  {epiResults.map((r) => {
                    const shortName = r.display_name.split(',').slice(0, 2).join(', ');
                    return (
                      <li key={r.place_id}>
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectEpicenterPlace(Number(r.lat), Number(r.lon), shortName)
                          }
                          className="w-full text-left py-2 px-1.5 hover:bg-base-200/80 rounded-lg transition-colors flex items-start gap-2 cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5 text-error shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-base-content truncate">{shortName}</div>
                            <div className="text-[10.5px] text-secondary-ink truncate">
                              {r.display_name}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {epiQuery.trim().length >= 2 && !epiSearching && epiResults.length === 0 && !epiError && (
                <p className="text-[11px] text-secondary-ink text-center py-2">
                  ไม่พบสถานที่ "{epiQuery}" ลองพิมพ์ชื่อภาษาอังกฤษหรือชื่อเมืองใกล้เคียง
                </p>
              )}

              {/* Quick Hotspots */}
              {epiQuery.trim().length < 2 && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="text-[10.5px] font-semibold text-secondary-ink">
                    จุดรอยเลื่อนยอดนิยม (แตะเพื่อย้ายทันที)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'แม่ลาว เชียงราย', lat: 19.68, lon: 99.69 },
                      { label: 'กาญจนบุรี', lat: 14.85, lon: 98.95 },
                      { label: 'มัณฑะเลย์ เมียนมา', lat: 21.97, lon: 96.08 },
                      { label: 'สุมาตรา อินโดฯ', lat: 1.5, lon: 97.5 },
                      { label: 'โตเกียว ญี่ปุ่น', lat: 35.68, lon: 139.77 },
                    ].map((spot) => (
                      <button
                        key={spot.label}
                        type="button"
                        onClick={() => handleSelectEpicenterPlace(spot.lat, spot.lon, spot.label)}
                        className="px-2.5 py-1 rounded-full bg-base-200/80 hover:bg-error/15 hover:text-error text-[11px] font-medium transition-colors cursor-pointer"
                      >
                        {spot.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Fallback: Tap directly on map */}
              <div className="pt-2 border-t border-base-300/60">
                <button
                  type="button"
                  onClick={() => {
                    setShowEpicenterSearch(false);
                    onChangeClickMode(clickMode === 'pick-epicenter' ? 'browse' : 'pick-epicenter');
                  }}
                  className="ios-press w-full py-2 px-3 rounded-xl bg-error/10 hover:bg-error/20 text-error font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {clickMode === 'pick-epicenter' ? 'ยกเลิกการแตะบนแผนที่' : 'หรือแตะปักจุดเองบนแผนที่'}
                </button>
              </div>
            </div>
          </>
        )}

        {/* Clean Layer Settings Popover with click-outside backdrop */}
        {showLayersMenu && (
          <>
            <div
              aria-hidden="true"
              className="fixed inset-0 z-20"
              onMouseDown={() => setShowLayersMenu(false)}
            />
            <div className="absolute left-3 top-14 z-30 w-64 obs-float ios-sheet-enter p-3.5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-base-content">ตั้งค่าแผนที่</span>
              <button
                type="button"
                aria-label="ปิดตั้งค่าแผนที่"
                onClick={() => setShowLayersMenu(false)}
                className="btn btn-xs btn-ghost btn-circle"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <label className="flex items-center justify-between gap-2 cursor-pointer py-1">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-primary" />
                แสดงแนวรอยเลื่อน {faultCount > 0 ? `(${faultCount})` : ''}
              </span>
              <input
                type="checkbox"
                className="toggle toggle-sm toggle-primary"
                checked={showFaults}
                onChange={(e) => setShowFaults(e.target.checked)}
              />
            </label>

            <div className="space-y-1.5">
              <div className="text-base-content/70">รูปแบบแผนที่</div>
              <div className="grid grid-cols-1 gap-1">
                {(Object.keys(TILE_LAYERS) as BaseLayerKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setFallbackNotice(null);
                      setBaseLayer(key);
                    }}
                    className={`btn btn-xs justify-start min-h-[32px] ${
                      baseLayer === key ? 'btn-primary' : 'btn-ghost border border-base-300'
                    }`}
                  >
                    {TILE_LAYERS[key].label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                handleFocusUser();
                setShowLayersMenu(false);
              }}
              className="btn btn-xs btn-outline w-full min-h-[32px]"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              ซูมไปที่ตำแหน่งของฉัน
            </button>
            </div>
          </>
        )}
      </div>

      {/* Clear Pin-Drop Guidance Bar with Live Hover Coordinates */}
      {clickMode !== 'browse' && (
        <div
          className={`px-4 py-2.5 text-xs font-medium flex flex-wrap items-center justify-between gap-2 border-b border-base-300 ${
            clickMode === 'pick-user' ? 'bg-primary/12 text-primary' : 'bg-error/12 text-error'
          }`}
        >
          <span>
            {clickMode === 'pick-user'
              ? 'คลิกจุดที่อยู่บนแผนที่ หรือกดใช้ตำแหน่งจริง (GPS) ด้านขวาได้เลย'
              : 'เลื่อนเมาส์เพื่อดูวงสีแดง แล้วคลิกวางจุดเกิดแผ่นดินไหวจำลอง'}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {clickMode === 'pick-user' && onUseGps && (
              <button
                type="button"
                onClick={() => {
                  onUseGps();
                  onChangeClickMode('browse');
                }}
                className="ios-press btn btn-xs rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white border-0 gap-1"
              >
                <LocateFixed className="w-3 h-3" />
                ใช้ตำแหน่งจริง (GPS)
              </button>
            )}
            {clickMode === 'pick-user' && onOpenLocationPicker && (
              <button
                type="button"
                onClick={() => {
                  onChangeClickMode('browse');
                  onOpenLocationPicker();
                }}
                className="ios-press btn btn-xs rounded-full bg-base-100 border border-base-300 text-base-content"
              >
                ค้นหาสถานที่ / หมุดที่บันทึก
              </button>
            )}
            {hoverCoords && (
              <span className="badge badge-sm bg-base-100 font-data text-base-content">
                {hoverCoords[0].toFixed(2)}, {hoverCoords[1].toFixed(2)}
              </span>
            )}
            <button
              type="button"
              onClick={() => onChangeClickMode('browse')}
              className="btn btn-xs btn-ghost"
            >
              ยกเลิก
            </button>
          </div>
        </div>
      )}

      {fallbackNotice && (
        <div className="px-4 py-1.5 bg-warning/15 text-warning text-xs flex items-center justify-between gap-2 border-b border-base-300">
          <span className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{fallbackNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setFallbackNotice(null);
              tileErrorCountRef.current = 0;
              setBaseLayer((prev) => (prev === 'esri' ? 'osm' : 'esri'));
            }}
            className="btn btn-xs btn-ghost text-warning font-bold shrink-0"
          >
            {pick('ลองโหลดแผนที่', 'Retry Map', '重试地图')}
          </button>
        </div>
      )}

      {/* Map Canvas — fills remaining viewport height cleanly in both Live and Sim modes */}
      <div
        className={`relative overflow-hidden isolate w-full flex-1 min-h-[260px] ${
          clickMode !== 'browse' ? 'map-picking-mode' : ''
        }`}
      >
        <div ref={containerRef} className="w-full h-full" />

        {/* Actionable "Where Are You & What To Do" Zone Status Card (hidden while epicenter search popover is open) */}
        {prediction && !showEpicenterSearch && (() => {
          const distKm = Math.round(prediction.siteImpact.epicentralDistKm);
          const estMmi = prediction.siteImpact.estimatedMmi;
          const { highRiskMmi6Km, moderateRiskMmi45Km, feltMmi3Km, aftershockZoneKm } = prediction.radii;
          const userZone: { key: string; pose: SafetyPose; badge: string; badgeCls: string; action: string } =
            estMmi >= 5.0 || (highRiskMmi6Km > 0 && distKm <= highRiskMmi6Km)
              ? {
                  key: 'high',
                  pose: 'drop',
                  badge: pick('คุณอยู่ในโซนสั่นแรงมาก!', 'Severe Shaking Zone!', '处于强震区!'),
                  badgeCls: 'bg-[#FF3B30] text-white',
                  action: pick('หมอบใต้โต๊ะ บังศีรษะทันที และห้ามใช้ลิฟต์', 'Drop under table, cover head, no lifts.', '立即趴下护头，禁止乘电梯。'),
                }
              : estMmi >= 4.0 || (moderateRiskMmi45Km > 0 && distKm <= moderateRiskMmi45Km)
                ? {
                    key: 'mod',
                    pose: 'stay-away',
                    badge: pick('คุณอยู่ในโซนสั่นชัด', 'Noticeable Shaking Zone', '处于明显震感区'),
                    badgeCls: 'bg-[#FF9500] text-white',
                    action: pick('ออกห่างกระจก/ตู้สูง พักการใช้ลิฟต์ชั่วคราว', 'Stay away from glass & tall shelves.', '远离玻璃与高柜，暂停使用电梯。'),
                  }
                : estMmi >= 2.5 || (feltMmi3Km > 0 && distKm <= feltMmi3Km)
                  ? {
                      key: 'felt',
                      pose: 'stay-away',
                      badge: pick('คุณอยู่ในโซนสั่นเบา ๆ', 'Light Shaking Zone', '处于轻微震感区'),
                      badgeCls: 'bg-[#EAB308] text-black',
                      action: pick('ตั้งสติ ตึกสูงอาจรู้สึกโยกเบา ๆ ไม่ต้องตกใจ', 'Stay calm; high-rises may sway lightly.', '保持冷静，高层可能轻微晃动。'),
                    }
                  : {
                      key: 'outside',
                      pose: 'calm',
                      badge: pick('คุณอยู่นอกวงสั่น (ปลอดภัย)', 'Outside Shaking Zone (Safe)', '位于震感圈外 (安全)'),
                      badgeCls: 'bg-[#34C759] text-white',
                      action: pick('ห่างจุดเกิดเหตุมาก ใช้ชีวิตได้ตามปกติ', 'Far from epicenter. Normal activities safe.', '距震中较远，可正常活动。'),
                    };

          return (
            <div className="pointer-events-none absolute top-3 right-3 z-20 flex flex-col items-end gap-1.5 max-w-[250px]">
              {showRingGuide ? (
                <div className="pointer-events-auto liquid-glass ios-hud-pop p-3 w-full space-y-2 text-[11px]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${userZone.badgeCls}`}>
                        {userZone.badge}
                      </span>
                      <div className="text-[11px] font-bold text-base-content leading-snug">
                        {locationLabel} · {pick(`ห่าง ${distKm.toLocaleString()} กม.`, `${distKm.toLocaleString()} km away`, `距 ${distKm.toLocaleString()} 公里`)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRingGuide(false)}
                      aria-label="ซ่อนการ์ดสถานะโซน"
                      className="w-5 h-5 rounded-full hover:bg-base-content/10 flex items-center justify-center text-secondary-ink cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Immediate 1-line Action + Animated Universal Safety Pictogram */}
                  <div className="rounded-xl bg-base-100/80 p-2 flex items-center gap-2.5">
                    <SafetyPictogram pose={userZone.pose} className="w-11 h-11" />
                    <div className="text-[11px] font-semibold text-base-content leading-snug">
                      {userZone.action}
                    </div>
                  </div>

                  {/* Distance Comparison per Ring (highlights user's ring) */}
                  <div className="space-y-1 text-[10.5px] text-secondary-ink">
                    {highRiskMmi6Km > 0 && (
                      <div
                        className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded-lg ${
                          userZone.key === 'high' ? 'bg-[#dc2626]/18 text-base-content font-bold' : ''
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626]/45 border border-[#b91c1c] shrink-0" />
                          {pick('สั่นแรงมาก', 'Severe', '强震区')} {userZone.key === 'high' ? pick('← คุณ', '← You', '← 您') : ''}
                        </span>
                        <span className="font-data tabular-nums">≤ {Math.round(highRiskMmi6Km)} {pick('กม.', 'km', 'km')}</span>
                      </div>
                    )}
                    {moderateRiskMmi45Km > 0 && (
                      <div
                        className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded-lg ${
                          userZone.key === 'mod' ? 'bg-[#f97316]/18 text-base-content font-bold' : ''
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#f97316]/40 border border-[#c2410c] shrink-0" />
                          {pick('สั่นชัด', 'Noticeable', '明显震感')} {userZone.key === 'mod' ? pick('← คุณ', '← You', '← 您') : ''}
                        </span>
                        <span className="font-data tabular-nums">≤ {Math.round(moderateRiskMmi45Km)} {pick('กม.', 'km', 'km')}</span>
                      </div>
                    )}
                    {feltMmi3Km > 0 && (
                      <div
                        className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded-lg ${
                          userZone.key === 'felt' ? 'bg-[#eab308]/20 text-base-content font-bold' : ''
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#eab308]/35 border border-[#ca8a04] shrink-0" />
                          {pick('สั่นเบา ๆ', 'Light', '轻微震感')} {userZone.key === 'felt' ? pick('← คุณ', '← You', '← 您') : ''}
                        </span>
                        <span className="font-data tabular-nums">≤ {Math.round(feltMmi3Km)} {pick('กม.', 'km', 'km')}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 px-1.5 py-0.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 border-t-2 border-dashed border-[#0f5c63] shrink-0" />
                        {pick('พื้นที่อาจสั่นซ้ำ', 'Aftershock zone', '可能余震区')}
                      </span>
                      <span className="font-data tabular-nums">≤ {Math.round(aftershockZoneKm)} {pick('กม.', 'km', 'km')}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowRingGuide(true)}
                  className={`pointer-events-auto ios-press rounded-full px-3 py-1 text-[11px] font-bold shadow-md cursor-pointer ${userZone.badgeCls}`}
                >
                  {userZone.badge}
                </button>
              )}
            </div>
          );
        })()}

        {tilesLoading && (
          <div
            className="absolute inset-0 z-20 pointer-events-none flex flex-col items-center justify-center gap-2 bg-base-200/75 transition-opacity duration-300"
            aria-label="กำลังโหลดแผนที่"
          >
            <div className="w-9 h-9 rounded-full border-2 border-primary/25 border-t-primary animate-spin" />
            <span className="text-xs font-medium text-secondary-ink bg-base-100 px-3 py-1 rounded-full border border-base-300">
              กำลังโหลดแผนที่...
            </span>
          </div>
        )}
      </div>

      {/* Integrated Clean Single-Line Legend (No 2-line wrap on mobile) */}
      <div className="px-2.5 sm:px-3 py-1 sm:py-1.5 border-t border-base-300 bg-base-200/35 flex items-center gap-x-2.5 sm:gap-x-3 text-[10.5px] sm:text-[11px] text-secondary-ink overflow-x-auto no-scrollbar shrink-0">
        {isSimMode ? (
          <>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626] ring-2 ring-[#dc2626]/30 inline-block shrink-0" />
              {pick('จุดเกิดเหตุ', 'Epicenter', '震中')}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b] inline-block shrink-0" />
              {pick('สั่นซ้ำ', 'Aftershock', '余震')} ({simulatedAftershocks.length})
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-3.5 border-t-2 border-dashed border-[#0284c7] inline-block shrink-0" />
              {pick('คลื่น P (มาก่อน)', 'P-Wave (faster)', 'P波 (较快)')}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-3.5 border-t-2 border-dashed border-[#dc2626] inline-block shrink-0" />
              {pick('คลื่น S (สั่นแรง)', 'S-Wave (stronger)', 'S波 (较强)')}
            </span>
          </>
        ) : (
          <>
            <span className="font-bold text-base-content whitespace-nowrap">
              {pick(`${quakes.length} เหตุ:`, `${quakes.length} quakes:`, `${quakes.length} 次:`)}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#b91c1c] inline-block shrink-0" />
              {pick('แรงมาก 6+', 'M6+', '6级+')}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#c2410c] inline-block shrink-0" />
              {pick('แรง 5+', 'M5+', '5级+')}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#ca8a04] inline-block shrink-0" />
              {pick('กลาง 4+', 'M4+', '4级+')}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#64748b] inline-block shrink-0" />
              {pick('เบา <4', '<M4', '<4级')}
            </span>
            <span className="inline-flex items-center gap-1.5 ml-auto text-[#0f5c63] dark:text-[#29bfc7] font-bold whitespace-nowrap shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0f5c63] dark:bg-[#29bfc7] ring-2 ring-[#0f5c63]/30 dark:ring-[#29bfc7]/30 inline-block shrink-0" />
              <span className="sm:hidden">{pick('คุณ', 'You', '您')}</span>
              <span className="hidden sm:inline">{pick('ตำแหน่งคุณ', 'You', '您的位置')}</span>
            </span>
          </>
        )}
        {showFaults && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="w-3 border-t-2 border-[#b91c1c] inline-block shrink-0" />
            {pick('รอยเลื่อน', 'Faults', '断层')}
          </span>
        )}
      </div>

      {/* Wave Playback Bar cleanly docked at bottom in Simulation Mode */}
      {isSimMode && prediction && (
        <div className="px-2.5 sm:px-3 py-1.5 sm:py-2 border-t border-base-300 bg-base-100 space-y-1.5 sm:space-y-2 shrink-0">
          {/* Row 1: Play / Reset / Speed + Aftershock Wave */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const maxMain = Math.max(sArrival * 1.15, 25);
                  if (!wavePlaying && simElapsedSec >= maxMain - 0.5) {
                    setSimElapsedSec(0);
                  }
                  setWavePlaying((p) => !p);
                }}
                aria-label={wavePlaying ? 'หยุดคลื่น' : 'เล่นคลื่น'}
                title={wavePlaying ? 'หยุดคลื่นชั่วคราว' : 'เริ่มเล่นคลื่น'}
                className="ios-press btn btn-xs sm:btn-sm btn-circle btn-primary min-h-[30px] sm:min-h-[34px] w-7.5 h-7.5 sm:w-8.5 sm:h-8.5"
              >
                {wavePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSimElapsedSec(0);
                  setAsElapsedSec(0);
                  setAsWaveActive(false);
                  setWavePlaying(true);
                }}
                aria-label="เริ่มคลื่นใหม่"
                title="เริ่มปล่อยคลื่นใหม่ตั้งแต่ 00:00"
                className="ios-press btn btn-xs sm:btn-sm btn-ghost border border-base-300 min-h-[30px] sm:min-h-[34px] h-7.5 sm:h-8.5 px-2"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <div className="ios-segmented" role="group" aria-label="ความเร็วการเล่นคลื่น">
                {([1, 5, 15] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    data-active={waveSpeed === spd}
                    onClick={() => setWaveSpeed(spd)}
                    className="ios-segmented-item font-data px-1.5 sm:px-2 py-0.5 text-[10.5px] sm:text-[11px]"
                  >
                    {spd}×
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setAsOriginOverride(null);
                setAsElapsedSec(0);
                setAsWaveActive(true);
                setWavePlaying(true);
              }}
              className="ios-press btn btn-xs btn-outline border-accent/50 text-base-content min-h-[28px] sm:min-h-[32px] px-2 sm:px-2.5 rounded-full shrink-0"
            >
              <Waves className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent" />
              <span>{pick('อาฟเตอร์ช็อก', 'Aftershock', '余震波')}</span>
            </button>
          </div>

          {/* Row 2: Full-width Time Scrubber */}
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] font-semibold text-secondary-ink hidden md:inline shrink-0">
              {pick('เล่นคลื่น · นาที/วินาที', 'Wave · mm:ss', '波速 · 分:秒')}
            </span>
            <span className="font-data text-[11px] sm:text-[11.5px] font-bold text-base-content shrink-0 tabular-nums">
              t = {formatClockMMSS(simElapsedSec)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(sArrival * 1.15, 25)}
              step={0.5}
              value={simElapsedSec}
              onChange={(e) => {
                setWavePlaying(false);
                setSimElapsedSec(Number(e.target.value));
              }}
              aria-label="เลื่อนเวลาคลื่นแรงสั่นหลัก"
              className="range range-xs range-primary flex-1 cursor-pointer"
            />
          </div>

          {/* Row 3: Crisp 3-Column Countdown */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            <div className="rounded-lg sm:rounded-xl bg-[#0284c7]/10 px-1.5 sm:px-2 py-1 sm:py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-[11px] font-semibold text-[#0284c7] leading-tight whitespace-nowrap">
                <span className="sm:hidden">P</span>
                <span className="hidden sm:inline">{pick('คลื่น P', 'P-Wave', 'P波')}</span>
              </span>
              <strong className="font-data text-[11.5px] sm:text-base font-extrabold text-[#0284c7] tabular-nums leading-tight whitespace-nowrap">
                {pRem > 0 ? formatClockMMSS(pRem) : pick('ถึงแล้ว', 'Here', '已到')}
              </strong>
            </div>
            <div className="rounded-lg sm:rounded-xl bg-[#dc2626]/12 ring-1 ring-[#dc2626]/25 px-1.5 sm:px-2 py-1 sm:py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-[11px] font-semibold text-[#dc2626] leading-tight whitespace-nowrap">
                <span className="sm:hidden">S</span>
                <span className="hidden sm:inline">{pick('คลื่น S', 'S-Wave', 'S波')}</span>
              </span>
              <strong className="font-data text-[11.5px] sm:text-base font-extrabold text-[#dc2626] tabular-nums leading-tight whitespace-nowrap">
                {sRem > 0 ? formatClockMMSS(sRem) : pick('ถึงแล้ว', 'Here', '已到')}
              </strong>
            </div>
            <div className="rounded-lg sm:rounded-xl bg-[#ea580c]/10 px-1.5 sm:px-2 py-1 sm:py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-[11px] font-semibold text-[#c2410c] leading-tight whitespace-nowrap">
                <span className="sm:hidden">{pick('ตาม', 'AS', '余震')}</span>
                <span className="hidden sm:inline">{pick('อาฟเตอร์ช็อก', 'Aftershock', '余震')}</span>
              </span>
              <strong className="font-data text-[11.5px] sm:text-base font-extrabold text-[#c2410c] tabular-nums leading-tight whitespace-nowrap">
                {asWaveActive ? (asRem > 0 ? formatClockMMSS(asRem) : pick('ถึงแล้ว', 'Here', '已到')) : formatClockMMSS(asMinS)}
              </strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
