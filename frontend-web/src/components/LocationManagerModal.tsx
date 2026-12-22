import {
  Bookmark,
  Globe,
  LocateFixed,
  MapPin,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';

export interface SavedPin {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

interface NominatimItem {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

const STORAGE_KEY = 'asean_saved_pins_v1';

const QUICK_CITIES = [
  { name: 'กรุงเทพฯ', lat: 13.7563, lon: 100.5018 },
  { name: 'เชียงใหม่', lat: 18.7883, lon: 98.9853 },
  { name: 'ภูเก็ต', lat: 7.8804, lon: 98.3923 },
  { name: 'โตเกียว', lat: 35.6762, lon: 139.6503 },
];

function loadSavedPins(): SavedPin[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedPins(pins: SavedPin[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pins));
  } catch {
    // ignore storage quota errors
  }
}

interface LocationManagerModalProps {
  open: boolean;
  userLat: number;
  userLon: number;
  locationLabel: string;
  onSelectLocation: (lat: number, lon: number, label: string) => void;
  onUseGps: () => void;
  onPickOnMap: () => void;
  onClose: () => void;
}

export function LocationManagerModal({
  open,
  userLat,
  userLon,
  locationLabel,
  onSelectLocation,
  onUseGps,
  onPickOnMap,
  onClose,
}: LocationManagerModalProps) {
  const { pick } = useI18n();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NominatimItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [savedPins, setSavedPins] = useState<SavedPin[]>(() => loadSavedPins());
  const [pinName, setPinName] = useState('');
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [manualLat, setManualLat] = useState(String(userLat));
  const [manualLon, setManualLon] = useState(String(userLon));
  const [coordError, setCoordError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setManualLat(userLat.toFixed(4));
      setManualLon(userLon.toFixed(4));
      setPinName(locationLabel);
      setSaveNotice(null);
      setCoordError(null);
    }
  }, [open, userLat, userLon, locationLabel]);

  // Debounced worldwide geocoding search via OpenStreetMap Nominatim API
  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=th,en&q=${encodeURIComponent(
          trimmed
        )}`;
        const resp = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = (await resp.json()) as NominatimItem[];
        setResults(Array.isArray(data) ? data : []);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError('ค้นหาตำแหน่งไม่สำเร็จ ลองพิมพ์ใหม่อีกครั้ง');
        }
      } finally {
        setSearching(false);
      }
    }, 380);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, open]);

  if (!open) return null;

  const handleSaveCurrentPin = () => {
    const cleanName = pinName.trim() || locationLabel || `หมุด ${userLat.toFixed(2)}, ${userLon.toFixed(2)}`;
    const nextPin: SavedPin = {
      id: `pin_${Date.now()}`,
      name: cleanName,
      lat: Number(userLat.toFixed(5)),
      lon: Number(userLon.toFixed(5)),
    };
    const next = [nextPin, ...savedPins.filter((p) => p.name !== cleanName)].slice(0, 20);
    setSavedPins(next);
    persistSavedPins(next);
    setSaveNotice(`บันทึกหมุด "${cleanName}" แล้ว`);
  };

  const handleDeletePin = (id: string) => {
    const next = savedPins.filter((p) => p.id !== id);
    setSavedPins(next);
    persistSavedPins(next);
  };

  return (
    <div
      className="ios-backdrop-enter fixed inset-0 z-[100] bg-black/40 backdrop-blur-[4px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="loc-manager-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ios-sheet-enter obs-float w-full sm:max-w-[440px] max-h-[88dvh] rounded-t-[28px] sm:rounded-[28px] bg-base-100 p-5 flex flex-col gap-3.5 overflow-hidden text-sm">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 id="loc-manager-title" className="font-bold text-base leading-tight truncate">
                {pick('ค้นหาสถานที่ทั่วโลก & หมุดของฉัน', 'Worldwide Search & Saved Pins', '全球搜索与我的地点')}
              </h2>
              <p className="text-[11px] text-secondary-ink truncate">
                {pick(`พื้นที่ที่เลือก · ${locationLabel}`, `Selected · ${locationLabel}`, `当前选择 · ${locationLabel}`)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างค้นหาสถานที่"
            className="btn btn-xs btn-circle btn-ghost shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Apple Spotlight-style Search Bar (Zero double-border) */}
        <div className="shrink-0 flex items-center gap-2.5 h-11 px-3.5 rounded-2xl bg-base-200/85 border border-base-300/60 focus-within:bg-base-100 focus-within:border-primary/45 focus-within:shadow-[0_0_0_3px_rgba(255,59,48,0.12)] transition-all">
          <Search className="w-4 h-4 text-secondary-ink shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={pick(
              'พิมพ์ชื่อสถานที่ เมือง หรือประเทศ (เช่น โตเกียว, สยาม, ลอนดอน)...',
              'Search city, landmark, or country (e.g. Tokyo, Bangkok, London)...',
              '输入城市、地标或国家（如 东京、曼谷、伦敦）...'
            )}
            className="flex-1 min-w-0 bg-transparent border-0 text-xs text-base-content placeholder:text-secondary-ink/70"
            autoFocus
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResults([]);
              }}
              aria-label="ล้างคำค้นหา"
              className="w-5 h-5 rounded-full bg-base-content/12 hover:bg-base-content/20 flex items-center justify-center text-secondary-ink cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto thin-scroll space-y-3.5 pr-0.5">
          {/* Live Geocoding Results */}
          {searching && (
            <div className="text-xs text-secondary-ink px-2 py-2 flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
              กำลังค้นหาพิกัดทั่วโลก...
            </div>
          )}

          {searchError && (
            <p className="text-xs tone-critical-text px-2">{searchError}</p>
          )}

          {!searching && results.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-secondary-ink px-1">
                ผลการค้นหา (แตะเพื่อปักตำแหน่ง)
              </div>
              {results.map((item) => {
                const shortName = item.display_name.split(',')[0].trim();
                const lat = Number(item.lat);
                const lon = Number(item.lon);
                return (
                  <button
                    key={item.place_id}
                    type="button"
                    onClick={() => {
                      onSelectLocation(lat, lon, shortName);
                      setPinName(shortName);
                      setQuery('');
                      setResults([]);
                    }}
                    className="ios-press-sm w-full text-left px-3 py-2 rounded-2xl bg-base-200/60 hover:bg-base-200 flex items-start gap-2.5 cursor-pointer"
                  >
                    <MapPin className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-base-content truncate">{shortName}</div>
                      <div className="text-[10.5px] text-secondary-ink line-clamp-1">
                        {item.display_name}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Save Current Pin to LocalStorage */}
          <div className="rounded-2xl bg-base-200/65 p-3 space-y-2 border border-base-300/60">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-base-content flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5 text-primary" />
                {pick('บันทึกหมุดตำแหน่งปัจจุบันไว้ในเครื่อง', 'Save current pin locally', '将当前位置保存到本地')}
              </span>
              <span className="font-data text-secondary-ink tabular-nums">
                {userLat.toFixed(3)}, {userLon.toFixed(3)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={pinName}
                onChange={(e) => {
                  setPinName(e.target.value);
                  setSaveNotice(null);
                }}
                placeholder={pick('ตั้งชื่อหมุด เช่น บ้าน, ออฟฟิศ, บ้านแม่...', 'Pin name (e.g. Home, Office)...', '命名地点（如 家、公司）...')}
                className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-base-100 border border-base-300/70 focus:border-primary/50 text-xs text-base-content"
              />
              <button
                type="button"
                onClick={handleSaveCurrentPin}
                className="ios-press btn btn-sm btn-primary rounded-xl h-9 px-3.5 text-xs shrink-0"
              >
                {pick('บันทึกหมุด', 'Save Pin', '保存地点')}
              </button>
            </div>
            {saveNotice && (
              <p className="text-[11px] font-semibold tone-safe-text">{saveNotice}</p>
            )}
          </div>

          {/* Saved Pins List */}
          {savedPins.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-secondary-ink px-1">
                {pick('หมุดที่คุณบันทึกไว้', 'Saved Pins', '已保存的地点')} ({savedPins.length})
              </div>
              <div className="space-y-1">
                {savedPins.map((pin) => {
                  const isCurrent =
                    Math.abs(pin.lat - userLat) < 0.002 && Math.abs(pin.lon - userLon) < 0.002;
                  return (
                    <div
                      key={pin.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-2xl border ${
                        isCurrent
                          ? 'bg-primary/10 border-primary/35'
                          : 'bg-base-100 border-base-300/70 hover:bg-base-200/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectLocation(pin.lat, pin.lon, pin.name);
                          onClose();
                        }}
                        className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
                      >
                        <Bookmark className="w-3.5 h-3.5 text-primary shrink-0 fill-current" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-base-content truncate">{pin.name}</div>
                          <div className="font-data text-[10px] text-secondary-ink tabular-nums">
                            {pin.lat.toFixed(4)}, {pin.lon.toFixed(4)}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePin(pin.id)}
                        aria-label={`ลบหมุด ${pin.name}`}
                        className="w-7 h-7 rounded-full hover:bg-error/15 text-secondary-ink hover:text-error flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quick Shortcuts: GPS + Pick on Map */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onUseGps}
              className="ios-press btn btn-sm rounded-2xl bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] border-0 text-xs"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              ตำแหน่งจริง (GPS)
            </button>
            <button
              type="button"
              onClick={onPickOnMap}
              className="ios-press btn btn-sm rounded-2xl bg-base-200 hover:bg-base-300/70 border-0 text-xs"
            >
              <MapPin className="w-3.5 h-3.5 text-primary" />
              จิ้มปักบนแผนที่เอง
            </button>
          </div>

          {/* Quick Cities ("พื้นที่ลัด") */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-secondary-ink px-1">
              {pick('พื้นที่ลัด', 'Quick Locations', '快捷城市')}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_CITIES.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => {
                    onSelectLocation(c.lat, c.lon, c.name);
                    onClose();
                  }}
                  className="ios-press px-2.5 py-1 rounded-full bg-base-200/80 hover:bg-base-200 text-[11px] font-semibold text-base-content cursor-pointer"
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          {/* Collapsible Manual Coordinate Entry */}
          <details className="pt-2 border-t border-base-300/70 text-xs">
            <summary className="cursor-pointer select-none font-semibold text-secondary-ink hover:text-base-content">
              กรอกพิกัดเอง (ละติจูด / ลองจิจูด)
            </summary>
            <div className="mt-2.5 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-secondary-ink">ละติจูด (−90 ถึง 90)</span>
                  <input
                    type="number"
                    step="0.0001"
                    value={manualLat}
                    onChange={(e) => {
                      setManualLat(e.target.value);
                      setCoordError(null);
                    }}
                    className="input input-sm input-bordered font-data w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-secondary-ink">ลองจิจูด (−180 ถึง 180)</span>
                  <input
                    type="number"
                    step="0.0001"
                    value={manualLon}
                    onChange={(e) => {
                      setManualLon(e.target.value);
                      setCoordError(null);
                    }}
                    className="input input-sm input-bordered font-data w-full"
                  />
                </label>
              </div>
              {coordError && (
                <p role="alert" className="text-[11px] font-medium tone-critical-text">
                  {coordError}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  const lat = Number(manualLat);
                  const lon = Number(manualLon);
                  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
                    setCoordError('ละติจูดต้องอยู่ระหว่าง −90 ถึง 90');
                    return;
                  }
                  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
                    setCoordError('ลองจิจูดต้องอยู่ระหว่าง −180 ถึง 180');
                    return;
                  }
                  onSelectLocation(lat, lon, `พิกัด ${lat.toFixed(2)}, ${lon.toFixed(2)}`);
                  onClose();
                }}
                className="btn btn-sm btn-primary w-full rounded-full"
              >
                ใช้พิกัดนี้
              </button>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
