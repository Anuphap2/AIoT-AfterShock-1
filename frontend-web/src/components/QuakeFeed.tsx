import {
  Check,
  ChevronDown,
  ChevronRight,
  MapPin,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CountryFlag, detectRegion } from '../lib/flags';
import { formatRelativeThaiTime, haversineKmClient } from '../lib/humanize';
import { useI18n } from '../lib/i18n';
import type { QuakesResponse, StoredQuake } from '../types';

interface QuakeFeedProps {
  data: QuakesResponse | null;
  loading: boolean;
  selectedId: string | null;
  userLat: number;
  userLon: number;
  newEventsCount?: number;
  onAckNewEvents?: () => void;
  onSelect: (q: StoredQuake) => void;
  onRetry?: () => void;
}

interface NominatimHit {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

type TimeWindowHours = 0 | 1 | 6 | 24;

const TIME_OPTIONS: Array<{ label: string; hours: TimeWindowHours }> = [
  { label: '7 วัน', hours: 0 },
  { label: '24 ชม.', hours: 24 },
  { label: '6 ชม.', hours: 6 },
  { label: '1 ชม.', hours: 1 },
];

function formatThaiClock(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const timeStr = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `${timeStr} น.`;
  const dateStr = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
  return `${dateStr} ${timeStr}`;
}

function magPillStyle(mag: number): string {
  if (mag >= 6.0) return 'bg-[#FF3B30]/15 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]';
  if (mag >= 5.0) return 'bg-[#FF9500]/16 text-[#B25000] dark:bg-[#FF9F0A]/22 dark:text-[#FFB340]';
  if (mag >= 4.0) return 'bg-[#FFCC00]/20 text-[#8A5A00] dark:bg-[#FFD60A]/18 dark:text-[#FFD60A]';
  return 'bg-[#34C759]/14 text-[#1E7E34] dark:bg-[#30D158]/18 dark:text-[#30D158]';
}

export function QuakeFeed({
  data,
  loading,
  selectedId,
  userLat,
  userLon,
  newEventsCount = 0,
  onAckNewEvents,
  onSelect,
  onRetry,
}: QuakeFeedProps) {
  const { t, lang, pick } = useI18n();
  const [filterOpen, setFilterOpen] = useState(false);
  const [minMag, setMinMag] = useState<number>(0);
  const [maxDistKm, setMaxDistKm] = useState<number>(0);
  const [timeHours, setTimeHours] = useState<TimeWindowHours>(0);

  // Spotlight place search (matches LocationManagerModal worldwide Nominatim search)
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeHits, setPlaceHits] = useState<NominatimHit[]>([]);
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [anchorPlace, setAnchorPlace] = useState<{ name: string; lat: number; lon: number } | null>(null);

  const counts = data?.cumulativeCounts24h;

