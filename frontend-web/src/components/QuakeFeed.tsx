import {
  Calendar,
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
import { useEffect, useState } from 'react';
import { CountryFlag, detectRegion } from '../lib/flags';
import { formatRelativeThaiTime, haversineKmClient } from '../lib/humanize';
import { useI18n } from '../lib/i18n';
import {
  countActiveSecondaryFilters,
  countTodayEvents,
  type DateFilterMode,
  type DepthFilter,
  type QuakeFilterState,
} from '../lib/quakeFilter';
import type { QuakesResponse, StoredQuake } from '../types';

interface QuakeFeedProps {
  data: QuakesResponse | null;
  filteredEvents: StoredQuake[];
  filter: QuakeFilterState;
  onChangeFilter: (next: QuakeFilterState) => void;
  onResetFilter: () => void;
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
  filteredEvents,
  filter,
  onChangeFilter,
  onResetFilter,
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

  // Spotlight place search (matches LocationManagerModal worldwide Nominatim search)
  const [placeHits, setPlaceHits] = useState<NominatimHit[]>([]);
  const [searchingPlace, setSearchingPlace] = useState(false);

  const counts = data?.cumulativeCounts24h;
  const totalEvents = data?.events.length ?? 0;
  const todayCount = countTodayEvents(data?.events ?? []);

  useEffect(() => {
    const trimmed = filter.placeQuery.trim();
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
  }, [filter.placeQuery, filterOpen]);

  const activeFilterCount = countActiveSecondaryFilters(filter);
  const refLat = filter.anchorPlace?.lat ?? userLat;
  const refLon = filter.anchorPlace?.lon ?? userLon;

  const setDateMode = (dateMode: DateFilterMode) => {
    onChangeFilter({ ...filter, dateMode });
  };

  const isCalendarActive = filter.dateMode === 'single' || filter.dateMode === 'range';

  return (
    <aside className="obs-panel flex flex-col h-full min-h-0 overflow-hidden">
      {/* Compact Header + Quick Scope Bar (Today / All / Calendar) + Filter Trigger */}
      <div className="px-3.5 pt-3 pb-2.5 border-b border-base-300/70 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="font-bold text-[15.5px] tracking-[-0.02em] text-base-content leading-tight truncate">
              {t('latestQuakes')}
            </h2>
            {data && (
              <span className="font-data text-[11px] font-semibold px-2 py-0.5 rounded-full bg-base-200 text-secondary-ink shrink-0">
                {filteredEvents.length}/{totalEvents}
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

        {/* Always-Visible 3-Way Scope Switcher (Syncs Map Pins + List!) */}
        <div className="ios-segmented w-full" role="group" aria-label="เลือกช่วงเหตุบนแผนที่และรายการ">
          <button
            type="button"
            data-active={filter.dateMode === 'today'}
            onClick={() => setDateMode('today')}
            className="ios-segmented-item flex-1 text-center text-[11px] py-1"
          >
            {pick(`วันนี้ (${todayCount})`, `Today (${todayCount})`, `今天 (${todayCount})`)}
          </button>
          <button
            type="button"
            data-active={filter.dateMode === 'all'}
            onClick={() => setDateMode('all')}
            className="ios-segmented-item flex-1 text-center text-[11px] py-1"
          >
            {pick(`ทุกจุด (${totalEvents})`, `All (${totalEvents})`, `全部 (${totalEvents})`)}
          </button>
          <button
            type="button"
            data-active={isCalendarActive}
            onClick={() => {
              if (!isCalendarActive) setDateMode('single');
              setFilterOpen(true);
            }}
            className="ios-segmented-item flex-1 text-center text-[11px] py-1 inline-flex items-center justify-center gap-1"
          >
            <Calendar className="w-3 h-3" />
            <span>{pick('ปฏิทิน', 'Calendar', '日历')}</span>
          </button>
        </div>

        {/* Comprehensive Calendar + Spotlight + Slider Filter Panel */}
        {filterOpen && (
          <div className="ios-view-enter border-t border-base-300/60 pt-2.5 space-y-3 text-xs">
            {/* Calendar & Date Range Picker */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-base-content inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-primary" />
                  {pick('วันที่เกิดแผ่นดินไหว (ซิงก์บนแผนที่)', 'Date Filter (Syncs Map)', '日期筛选（同步地图）')}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { key: 'today', label: pick('วันนี้', 'Today', '今天') },
                    { key: '24h', label: pick('24 ชม.', '24h', '24h') },
                    { key: 'single', label: pick('เจาะจงวัน', 'Date', '指定日') },
                    { key: 'range', label: pick('ช่วงวันที่', 'Range', '日期段') },
                  ] as Array<{ key: DateFilterMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setDateMode(opt.key)}
                    className={`ios-press py-1 rounded-xl text-[10.5px] font-semibold cursor-pointer ${
                      filter.dateMode === opt.key
                        ? 'bg-primary text-white'
                        : 'bg-base-200/80 text-secondary-ink hover:text-base-content'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {filter.dateMode === 'single' && (
                <label className="block space-y-1">
                  <span className="text-[10.5px] text-secondary-ink">
                    {pick('เลือกวันที่ต้องการดู', 'Select date', '选择日期')}
                  </span>
                  <input
                    type="date"
                    value={filter.singleDate}
                    onChange={(e) =>
                      onChangeFilter({ ...filter, dateMode: 'single', singleDate: e.target.value })
                    }
                    className="input input-xs input-bordered w-full h-9 rounded-xl font-data bg-base-100"
                  />
                </label>
              )}

              {filter.dateMode === 'range' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10.5px] text-secondary-ink">
                      {pick('ตั้งแต่', 'From', '开始日期')}
                    </span>
                    <input
                      type="date"
                      value={filter.rangeStart}
                      onChange={(e) =>
                        onChangeFilter({ ...filter, dateMode: 'range', rangeStart: e.target.value })
                      }
                      className="input input-xs input-bordered w-full h-9 rounded-xl font-data bg-base-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10.5px] text-secondary-ink">
                      {pick('ถึงวันที่', 'To', '结束日期')}
                    </span>
                    <input
                      type="date"
                      value={filter.rangeEnd}
                      onChange={(e) =>
                        onChangeFilter({ ...filter, dateMode: 'range', rangeEnd: e.target.value })
                      }
                      className="input input-xs input-bordered w-full h-9 rounded-xl font-data bg-base-100"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Spotlight Search Bar (Matches Location Search) */}
            <div className="space-y-1.5 border-t border-base-300/60 pt-2.5">
              <div className="flex items-center gap-2 h-9 px-3 rounded-xl bg-base-200/70 border border-base-300/70 focus-within:bg-base-100 focus-within:border-primary/50 transition-all">
                <Search className="w-3.5 h-3.5 text-secondary-ink shrink-0" />
                <input
                  type="text"
                  value={filter.placeQuery}
                  onChange={(e) =>
                    onChangeFilter({
                      ...filter,
                      placeQuery: e.target.value,
                      anchorPlace: null,
                    })
                  }
                  placeholder={t('searchPlacePlaceholder')}
                  className="flex-1 min-w-0 bg-transparent border-0 text-xs text-base-content placeholder:text-secondary-ink/70"
                />
                {(filter.placeQuery || filter.anchorPlace) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlaceHits([]);
                      onChangeFilter({ ...filter, placeQuery: '', anchorPlace: null });
                    }}
                    aria-label="ล้างการค้นหาพื้นที่"
                    className="w-4 h-4 rounded-full bg-base-content/12 flex items-center justify-center text-secondary-ink cursor-pointer shrink-0"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>

              {filter.anchorPlace && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/12 text-primary text-[11px] font-semibold">
                  <MapPin className="w-3 h-3" />
                  <span>
                    {pick('กรองรอบ:', 'Around:', '周边筛选:')} {filter.anchorPlace.name}
                  </span>
                </div>
              )}

              {searchingPlace && (
                <div className="text-[11px] text-secondary-ink px-1">{t('loading')}</div>
              )}

              {!searchingPlace && placeHits.length > 0 && !filter.anchorPlace && (
                <div className="rounded-xl bg-base-100 border border-base-300/60 divide-y divide-base-300/50 overflow-hidden">
                  {placeHits.map((hit) => {
                    const name = hit.display_name.split(',')[0].trim();
                    return (
                      <button
                        key={hit.place_id}
                        type="button"
                        onClick={() => {
                          setPlaceHits([]);
                          onChangeFilter({
                            ...filter,
                            anchorPlace: { name, lat: Number(hit.lat), lon: Number(hit.lon) },
                            placeQuery: name,
                            maxDistKm: filter.maxDistKm === 0 ? 1000 : filter.maxDistKm,
                          });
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
                  {filter.minMag === 0 ? t('all') : `M ${filter.minMag.toFixed(1)}+`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={6.5}
                step={0.5}
                value={filter.minMag}
                onChange={(e) => onChangeFilter({ ...filter, minMag: Number(e.target.value) })}
                aria-label="กรองขนาดขั้นต่ำ"
                className="range range-xs range-primary w-full cursor-pointer"
              />
            </div>

            {/* Distance Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-base-content">
                  {t('radiusAround')} {filter.anchorPlace ? filter.anchorPlace.name : t('you')}
                </span>
                <span className="font-data font-bold text-secondary">
                  {filter.maxDistKm === 0 ? t('unlimited') : `≤ ${filter.maxDistKm.toLocaleString()} km`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={5000}
                step={250}
                value={filter.maxDistKm}
                onChange={(e) => onChangeFilter({ ...filter, maxDistKm: Number(e.target.value) })}
                aria-label="กรองระยะห่างสูงสุด"
                className="range range-xs range-secondary w-full cursor-pointer"
              />
            </div>

            {/* Depth Filter Chips */}
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-base-content">
                {pick('ความลึกศูนย์กลาง', 'Focal Depth', '震源深度')}
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { key: 'all', label: t('all') },
                    { key: 'shallow', label: pick('ตื้น ≤70', '≤70 km', '浅源') },
                    { key: 'medium', label: pick('กลาง', '70–300', '中源') },
                    { key: 'deep', label: pick('ลึก >300', '>300 km', '深源') },
                  ] as Array<{ key: DepthFilter; label: string }>
                ).map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => onChangeFilter({ ...filter, depthFilter: d.key })}
                    className={`ios-press py-1 rounded-xl text-[10.5px] font-semibold cursor-pointer ${
                      filter.depthFilter === d.key
                        ? 'bg-primary text-white'
                        : 'bg-base-200/80 text-secondary-ink hover:text-base-content'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            {(activeFilterCount > 0 || filter.dateMode !== 'today') && (
              <button
                type="button"
                onClick={onResetFilter}
                className="ios-press w-full py-1.5 rounded-xl bg-base-200/80 border border-base-300/70 text-[11px] font-semibold text-secondary-ink hover:text-base-content flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                {pick('กลับค่าเริ่มต้น (วันนี้ล่าสุด)', 'Reset to Today Only', '重置为仅看今天')}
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
            {pick(`เหตุใหม่ ${newEventsCount} รายการ`, `${newEventsCount} new events`, `${newEventsCount} 条新地震`)}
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
              {totalEvents === 0
                ? pick('โหลดข้อมูลไม่ได้ · ลองใหม่', 'Unable to load events', '无法加载地震数据')
                : filter.dateMode === 'today' && activeFilterCount === 0
                  ? pick('วันนี้ยังไม่มีเหตุแผ่นดินไหวใหม่', 'No earthquakes recorded today yet', '今天暂无新发地震')
                  : pick('ไม่พบเหตุที่ตรงกับตัวกรอง', 'No events match your filters', '没有符合筛选条件的地震')}
            </p>
            {totalEvents > 0 ? (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeFilter({ ...filter, dateMode: 'all', minMag: 0, maxDistKm: 0, depthFilter: 'all', placeQuery: '', anchorPlace: null })}
                  className="btn btn-xs btn-primary rounded-full px-3.5"
                >
                  {pick(`ดูทุกจุด (${totalEvents} เหตุ)`, `View All (${totalEvents})`, `查看全部 (${totalEvents})`)}
                </button>
                {filter.dateMode === 'today' && (
                  <button
                    type="button"
                    onClick={() => setDateMode('24h')}
                    className="btn btn-xs btn-ghost border border-base-300 rounded-full px-3"
                  >
                    {pick('ดู 24 ชม. ล่าสุด', 'Last 24h', '最近 24 小时')}
                  </button>
                )}
              </div>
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
                  <Check className="w-4 h-4 text-primary shrink-0" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-secondary-ink/50 shrink-0" />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Collapsible 24h Stats Footer */}
      {counts && (
        <details className="group border-t border-base-300/70 bg-base-200/40 shrink-0">
          <summary className="cursor-pointer select-none px-3.5 py-2 text-[11px] font-medium text-secondary-ink hover:text-base-content flex items-center justify-between list-none">
            <span>
              {pick(
                `24 ชม. ล่าสุด ${counts.m2Plus} ครั้ง (ขนาด 4+ มี ${counts.m4Plus} ครั้ง)`,
                `Last 24h: ${counts.m2Plus} quakes (${counts.m4Plus} M4+)`,
                `近 24 小时共 ${counts.m2Plus} 次 (M4+ 共 ${counts.m4Plus} 次)`
              )}
            </span>
            <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-3.5 pb-2.5 grid grid-cols-4 gap-1.5 text-center font-data text-[11px]">
            <div className="rounded-xl bg-base-100/80 py-1.5">
              <div className="text-[10px] text-secondary-ink">M2+</div>
              <div className="font-bold">{counts.m2Plus}</div>
            </div>
            <div className="rounded-xl bg-base-100/80 py-1.5">
              <div className="text-[10px] text-secondary-ink">M3+</div>
              <div className="font-bold">{counts.m3Plus}</div>
            </div>
            <div className="rounded-xl bg-base-100/80 py-1.5">
              <div className="text-[10px] text-secondary-ink">M4+</div>
              <div className="font-bold text-primary">{counts.m4Plus}</div>
            </div>
            <div className="rounded-xl bg-base-100/80 py-1.5">
              <div className="text-[10px] text-secondary-ink">M5+</div>
              <div className="font-bold text-warning">{counts.m5Plus}</div>
            </div>
          </div>
        </details>
      )}
    </aside>
  );
}
