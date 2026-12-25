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
import type { LocalizedText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { placeName } from '../lib/places';
import { useDialog } from '../lib/useDialog';
import { parseCoordinate } from '../lib/validation';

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
  const { lang, pick } = useI18n();
  const dialogRef = useDialog(open, onClose);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NominatimItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searchError, setSearchError] = useState<LocalizedText | null>(null);

  const [savedPins, setSavedPins] = useState<SavedPin[]>(() => loadSavedPins());
  const [pinName, setPinName] = useState('');
  const [saveNotice, setSaveNotice] = useState<LocalizedText | null>(null);

  const [manualLat, setManualLat] = useState(String(userLat));
  const [manualLon, setManualLon] = useState(String(userLon));
  const [coordError, setCoordError] = useState<LocalizedText | null>(null);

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
      setSearched(false);
      setSearchError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=${lang === 'zh' ? 'zh,en' : lang === 'en' ? 'en' : 'th,en'}&q=${encodeURIComponent(
          trimmed
        )}`;
        const resp = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = (await resp.json()) as NominatimItem[];
        setResults(Array.isArray(data) ? data : []);
        setSearched(true);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError(['ค้นหาตำแหน่งไม่สำเร็จ ลองพิมพ์ใหม่อีกครั้ง', 'Search failed. Please try again.', '搜索失败，请重试。']);
        }
      } finally {
        setSearching(false);
      }
    }, 380);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, lang]);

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
    setSaveNotice([`บันทึกหมุด "${cleanName}" แล้ว`, `Saved "${cleanName}"`, `已保存“${cleanName}”`]);
  };

  const handleDeletePin = (id: string) => {
    const next = savedPins.filter((p) => p.id !== id);
    setSavedPins(next);
    persistSavedPins(next);
  };

  return (
    <div
      ref={dialogRef}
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
              <p className="text-xs text-secondary-ink truncate">
                {pick(`พื้นที่ที่เลือก · ${locationLabel}`, `Selected · ${locationLabel}`, `当前选择 · ${locationLabel}`)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={pick('ปิดหน้าต่างค้นหาสถานที่', 'Close location search', '关闭地点搜索')}
            className="btn btn-circle btn-ghost w-11 h-11 -mr-2 shrink-0"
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
            aria-label={pick('ค้นหาสถานที่', 'Search for a place', '搜索地点')}
            className="flex-1 min-w-0 h-full bg-transparent border-0 text-sm text-base-content placeholder:text-secondary-ink"
            autoFocus
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResults([]);
              }}
              aria-label={pick('ล้างคำค้นหา', 'Clear search', '清除搜索')}
              className="w-11 h-11 -mr-3.5 rounded-full hover:bg-base-content/10 flex items-center justify-center text-secondary-ink cursor-pointer shrink-0"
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
              {pick('กำลังค้นหา...', 'Searching...', '搜索中...')}
            </div>
          )}

          {searchError && (
            <p className="text-xs tone-critical-text px-2">{pick(...searchError)}</p>
          )}

          {!searching && !searchError && searched && results.length === 0 && (
            <p className="text-xs text-secondary-ink px-2">
              {pick('ไม่พบสถานที่นี้ ลองสะกดแบบอื่น', 'No match. Try another spelling.', '未找到该地点，请换个写法。')}
            </p>
          )}

          {!searching && results.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs font-semibold text-secondary-ink px-1">
                {pick('ผลการค้นหา (แตะเพื่อเลือก)', 'Results (tap to choose)', '搜索结果（点击选择）')}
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
                      <div className="text-xs text-secondary-ink line-clamp-1">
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
            <div className="flex items-center justify-between text-xs">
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
                className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-base-100 border border-base-300/70 focus:border-primary/50 text-xs text-base-content"
              />
              <button
                type="button"
                onClick={handleSaveCurrentPin}
                className="ios-press btn btn-primary rounded-xl h-11 px-3.5 text-xs shrink-0"
              >
                {pick('บันทึกหมุด', 'Save Pin', '保存地点')}
              </button>
            </div>
            {saveNotice && (
              <p className="text-xs font-semibold tone-safe-text">{pick(...saveNotice)}</p>
            )}
          </div>

          {/* Saved Pins List */}
          {savedPins.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-secondary-ink px-1">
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
                          <div className="text-xs font-bold text-base-content truncate">{placeName(pin.name, lang)}</div>
                          <div className="font-data text-xs text-secondary-ink tabular-nums">
                            {pin.lat.toFixed(4)}, {pin.lon.toFixed(4)}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePin(pin.id)}
                        aria-label={pick(`ลบหมุด ${pin.name}`, `Delete pin ${pin.name}`, `删除标记 ${pin.name}`)}
                        className="w-11 h-11 -my-1 -mr-2 rounded-full hover:bg-error/15 text-secondary-ink hover:text-error flex items-center justify-center cursor-pointer shrink-0"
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
              className="ios-press btn min-h-11 rounded-2xl bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-secondary border-0 text-xs"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              {pick('ตำแหน่งจริง (GPS)', 'My location (GPS)', '我的位置 (GPS)')}
            </button>
            <button
              type="button"
              onClick={onPickOnMap}
              className="ios-press btn min-h-11 rounded-2xl bg-base-200 hover:bg-base-300/70 border-0 text-xs"
            >
              <MapPin className="w-3.5 h-3.5 text-primary" />
              {pick('ปักบนแผนที่เอง', 'Pick on the map', '在地图上选择')}
            </button>
          </div>

          {/* Quick Cities ("พื้นที่ลัด") */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-secondary-ink px-1">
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
                  className="ios-press px-4 min-h-11 rounded-full bg-base-200/80 hover:bg-base-200 text-xs font-semibold text-base-content cursor-pointer"
                >
                  {placeName(c.name, lang)}
                </button>
              ))}
            </div>
          </div>

          {/* Collapsible Manual Coordinate Entry */}
          <details className="pt-2 border-t border-base-300/70 text-xs">
            <summary className="cursor-pointer select-none py-2.5 font-semibold text-secondary-ink hover:text-base-content">
              {pick('กรอกพิกัดเอง (ละติจูด / ลองจิจูด)', 'Enter coordinates (latitude / longitude)', '手动输入坐标（纬度 / 经度）')}
            </summary>
            <div className="mt-2.5 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-xs text-secondary-ink">{pick('ละติจูด (−90 ถึง 90)', 'Latitude (−90 to 90)', '纬度（−90 至 90）')}</span>
                  <input
                    type="number"
                    step="0.0001"
                    value={manualLat}
                    onChange={(e) => {
                      setManualLat(e.target.value);
                      setCoordError(null);
                    }}
                    className="input input-bordered h-11 font-data w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-secondary-ink">{pick('ลองจิจูด (−180 ถึง 180)', 'Longitude (−180 to 180)', '经度（−180 至 180）')}</span>
                  <input
                    type="number"
                    step="0.0001"
                    value={manualLon}
                    onChange={(e) => {
                      setManualLon(e.target.value);
                      setCoordError(null);
                    }}
                    className="input input-bordered h-11 font-data w-full"
                  />
                </label>
              </div>
              {coordError && (
                <p role="alert" className="text-xs font-medium tone-critical-text">
                  {pick(...coordError)}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  const lat = parseCoordinate(manualLat, 90);
                  const lon = parseCoordinate(manualLon, 180);
                  if (lat === null) {
                    setCoordError(['กรอกละติจูดระหว่าง −90 ถึง 90', 'Enter a latitude from −90 to 90', '请输入 −90 至 90 之间的纬度']);
                    return;
                  }
                  if (lon === null) {
                    setCoordError(['กรอกลองจิจูดระหว่าง −180 ถึง 180', 'Enter a longitude from −180 to 180', '请输入 −180 至 180 之间的经度']);
                    return;
                  }
                  onSelectLocation(lat, lon, `พิกัด ${lat.toFixed(2)}, ${lon.toFixed(2)}`);
                  onClose();
                }}
                className="btn min-h-11 btn-primary w-full rounded-full"
              >
                {pick('ใช้พิกัดนี้', 'Use these coordinates', '使用此坐标')}
              </button>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
