import L from 'leaflet';
import { Layers, MapPin, ShieldAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
  const quakesLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.CircleMarker | null>(null);
  const tileErrorCountRef = useRef(0);

  const [baseLayer, setBaseLayer] = useState<BaseLayerKey>('osm');
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [showFaults, setShowFaults] = useState(true);
  const [faultCount, setFaultCount] = useState<number>(0);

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
    quakesLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onChangeUserLocation(Number(e.latlng.lat.toFixed(4)), Number(e.latlng.lng.toFixed(4)));
    });

    mapRef.current = map;

    // Load GEM + DMR 16 Active Faults GeoJSON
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
            fLayer.bindTooltip(`<strong>${title}</strong><br/><span style="font-size:11px">${extra}</span>`, {
              sticky: true,
            });
          },
        }).addTo(mapRef.current);
        faultsLayerRef.current = layer;
        setFaultCount(Array.isArray(geojson.features) ? geojson.features.length : 0);
      })
      .catch(() => {
        // Non-blocking if faults file unavailable
      });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch tile layer with automatic 403/error fallback to Esri World Topo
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
        setFallbackNotice('OpenStreetMap ตอบกลับช้าหรือติดข้อจำกัด Tile — สลับไปยัง Esri World Topo อัตโนมัติ');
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

  // Render prediction shaking rings & Wells-Coppersmith aftershock zone
  useEffect(() => {
    const group = ringsLayerRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();
    if (!prediction) return;

    const { lat, lon, mag, magType, place } = prediction.event;
    const { feltMmi3Km, moderateRiskMmi45Km, highRiskMmi6Km, aftershockZoneKm } = prediction.radii;

    if (feltMmi3Km > 0) {
      L.circle([lat, lon], {
        radius: feltMmi3Km * 1000,
        color: '#ca8a04',
        weight: 1.5,
        fillColor: '#eab308',
        fillOpacity: 0.08,
      }).addTo(group);
    }
    if (moderateRiskMmi45Km > 0) {
      L.circle([lat, lon], {
        radius: moderateRiskMmi45Km * 1000,
        color: '#c2410c',
        weight: 1.8,
        fillColor: '#f97316',
        fillOpacity: 0.14,
      }).addTo(group);
    }
    if (highRiskMmi6Km > 0) {
      L.circle([lat, lon], {
        radius: highRiskMmi6Km * 1000,
        color: '#b91c1c',
        weight: 2.2,
        fillColor: '#dc2626',
        fillOpacity: 0.22,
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

    // Highlight active epicenter (especially in simulation mode)
    L.circleMarker([lat, lon], {
      radius: 8,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#b91c1c',
      fillOpacity: 1,
    })
      .bindTooltip(`ศูนย์กลาง: ${magType} ${mag.toFixed(1)} — ${place}`, { direction: 'top' })
      .addTo(group);

    map.flyTo([lat, lon], mag >= 6.5 ? 6 : 7, { duration: 0.6 });
  }, [prediction]);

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
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-dashed border-[#0f5c63] inline-block" />
            เขตอาฟเตอร์ช็อก (Wells-Coppersmith)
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