  useEffect(() => {
    const trimmed = placeQuery.trim();
    if (!filterOpen || trimmed.length < 2) {
      setPlaceHits([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingPlace(true);
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=th,en&q=${encodeURIComponent(
          trimmed
        )}`;
        const resp = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
        if (resp.ok) {
          const json = (await resp.json()) as NominatimHit[];
          setPlaceHits(Array.isArray(json) ? json : []);
        }
      } catch {
        // ignore abort/network
      } finally {
        setSearchingPlace(false);
      }
    }, 360);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [placeQuery, filterOpen]);

  const activeFilterCount =
    (minMag > 0 ? 1 : 0) +
    (maxDistKm > 0 ? 1 : 0) +
    (timeHours > 0 ? 1 : 0) +
    (anchorPlace || placeQuery.trim().length > 0 ? 1 : 0);

  const resetFilters = () => {
    setMinMag(0);
    setMaxDistKm(0);
    setTimeHours(0);
    setPlaceQuery('');
    setPlaceHits([]);
    setAnchorPlace(null);
  };

  const refLat = anchorPlace?.lat ?? userLat;
  const refLon = anchorPlace?.lon ?? userLon;

  const filteredEvents = useMemo(() => {
    const list = data?.events ?? [];
    const nowMs = Date.now();
    const q = placeQuery.trim().toLowerCase();

    return list.filter((ev) => {
      if (minMag > 0 && ev.mag < minMag) return false;
      if (timeHours > 0 && nowMs - ev.timeMs > timeHours * 3600_000) return false;
      const dist = haversineKmClient(refLat, refLon, ev.lat, ev.lon);
      if (maxDistKm > 0 && dist > maxDistKm) return false;
      if (!anchorPlace && q) {
        const reg = detectRegion(ev.place, ev.lat, ev.lon);
        if (!ev.place.toLowerCase().includes(q) && !reg.countryTh.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [data?.events, minMag, maxDistKm, timeHours, placeQuery, anchorPlace, refLat, refLon]);

  return (
    <aside className="obs-panel flex flex-col h-full min-h-0 overflow-hidden">
      {/* Compact Header + Filter Trigger */}
      <div className="px-3.5 pt-3 pb-2.5 border-b border-base-300/70 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="font-bold text-[15.5px] tracking-[-0.02em] text-base-content leading-tight truncate">
              {t('latestQuakes')}
            </h2>
            {data && (
              <span className="font-data text-[11px] font-semibold px-2 py-0.5 rounded-full bg-base-200 text-secondary-ink shrink-0">
                {filteredEvents.length}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            className={`ios-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold border cursor-pointer shrink-0 ${
              filterOpen || activeFilterCount > 0
                ? 'bg-primary text-white border-primary'
                : 'bg-base-200/80 text-base-content border-base-300/70 hover:bg-base-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{t('filter')}</span>
            {activeFilterCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-white text-primary text-[10px] font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Comprehensive Spotlight + Slider Filter Panel */}
        {filterOpen && (
          <div className="ios-view-enter rounded-2xl bg-base-200/65 border border-base-300/60 p-3 space-y-3 text-xs">
            {/* Spotlight Search Bar (Same UX as Location Search) */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 h-9 px-3 rounded-xl bg-base-100 border border-base-300/70 focus-within:border-primary/50 focus-within:shadow-[0_0_0_3px_rgba(255,59,48,0.10)] transition-all">
                <Search className="w-3.5 h-3.5 text-secondary-ink shrink-0" />
                <input
                  type="text"
                  value={placeQuery}
                  onChange={(e) => {
                    setPlaceQuery(e.target.value);
                    if (anchorPlace) setAnchorPlace(null);
                  }}
                  placeholder={t('searchPlacePlaceholder')}
                  className="flex-1 min-w-0 bg-transparent border-0 text-xs text-base-content placeholder:text-secondary-ink/70"
                />
                {(placeQuery || anchorPlace) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlaceQuery('');
                      setPlaceHits([]);
                      setAnchorPlace(null);
                    }}
                    aria-label="ล้างการค้นหาพื้นที่"
                    className="w-4 h-4 rounded-full bg-base-content/12 flex items-center justify-center text-secondary-ink cursor-pointer shrink-0"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>

              {anchorPlace && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/12 text-primary text-[11px] font-semibold">
                  <MapPin className="w-3 h-3" />
                  <span>กรองรอบ: {anchorPlace.name}</span>
                </div>
              )}

              {searchingPlace && (
                <div className="text-[11px] text-secondary-ink px-1">กำลังค้นหา...</div>
              )}

              {!searchingPlace && placeHits.length > 0 && !anchorPlace && (
                <div className="rounded-xl bg-base-100 border border-base-300/60 divide-y divide-base-300/50 overflow-hidden">
                  {placeHits.map((hit) => {
                    const name = hit.display_name.split(',')[0].trim();
                    return (
                      <button
                        key={hit.place_id}
                        type="button"
                        onClick={() => {
                          setAnchorPlace({ name, lat: Number(hit.lat), lon: Number(hit.lon) });
                          setPlaceQuery(name);
                          setPlaceHits([]);
                          if (maxDistKm === 0) setMaxDistKm(1000);
                        }}
                        className="w-full text-left px-2.5 py-1.5 hover:bg-base-200/70 flex items-center gap-2 cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="truncate text-[11.5px] font-medium text-base-content">
                          {name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Magnitude Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-base-content">{t('minMag')}</span>
                <span className="font-data font-bold text-primary">
                  {minMag === 0 ? t('all') : `M ${minMag.toFixed(1)}+`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={6.5}
                step={0.5}
                value={minMag}
                onChange={(e) => setMinMag(Number(e.target.value))}
                aria-label="กรองขนาดขั้นต่ำ"
                className="range range-xs range-primary w-full cursor-pointer"
              />
            </div>

            {/* Distance Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-base-content">
                  {t('radiusAround')} {anchorPlace ? anchorPlace.name : t('you')}
                </span>
                <span className="font-data font-bold text-secondary">
                  {maxDistKm === 0 ? t('unlimited') : `≤ ${maxDistKm.toLocaleString()} km`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={5000}
                step={250}
                value={maxDistKm}
                onChange={(e) => setMaxDistKm(Number(e.target.value))}
                aria-label="กรองระยะห่างสูงสุด"
                className="range range-xs range-secondary w-full cursor-pointer"
              />
            </div>

            {/* Time Window Chips */}
            <div className="grid grid-cols-4 gap-1">
              {TIME_OPTIONS.map((opt) => (
                <button
                  key={opt.hours}
                  type="button"
                  onClick={() => setTimeHours(opt.hours)}
                  className={`ios-press py-1 rounded-xl text-[11px] font-semibold cursor-pointer ${
                    timeHours === opt.hours
                      ? 'bg-primary text-white'
                      : 'bg-base-100 text-secondary-ink hover:text-base-content'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="ios-press w-full py-1.5 rounded-xl bg-base-100 border border-base-300/70 text-[11px] font-semibold text-secondary-ink hover:text-base-content flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                {t('clearFilter')}
              </button>
            )}
          </div>
        )}

        {newEventsCount > 0 && onAckNewEvents && (
          <button
            type="button"
            onClick={onAckNewEvents}
            className="w-full py-1.5 px-3 rounded-xl bg-primary/12 text-primary text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-primary/18 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            เหตุใหม่ {newEventsCount} รายการ
          </button>
        )}
      </div>

      {/* Scrollable List */}
      <div className="overflow-y-auto flex-1 min-h-0 p-1.5 space-y-1">
        {loading && !data ? (
          <div className="p-2 space-y-2.5" aria-busy="true">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="flex items-center gap-2.5 p-2">
                <div className="w-12 h-8 rounded-full skeleton-shimmer shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 w-3/4 rounded skeleton-shimmer" />
                  <div className="h-2.5 w-1/2 rounded skeleton-shimmer" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="px-4 py-10 text-center space-y-2.5">
            <Radio className="w-6 h-6 text-secondary-ink mx-auto" />
            <p className="text-xs font-semibold text-base-content">
              {activeFilterCount > 0
                ? pick('ไม่พบเหตุที่ตรงกับตัวกรอง', 'No events match your filters', '没有符合筛选条件的地震')
                : pick('โหลดข้อมูลไม่ได้ · ลองใหม่', 'Unable to load events', '无法加载地震数据')}
            </p>
            {activeFilterCount > 0 ? (
              <button
                type="button"
                onClick={resetFilters}
                className="btn btn-xs btn-primary rounded-full px-4"
              >
                {t('clearFilter')}
              </button>
            ) : (
              onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="btn btn-xs btn-primary rounded-full px-4"
                >
                  {pick('ลองโหลดใหม่', 'Retry', '重新加载')}
                </button>
              )
            )}
          </div>
        ) : (
          filteredEvents.map((ev) => {
            const isSel = ev.id === selectedId;
            const distKm = Math.round(haversineKmClient(refLat, refLon, ev.lat, ev.lon));
            const region = detectRegion(ev.place, ev.lat, ev.lon);

            return (
              <button
                key={ev.id}
                type="button"
                aria-pressed={isSel}
                onClick={() => onSelect(ev)}
                className={`ios-press-sm w-full text-left px-2.5 py-2 rounded-2xl flex items-center gap-2.5 cursor-pointer ${
                  isSel
                    ? 'bg-primary/[0.10] ring-1 ring-primary/35'
                    : 'hover:bg-base-200/80'
                }`}
              >
                <div
                  className={`h-7 min-w-[48px] px-2 rounded-full font-data flex items-center justify-center shrink-0 tabular-nums text-xs font-bold leading-none ${magPillStyle(
                    ev.mag
                  )}`}
                >
                  M{ev.mag.toFixed(1)}
                </div>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <CountryFlag code={region.code} className="w-4 h-3" />
                    <span className="text-[12.5px] font-semibold truncate text-base-content">
                      {ev.place}
                    </span>
                    {isSel && (
                      <span className="px-1.5 py-0.5 rounded-full bg-primary text-white text-[9.5px] font-bold shrink-0">
                        {pick('เลือกอยู่', 'Selected', '已选')}
                      </span>
                    )}
                  </div>
                  <div className="text-[10.5px] text-secondary-ink tabular-nums flex items-center gap-1 truncate">
                    <span>{formatThaiClock(ev.timeMs)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{distKm.toLocaleString()} {pick('กม.', 'km', 'km')}</span>
                    <span className="hidden xl:inline text-secondary-ink/70">
                      ({formatRelativeThaiTime(ev.timeMs, Date.now(), lang)})
                    </span>
                  </div>
                </div>

                {isSel ? (
                  <span className="w-4 h-4 rounded-full bg-primary text-white flex items-center justify-center shrink-0">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-secondary-ink/40 shrink-0" />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Compact 24h Count */}
      {counts && (
        <details className="group border-t border-base-300/70 bg-base-200/40 shrink-0">
          <summary className="cursor-pointer select-none px-3.5 py-2 text-[10.5px] font-medium text-secondary-ink flex items-center justify-between gap-2 list-none hover:text-base-content">
            <span className="truncate">
              24 ชม.: {counts.m2Plus} ครั้ง (M4+: {counts.m4Plus})
            </span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-3.5 pb-2.5 pt-1 grid grid-cols-4 gap-1 text-center">
            {[
              { label: 'M2+', value: counts.m2Plus, cls: '' },
              { label: 'M3+', value: counts.m3Plus, cls: '' },
              { label: 'M4+', value: counts.m4Plus, cls: '' },
              { label: 'M5+', value: counts.m5Plus, cls: 'tone-critical-text' },
            ].map((cell) => (
              <div key={cell.label} className="bg-base-100 rounded-xl px-1 py-1 border border-base-300/60">
                <div className="text-[9.5px] text-secondary-ink">{cell.label}</div>
                <div className={`font-data font-bold text-xs tabular-nums ${cell.cls}`}>{cell.value}</div>
              </div>
            ))}
          </div>
        </details>
      )}
    </aside>
  );
}
