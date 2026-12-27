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
import type { LocalizedText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { shakeLevel } from '../lib/humanize';
import { placeName } from '../lib/places';
import { formatClockMMSS, formatThaiDuration } from '../lib/timeFormat';
import type { PredictionResult, StoredQuake } from '../types';
import { SafetyPictogram, type SafetyPose } from './SafetyPictogram';

type BaseLayerKey = 'esri' | 'esri-street' | 'osm';
export type MapClickMode = 'browse' | 'pick-user' | 'pick-epicenter';

const TILE_LAYERS: Record<BaseLayerKey, { label: LocalizedText; url: string; attribution: string }> = {
  esri: {
    label: ['แผนที่ภูมิประเทศ', 'Terrain map', '地形图'],
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
  'esri-street': {
    label: ['แผนที่ถนนและเมือง', 'Streets and cities', '街道与城市'],
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
  osm: {
    label: ['OpenStreetMap', 'OpenStreetMap', 'OpenStreetMap'],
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

/** Keeps both pins clear of what floats over a narrow map: the simulation banner on top, the summary card below. */
function fitPadding(map: L.Map, isSimMode: boolean) {
  const { x: width, y: height } = map.getSize();
  const narrow = width < 700;
  const top = narrow ? (isSimMode ? 125 : 70) : 48;
  const bottom = isSimMode ? (height < 300 ? 80 : 40) : 120;
  return {
    paddingTopLeft: [48, Math.min(top, height * 0.35)] as L.PointTuple,
    paddingBottomRight: [40, Math.min(bottom, height * 0.35)] as L.PointTuple,
  };
}

/** Place names come from search results and user input, and Leaflet inserts them as HTML. */
const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function makeUserPinIcon(label: string, prefix = 'คุณอยู่ที่นี่') {
  return L.divIcon({
    className: 'custom-user-pin',
    iconSize: [180, 44],
    iconAnchor: [90, 36],
    html: `
      <div style="width:180px;display:flex;flex-direction:column;align-items:center;pointer-events:auto;cursor:grab;">
        <div style="background:#1c1c1e;color:#ffffff;font-family:'Noto Sans Thai',system-ui,sans-serif;font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.28);white-space:nowrap;">
          ${prefix} (${escapeHtml(label)})
        </div>
        <div style="width:14px;height:14px;border-radius:999px;background:#1c1c1e;border:3px solid #ffffff;box-shadow:0 0 0 3px rgba(28,28,30,0.28),0 2px 6px rgba(0,0,0,0.35);margin-top:2px;"></div>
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
        <div style="margin-top:3px;background:#991b1b;color:#ffffff;font-family:'Noto Sans Thai',system-ui,sans-serif;font-size:12px;font-weight:700;padding:2px 7px;border-radius:4px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.28);">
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
  const [fallbackNotice, setFallbackNotice] = useState<LocalizedText | null>(null);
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
  const [epiError, setEpiError] = useState<LocalizedText | null>(null);
  // The card would cover the epicenter on a small map, so there it starts as a one-line badge.
  const [showRingGuide, setShowRingGuide] = useState(() => window.innerWidth >= 1280 && window.innerHeight >= 700);
  const [hoverCoords, setHoverCoords] = useState<[number, number] | null>(null);

  const pickRef = useRef(pick);
  pickRef.current = pick;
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
    const timer = window.setTimeout(() => mapRef.current?.invalidateSize(), 50);
    return () => window.clearTimeout(timer);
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
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&accept-language=${lang === 'zh' ? 'zh,en' : lang === 'en' ? 'en' : 'th,en'}&q=${encodeURIComponent(trimmed)}`;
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
          setEpiError(['ค้นหาไม่สำเร็จ ลองพิมพ์ใหม่หรือแตะเลือกบนแผนที่', 'Search failed. Try again or tap the map.', '搜索失败，请重试或直接点击地图。']);
        }
      } finally {
        setEpiSearching(false);
      }
    }, 380);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [epiQuery, showEpicenterSearch, lang]);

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
      const color = isUserPick ? '#1c1c1e' : '#dc2626';
      const fillColor = isUserPick ? '#3a3a3c' : '#ef4444';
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
      mapRef.current?.invalidateSize();
    });
    resizeObs.observe(el);

    mapRef.current = map;

    // Preload fault layer lazily (not added to map until user toggles showFaults ON)
    fetch('/data/faults.geojson')
      .then((res) => (res.ok ? res.json() : null))
      .then((geojson) => {
        if (!geojson || mapRef.current !== map) return;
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
            // Built on hover so it follows the current language.
            fLayer.bindTooltip(() => {
            const title = isDmr ? `${p.name_th ?? p.name}` : p.name ?? pickRef.current('แนวรอยเลื่อน', 'Fault line', '断层线');
            const extra = isDmr
              ? pickRef.current(`รอยเลื่อนไทย (กรมทรัพยากรธรณี) ${p.provinces ?? ''}`, 'Thai fault (Department of Mineral Resources)', '泰国断层（泰国矿产资源厅）')
              : pickRef.current('แนวรอยเลื่อนอาเซียน (GEM)', 'ASEAN fault (GEM)', '东盟断层 (GEM)');
            return (
              `<strong>${title}</strong><br/><span style="font-size:12px">${extra}</span>`
            );
            }, { sticky: true });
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
      pWaveCircleRef.current = null;
      sWaveCircleRef.current = null;
      asWaveCircleRef.current = null;
      asOriginMarkerRef.current = null;
      for (const ref of [ringsLayerRef, waveLayerRef, quakesLayerRef, simAsLayerRef, userLayerRef, hoverLayerRef]) {
        ref.current = null;
      }
      // A pan or zoom still running would touch the map after it is gone.
      mapRef.current = null;
      map.stop();
      // Leaflet finishes a zoom from a timer that remove() leaves running; this flag makes it do nothing.
      (map as unknown as { _animatingZoom: boolean })._animatingZoom = false;
      map.off();
      map.remove();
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
          setFallbackNotice(['OpenStreetMap ตอบกลับช้า ระบบสลับเป็นแผนที่ภูมิประเทศให้แล้ว', 'OpenStreetMap is slow, so we switched to the terrain map.', 'OpenStreetMap 响应缓慢，已切换为地形图。']);
          setBaseLayer('esri');
        } else if (baseLayer === 'esri') {
          setFallbackNotice(['สลับเป็นแผนที่ถนนสำรองให้แล้ว', 'Switched to the backup street map.', '已切换为备用街道图。']);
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
      layer.off();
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
        () =>
          `<strong>M ${q.mag.toFixed(1)}</strong> · ${escapeHtml(q.place)}<br/>` +
          pickRef.current(
            `ลึก ${q.depth.toFixed(0)} กม. (คลิกเพื่อดู)`,
            `${q.depth.toFixed(0)} km deep (click to view)`,
            `深 ${q.depth.toFixed(0)} km（点击查看）`
          ),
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
        () => {
          const h = item.hoursAfterMainshock.toFixed(1);
          const km = item.distToUserKm;
          return pickRef.current(
            `<strong>อาฟเตอร์ช็อกจำลอง #${item.index} (M${item.mag.toFixed(1)})</strong><br/>หลังเหตุหลัก +${h} ชม. · ห่างคุณ ${km} กม.<br/>คลิกเพื่อปล่อยคลื่นจากจุดนี้`,
            `<strong>Simulated aftershock #${item.index} (M${item.mag.toFixed(1)})</strong><br/>+${h} h after the mainshock · ${km} km from you<br/>Click to play its waves`,
            `<strong>模拟余震 #${item.index} (M${item.mag.toFixed(1)})</strong><br/>主震后 +${h} 小时 · 距您 ${km} km<br/>点击播放该处地震波`
          );
        },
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
      color: 'var(--color-base-content)',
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
        color: 'var(--color-base-content)',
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
        ...fitPadding(map, isSimMode),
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
        ...fitPadding(map, isSimMode),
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
        color: 'var(--color-base-content)',
        weight: 2,
        dashArray: '4 4',
        fillColor: '#3a3a3c',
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
        ...fitPadding(map, isSimMode),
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
    <div className="obs-panel @container overflow-hidden flex flex-col h-full">
      {/* Compact iOS-style Map Header Bar — single non-wrapping row on mobile */}
      <div className="px-2.5 @lg:px-3.5 py-1.5 @lg:py-2 border-b border-base-300/70 flex items-center justify-between gap-1 @lg:gap-1.5 relative bg-base-100/80">
        <div className="flex items-center gap-1 @lg:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowLayersMenu((v) => !v)}
            aria-expanded={showLayersMenu}
            title={pick('ชั้นข้อมูลแผนที่', 'Map Layers', '地图图层')}
            className={`btn flex-col @lg:flex-row gap-0 @lg:gap-1.5 min-w-11 min-h-11 h-11 px-1.5 @lg:px-3 text-xs shrink-0 whitespace-nowrap ${
              showLayersMenu || showFaults ? 'btn-primary btn-outline' : 'btn-outline border-base-300'
            }`}
          >
            <Layers className="w-3.5 h-3.5 @lg:w-4 @lg:h-4 shrink-0" />
            <span className="@lg:hidden">{pick('ชั้น', 'Layers', '图层')}</span>
            <span className="hidden @lg:inline">{pick('ชั้นข้อมูล', 'Layers', '图层')}</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeClickMode(clickMode === 'pick-user' ? 'browse' : 'pick-user')}
            aria-pressed={clickMode === 'pick-user'}
            title={pick('ปักตำแหน่งฉัน', 'My Location', '我的位置')}
            className={`btn flex-col @lg:flex-row gap-0 @lg:gap-1.5 min-w-11 min-h-11 h-11 px-1.5 @lg:px-3 text-xs shrink-0 whitespace-nowrap ${
              clickMode === 'pick-user' ? 'btn-primary' : 'btn-ghost border border-base-300'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 @lg:w-4 @lg:h-4 shrink-0" />
            <span className="@lg:hidden">
              {clickMode === 'pick-user' ? pick('แตะแผนที่...', 'Tap...', '点选') : pick('หมุดฉัน', 'Me', '我')}
            </span>
            <span className="hidden @lg:inline">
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
              title={pick('ย้ายจุดเกิดเหตุ', 'Move Epicenter', '移动震中')}
              className={`btn flex-col @lg:flex-row gap-0 @lg:gap-1.5 min-w-11 min-h-11 h-11 px-1.5 @lg:px-3 text-xs shrink-0 whitespace-nowrap ${
                showEpicenterSearch || clickMode === 'pick-epicenter'
                  ? 'btn-error text-white'
                  : 'btn-ghost border border-base-300'
              }`}
            >
              <Crosshair className={`w-3.5 h-3.5 @lg:w-4 @lg:h-4 shrink-0 ${showEpicenterSearch || clickMode === 'pick-epicenter' ? 'text-white' : 'text-error'}`} />
              <span className="@lg:hidden">
                {clickMode === 'pick-epicenter' ? pick('ย้าย...', 'Move...', '移动') : pick('ย้ายจุด', 'Move', '震中')}
              </span>
              <span className="hidden @lg:inline">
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
          className="btn flex-col @lg:flex-row gap-0 @lg:gap-1.5 h-11 px-1.5 @lg:px-3 text-xs shrink-0 whitespace-nowrap btn-ghost border border-base-300"
          title={pick('จัดมุมมองให้เห็นทั้งจุดเกิดเหตุและตำแหน่งของคุณ', 'Fit epicenter and your location', '自适应视角')}
        >
          <Maximize2 className="w-3.5 h-3.5 @lg:w-4 @lg:h-4 shrink-0" />
          <span className="@lg:hidden">{pick('พอดีจอ', 'Fit', '视角')}</span>
          <span className="hidden @lg:inline">{pick('จัดมุมมอง', 'Fit View', '重置视角')}</span>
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
                  {pick('ค้นหาหรือย้ายจุดเกิดเหตุจำลอง', 'Search or move the simulated epicenter', '搜索或移动模拟震中')}
                </span>
                <button
                  type="button"
                  aria-label={pick('ปิดหน้าต่างค้นหาจุดเกิดเหตุ', 'Close epicenter search', '关闭震中搜索')}
                  onClick={() => setShowEpicenterSearch(false)}
                  className="btn btn-ghost btn-circle w-11 h-11 -my-2 -mr-2"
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
                  placeholder={pick('พิมพ์ชื่อเมืองหรือประเทศ...', 'Type a city or country...', '输入城市或国家...')}
                  aria-label={pick('ค้นหาจุดเกิดเหตุ', 'Search for an epicenter', '搜索震中')}
                  className="input input-bordered h-11 w-full pl-8 pr-11 rounded-full bg-base-200/70 focus:bg-base-100 text-xs"
                />
                {epiSearching ? (
                  <Loader2 className="w-3.5 h-3.5 text-primary animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                ) : epiQuery ? (
                  <button
                    type="button"
                    aria-label={pick('ล้างคำค้นหา', 'Clear search', '清除搜索')}
                    onClick={() => {
                      setEpiQuery('');
                      setEpiResults([]);
                    }}
                    className="absolute right-0 top-0 w-11 h-11 grid place-items-center text-secondary-ink hover:text-base-content cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : null}
              </div>

              {/* Search Results */}
              {epiError && <p className="text-xs text-error px-1">{pick(...epiError)}</p>}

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
                            <div className="text-xs text-secondary-ink truncate">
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
                <p className="text-xs text-secondary-ink text-center py-2">
                  {pick(
                    `ไม่พบสถานที่ "${epiQuery}" ลองพิมพ์ชื่อภาษาอังกฤษหรือชื่อเมืองใกล้เคียง`,
                    `No match for "${epiQuery}". Try a nearby city.`,
                    `未找到“${epiQuery}”，请尝试附近城市。`
                  )}
                </p>
              )}

              {/* Quick Hotspots */}
              {epiQuery.trim().length < 2 && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="text-xs font-semibold text-secondary-ink">
                    {pick('จุดตัวอย่าง (แตะเพื่อย้ายทันที)', 'Example places (tap to move)', '示例地点（点击即移动）')}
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
                        className="px-3 min-h-11 rounded-full bg-base-200/80 hover:bg-error/15 hover:text-error text-xs font-medium transition-colors cursor-pointer"
                      >
                        {placeName(spot.label, lang)}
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
                  className="ios-press w-full min-h-11 px-3 rounded-xl bg-error/10 hover:bg-error/20 text-error font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {clickMode === 'pick-epicenter' ? pick('ยกเลิกการแตะบนแผนที่', 'Cancel map picking', '取消地图选点') : pick('หรือแตะปักจุดเองบนแผนที่', 'Or tap a point on the map', '或在地图上点选')}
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
              <span className="font-semibold text-base-content">{pick('ตั้งค่าแผนที่', 'Map settings', '地图设置')}</span>
              <button
                type="button"
                aria-label={pick('ปิดตั้งค่าแผนที่', 'Close map settings', '关闭地图设置')}
                onClick={() => setShowLayersMenu(false)}
                className="btn btn-ghost btn-circle w-11 h-11 -my-2 -mr-2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <label className="flex items-center justify-between gap-2 cursor-pointer min-h-11">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-primary" />
                {pick('แสดงแนวรอยเลื่อน', 'Show fault lines', '显示断层线')} {faultCount > 0 ? `(${faultCount})` : ''}
              </span>
              <input
                type="checkbox"
                className="toggle toggle-sm toggle-primary"
                checked={showFaults}
                onChange={(e) => setShowFaults(e.target.checked)}
              />
            </label>

            <div className="space-y-1.5">
              <div className="text-base-content/70">{pick('รูปแบบแผนที่', 'Map style', '地图样式')}</div>
              <div className="grid grid-cols-1 gap-1">
                {(Object.keys(TILE_LAYERS) as BaseLayerKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setFallbackNotice(null);
                      setBaseLayer(key);
                    }}
                    className={`btn justify-start min-h-11 text-xs ${
                      baseLayer === key ? 'btn-primary' : 'btn-ghost border border-base-300'
                    }`}
                  >
                    {pick(...TILE_LAYERS[key].label)}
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
              className="btn btn-outline w-full min-h-11 text-xs"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              {pick('ซูมไปที่ตำแหน่งของฉัน', 'Zoom to my location', '缩放到我的位置')}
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
              ? pick('แตะจุดของคุณบนแผนที่ หรือใช้ตำแหน่งจริง (GPS)', 'Tap your place on the map, or use GPS', '在地图上点击您的位置，或使用 GPS')
              : pick('แตะแผนที่เพื่อวางจุดเกิดแผ่นดินไหวจำลอง', 'Tap the map to place the simulated earthquake', '点击地图放置模拟地震')}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {clickMode === 'pick-user' && onUseGps && (
              <button
                type="button"
                onClick={() => {
                  onUseGps();
                  onChangeClickMode('browse');
                }}
                className="ios-press btn min-h-11 text-xs rounded-full btn-primary gap-1"
              >
                <LocateFixed className="w-3 h-3" />
                {pick('ใช้ตำแหน่งจริง (GPS)', 'Use GPS', '使用 GPS')}
              </button>
            )}
            {clickMode === 'pick-user' && onOpenLocationPicker && (
              <button
                type="button"
                onClick={() => {
                  onChangeClickMode('browse');
                  onOpenLocationPicker();
                }}
                className="ios-press btn min-h-11 text-xs rounded-full bg-base-100 border border-base-300 text-base-content"
              >
                {pick('ค้นหาสถานที่ / หมุดที่บันทึก', 'Search or saved pins', '搜索或已保存地点')}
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
              className="btn min-h-11 text-xs btn-ghost"
            >
              {pick('ยกเลิก', 'Cancel', '取消')}
            </button>
          </div>
        </div>
      )}

      {fallbackNotice && (
        <div className="px-4 py-1.5 bg-warning/15 text-base-content text-xs flex items-center justify-between gap-2 border-b border-base-300">
          <span className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>{pick(...fallbackNotice)}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setFallbackNotice(null);
              tileErrorCountRef.current = 0;
              setBaseLayer((prev) => (prev === 'esri' ? 'osm' : 'esri'));
            }}
            className="btn min-h-11 text-xs btn-ghost font-bold shrink-0"
          >
            {pick('ลองโหลดแผนที่', 'Retry Map', '重试地图')}
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex flex-col short:flex-row">
      {/* Map Canvas — fills remaining viewport height cleanly in both Live and Sim modes */}
      <div
        className={`relative overflow-hidden isolate w-full flex-1 min-h-0 ${
          clickMode !== 'browse' ? 'map-picking-mode' : ''
        }`}
      >
        <div ref={containerRef} className="w-full h-full" />

        {/* Actionable "Where Are You & What To Do" Zone Status Card (hidden while epicenter search popover is open) */}
        {prediction && !showEpicenterSearch && (() => {
          const distKm = Math.round(prediction.siteImpact.epicentralDistKm);
          const level = shakeLevel(prediction.siteImpact.estimatedMmi);
          const { highRiskMmi6Km, moderateRiskMmi45Km, feltMmi3Km, aftershockZoneKm } = prediction.radii;
          // Soft soil can shake harder than the rings suggest, so the ring is read from distance alone.
          const userRing =
            distKm <= highRiskMmi6Km ? 'high' : distKm <= moderateRiskMmi45Km ? 'mod' : distKm <= feltMmi3Km ? 'felt' : 'outside';
          const userZone: { pose: SafetyPose; badge: string; badgeCls: string; action: string } =
            level === 3
              ? {
                  pose: 'drop',
                  badge: pick('ที่คุณ: สั่นแรง', 'At you: strong shaking', '您处：强震感'),
                  badgeCls: 'bg-brand text-white',
                  action: pick('หมอบใต้โต๊ะ บังศีรษะทันที และห้ามใช้ลิฟต์', 'Drop under table, cover head, no lifts.', '立即趴下护头，禁止乘电梯。'),
                }
              : level === 2
                ? {
                    pose: 'stay-away',
                    badge: pick('ที่คุณ: สั่นชัดเจน', 'At you: noticeable shaking', '您处：明显震感'),
                    badgeCls: 'bg-[#B25000] text-white',
                    action: pick('ออกห่างกระจก/ตู้สูง พักการใช้ลิฟต์ชั่วคราว', 'Stay away from glass & tall shelves.', '远离玻璃与高柜，暂停使用电梯。'),
                  }
                : level === 1
                  ? {
                      pose: 'stay-away',
                      badge: pick('ที่คุณ: สั่นเบา ๆ', 'At you: light sway', '您处：轻微震感'),
                      badgeCls: 'bg-[#EAB308] text-black',
                      action: pick('ตั้งสติ ตึกสูงอาจรู้สึกโยกเบา ๆ ไม่ต้องตกใจ', 'Stay calm; high-rises may sway lightly.', '保持冷静，高层可能轻微晃动。'),
                    }
                  : {
                      pose: 'calm',
                      badge: pick('ที่คุณ: ไม่รู้สึกสั่น', 'At you: not felt', '您处：无震感'),
                      badgeCls: 'bg-[#1E7E34] text-white',
                      action: pick('ไม่คาดว่าจะรู้สึกสั่น ใช้ชีวิตได้ตามปกติ', 'No shaking expected here. Carry on as normal.', '预计无震感，可正常活动。'),
                    };

          return (
            <div className="pointer-events-none absolute top-3 right-3 z-20 flex flex-col items-end gap-1.5 max-w-[250px]">
              {showRingGuide ? (
                <div className="pointer-events-auto liquid-glass ios-hud-pop p-3 w-full space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-bold ${userZone.badgeCls}`}>
                        {userZone.badge}
                      </span>
                      <div className="text-xs font-bold text-base-content leading-snug">
                        {locationLabel} · {pick(`ห่าง ${distKm.toLocaleString()} กม.`, `${distKm.toLocaleString()} km away`, `距 ${distKm.toLocaleString()} 公里`)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRingGuide(false)}
                      aria-label={pick('ซ่อนการ์ดสถานะโซน', 'Hide zone card', '隐藏区域卡片')}
                      className="w-11 h-11 -mt-2 -mr-2 rounded-full hover:bg-base-content/10 flex items-center justify-center text-secondary-ink cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Immediate 1-line Action + Animated Universal Safety Pictogram */}
                  <div className="rounded-xl bg-base-100/80 p-2 flex items-center gap-2.5">
                    <SafetyPictogram pose={userZone.pose} className="w-11 h-11" />
                    <div className="text-xs font-semibold text-base-content leading-snug">
                      {userZone.action}
                    </div>
                  </div>

                  {/* Distance Comparison per Ring (highlights user's ring) */}
                  <div className="space-y-1 text-xs text-secondary-ink">
                    {highRiskMmi6Km > 0 && (
                      <div
                        className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded-lg ${
                          userRing === 'high' ? 'bg-[#dc2626]/18 text-base-content font-bold' : ''
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626]/45 border border-[#b91c1c] shrink-0" />
                          {pick('สั่นแรงมาก', 'Severe', '强震区')} {userRing === 'high' ? pick('← คุณ', '← You', '← 您') : ''}
                        </span>
                        <span className="font-data tabular-nums">≤ {Math.round(highRiskMmi6Km)} {pick('กม.', 'km', 'km')}</span>
                      </div>
                    )}
                    {moderateRiskMmi45Km > 0 && (
                      <div
                        className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded-lg ${
                          userRing === 'mod' ? 'bg-[#f97316]/18 text-base-content font-bold' : ''
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#f97316]/40 border border-[#c2410c] shrink-0" />
                          {pick('สั่นชัด', 'Noticeable', '明显震感')} {userRing === 'mod' ? pick('← คุณ', '← You', '← 您') : ''}
                        </span>
                        <span className="font-data tabular-nums">≤ {Math.round(moderateRiskMmi45Km)} {pick('กม.', 'km', 'km')}</span>
                      </div>
                    )}
                    {feltMmi3Km > 0 && (
                      <div
                        className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded-lg ${
                          userRing === 'felt' ? 'bg-[#eab308]/20 text-base-content font-bold' : ''
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#eab308]/35 border border-[#ca8a04] shrink-0" />
                          {pick('สั่นเบา ๆ', 'Light', '轻微震感')} {userRing === 'felt' ? pick('← คุณ', '← You', '← 您') : ''}
                        </span>
                        <span className="font-data tabular-nums">≤ {Math.round(feltMmi3Km)} {pick('กม.', 'km', 'km')}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 px-1.5 py-0.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 border-t-2 border-dashed border-base-content shrink-0" />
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
                  className={`pointer-events-auto ios-press rounded-full px-4 min-h-11 text-xs font-bold shadow-md cursor-pointer ${userZone.badgeCls}`}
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
            role="status"
          >
            <div className="w-9 h-9 rounded-full border-2 border-primary/25 border-t-primary animate-spin" />
            <span className="text-xs font-medium text-secondary-ink bg-base-100 px-3 py-1 rounded-full border border-base-300">
              {pick('กำลังโหลดแผนที่...', 'Loading map...', '正在加载地图...')}
            </span>
          </div>
        )}
      </div>

      {/* Integrated Clean Single-Line Legend (No 2-line wrap on mobile) */}
      <div className="px-2.5 sm:px-3 py-1 sm:py-1.5 border-t border-base-300 bg-base-200/35 flex items-center gap-x-2.5 sm:gap-x-3 text-xs text-secondary-ink overflow-x-auto no-scrollbar shrink-0 short:hidden">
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
            <span className="inline-flex items-center gap-1.5 ml-auto text-base-content font-bold whitespace-nowrap shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1c1c1e] ring-2 ring-white inline-block shrink-0" />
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
        <div className="px-2.5 @lg:px-3 py-1.5 @lg:py-2 border-t border-base-300 bg-base-100 space-y-1.5 @lg:space-y-2 shrink-0 short:@container short:w-[250px] short:border-t-0 short:border-l short:overflow-y-auto">
          {/* Row 1: Play / Reset / Speed + Aftershock Wave */}
          <div className="flex short:flex-wrap items-center justify-between gap-1.5">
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
                aria-label={wavePlaying ? pick('หยุดคลื่น', 'Pause waves', '暂停地震波') : pick('เล่นคลื่น', 'Play waves', '播放地震波')}
                className="ios-press btn btn-circle btn-primary w-11 h-11"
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
                aria-label={pick('เริ่มคลื่นใหม่', 'Restart waves', '重新播放')}
                className="ios-press btn btn-circle btn-ghost border border-base-300 w-11 h-11"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <div className="ios-segmented" role="group" aria-label={pick('ความเร็วการเล่นคลื่น', 'Playback speed', '播放速度')}>
                {([1, 5, 15] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    data-active={waveSpeed === spd}
                    onClick={() => setWaveSpeed(spd)}
                    className="ios-segmented-item font-data min-w-11 min-h-11 px-1 text-xs"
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
              className="ios-press btn btn-outline border-base-300 text-base-content h-11 text-xs px-2.5 @lg:px-3 rounded-full shrink-0"
            >
              <Waves className="w-3 h-3 @lg:w-3.5 @lg:h-3.5 text-primary" />
              <span>{pick('อาฟเตอร์ช็อก', 'Aftershock', '余震波')}</span>
            </button>
          </div>

          {/* Row 2: Full-width Time Scrubber */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-secondary-ink hidden @lg:inline shrink-0">
              {pick('เล่นคลื่น · นาที/วินาที', 'Wave · mm:ss', '波速 · 分:秒')}
            </span>
            <span className="font-data text-xs font-bold text-base-content shrink-0 tabular-nums">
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
              aria-label={pick('เลื่อนเวลาคลื่นแรงสั่นหลัก', 'Main shock wave time', '主震波时间')}
              className="range range-sm range-primary flex-1 min-h-11 h-11 border-y-[12px] border-solid border-transparent rounded-full cursor-pointer"
            />
          </div>

          {/* Row 3: Crisp 3-Column Countdown */}
          <div className="grid grid-cols-3 gap-1.5 @lg:gap-2">
            <div className="rounded-lg @lg:rounded-xl bg-[#0284c7]/10 px-1.5 @lg:px-2 py-1 @lg:py-1.5 flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-[#0369a1] dark:text-[#38bdf8] leading-tight whitespace-nowrap">
                <span className="@lg:hidden">P</span>
                <span className="hidden @lg:inline">{pick('คลื่น P', 'P-Wave', 'P波')}</span>
              </span>
              <strong className="font-data text-xs @lg:text-base font-extrabold text-[#0369a1] dark:text-[#38bdf8] tabular-nums leading-tight whitespace-nowrap">
                {pRem > 0 ? formatClockMMSS(pRem) : pick('ถึงแล้ว', 'Here', '已到')}
              </strong>
            </div>
            <div className="rounded-lg @lg:rounded-xl bg-[#dc2626]/12 ring-1 ring-[#dc2626]/25 px-1.5 @lg:px-2 py-1 @lg:py-1.5 flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-[#b91c1c] dark:text-[#fca5a5] leading-tight whitespace-nowrap">
                <span className="@lg:hidden">S</span>
                <span className="hidden @lg:inline">{pick('คลื่น S', 'S-Wave', 'S波')}</span>
              </span>
              <strong className="font-data text-xs @lg:text-base font-extrabold text-[#b91c1c] dark:text-[#fca5a5] tabular-nums leading-tight whitespace-nowrap">
                {sRem > 0 ? formatClockMMSS(sRem) : pick('ถึงแล้ว', 'Here', '已到')}
              </strong>
            </div>
            <div className="rounded-lg @lg:rounded-xl bg-[#ea580c]/10 px-1.5 @lg:px-2 py-1 @lg:py-1.5 flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-[#9a3412] dark:text-[#fdba74] leading-tight whitespace-nowrap">
                <span className="@lg:hidden">{pick('สั่นซ้ำ', 'AS', '余震')}</span>
                <span className="hidden @lg:inline">{pick('อาฟเตอร์ช็อก', 'Aftershock', '余震')}</span>
              </span>
              <strong className="font-data text-xs @lg:text-base font-extrabold text-[#9a3412] dark:text-[#fdba74] tabular-nums leading-tight whitespace-nowrap">
                {asWaveActive ? (asRem > 0 ? formatClockMMSS(asRem) : pick('ถึงแล้ว', 'Here', '已到')) : formatClockMMSS(asMinS)}
              </strong>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
