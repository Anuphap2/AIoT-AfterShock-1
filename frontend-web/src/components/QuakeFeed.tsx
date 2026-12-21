import {
  Check,
  ChevronDown,
  ChevronRight,
  Radio,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { CountryFlag, detectRegion } from '../lib/flags';
import { formatRelativeThaiTime, haversineKmClient } from '../lib/humanize';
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
  const [filterOpen, setFilterOpen] = useState(false);
  const [minMag, setMinMag] = useState<number>(0); // 0 = all current events
  const [maxDistKm, setMaxDistKm] = useState<number>(0); // 0 = unlimited
  const [timeHours, setTimeHours] = useState<TimeWindowHours>(0); // 0 = all 7d
  const [countryCode, setCountryCode] = useState<string>('ALL');
  const [searchText, setSearchText] = useState('');

  const counts = data?.cumulativeCounts24h;

  const activeFilterCount =
    (minMag > 0 ? 1 : 0) +
    (maxDistKm > 0 ? 1 : 0) +
    (timeHours > 0 ? 1 : 0) +
    (countryCode !== 'ALL' ? 1 : 0) +
    (searchText.trim().length > 0 ? 1 : 0);

  const resetFilters = () => {
    setMinMag(0);
    setMaxDistKm(0);
    setTimeHours(0);
    setCountryCode('ALL');
    setSearchText('');
  };

  // Build available country chips dynamically from loaded events
  const availableCountries = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of data?.events ?? []) {
      const reg = detectRegion(ev.place, ev.lat, ev.lon);
      if (!map.has(reg.code)) map.set(reg.code, reg.countryTh);
    }
    return Array.from(map.entries()).map(([code, countryTh]) => ({ code, countryTh }));
  }, [data?.events]);

  const filteredEvents = useMemo(() => {
    const list = data?.events ?? [];
    const nowMs = Date.now();
    const q = searchText.trim().toLowerCase();

    return list.filter((ev) => {
      if (minMag > 0 && ev.mag < minMag) return false;
      if (timeHours > 0 && nowMs - ev.timeMs > timeHours * 3600_000) return false;
      if (maxDistKm > 0) {
        const dist = haversineKmClient(userLat, userLon, ev.lat, ev.lon);
        if (dist > maxDistKm) return false;
      }
      const reg = detectRegion(ev.place, ev.lat, ev.lon);
      if (countryCode !== 'ALL' && reg.code !== countryCode) return false;
      if (q && !ev.place.toLowerCase().includes(q) && !reg.countryTh.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [data?.events, minMag, maxDistKm, timeHours, countryCode, searchText, userLat, userLon]);

  return (
    <aside className="obs-panel flex flex-col h-full min-h-0 overflow-hidden">
      {/* Compact Header + Filter Trigger */}
      <div className="px-3.5 pt-3 pb-2.5 border-b border-base-300/70 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="font-bold text-[15.5px] tracking-[-0.02em] text-base-content leading-tight truncate">
              แผ่นดินไหวล่าสุด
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
            <span>ตัวกรอง</span>
            {activeFilterCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-white text-primary text-[10px] font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Comprehensive Slider & Chip Filter Panel */}
        {filterOpen && (
          <div className="ios-view-enter rounded-2xl bg-base-200/65 border border-base-300/60 p-3 space-y-3 text-xs">
            {/* Search by place */}
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="ค้นหาชื่อพื้นที่หรือประเทศ..."
              className="input input-xs input-bordered w-full rounded-xl h-8 text-xs"
            />

            {/* Magnitude Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-base-content">ขนาดแผ่นดินไหว</span>
                <span className="font-data font-bold text-primary">
                  {minMag === 0 ? 'ทั้งหมด (ปัจจุบัน)' : `M ${minMag.toFixed(1)} ขึ้นไป`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={6.5}
                step={0.5}
                value={minMag}
                onChange={(e) => setMinMag(Number(e.target.value))}
                aria-label="กรองขนาดแผ่นดินไหวขั้นต่ำ"
                className="range range-xs range-primary w-full cursor-pointer"
              />
              <div className="flex justify-between text-[9.5px] font-data text-secondary-ink">
                <span>ทั้งหมด</span>
                <span>M3</span>
                <span>M4.5</span>
                <span>M6.5+</span>
              </div>
            </div>

            {/* Distance Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-base-content">ระยะห่างจากคุณ</span>
                <span className="font-data font-bold text-secondary">
                  {maxDistKm === 0 ? 'ไม่จำกัดระยะ' : `ไม่เกิน ${maxDistKm.toLocaleString()} กม.`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={5000}
                step={250}
                value={maxDistKm}
                onChange={(e) => setMaxDistKm(Number(e.target.value))}
                aria-label="กรองระยะห่างสูงสุดจากตำแหน่งของคุณ"
                className="range range-xs range-secondary w-full cursor-pointer"
              />
              <div className="flex justify-between text-[9.5px] font-data text-secondary-ink">
                <span>ทั้งหมด</span>
                <span>1,000</span>
                <span>2,500</span>
                <span>5,000 กม.</span>
              </div>
            </div>

            {/* Time Window Chips */}
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-base-content">ช่วงเวลา</div>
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
            </div>

            {/* Country Filter Chips */}
            {availableCountries.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-base-content">ประเทศ / พื้นที่</div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setCountryCode('ALL')}
                    className={`ios-press px-2 py-0.5 rounded-full text-[10.5px] font-semibold cursor-pointer ${
                      countryCode === 'ALL'
                        ? 'bg-primary text-white'
                        : 'bg-base-100 text-secondary-ink'
                    }`}
                  >
                    ทั้งหมด
                  </button>
                  {availableCountries.map((c) => (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => setCountryCode(c.code)}
                      className={`ios-press inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold cursor-pointer ${
                        countryCode === c.code
                          ? 'bg-primary text-white'
                          : 'bg-base-100 text-secondary-ink hover:text-base-content'
                      }`}
                    >
                      <CountryFlag code={c.code} className="w-3.5 h-2.5" />
                      <span>{c.countryTh}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="ios-press w-full py-1.5 rounded-xl bg-base-100 border border-base-300/70 text-[11px] font-semibold text-secondary-ink hover:text-base-content flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                ล้างตัวกรองทั้งหมด (กลับดูเหตุการณ์ปัจจุบัน)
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
            มีเหตุใหม่ {newEventsCount} รายการ
          </button>
        )}
      </div>

      {/* Internal Scrollable iOS Grouped List */}
      <div className="overflow-y-auto thin-scroll flex-1 min-h-0 p-1.5 space-y-1">
        {loading && !data ? (
          <div className="p-2 space-y-2.5" aria-busy="true" aria-label="กำลังโหลดรายการแผ่นดินไหว">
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
          <div className="px-4 py-10 text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-base-200 text-secondary-ink mx-auto flex items-center justify-center">
              <Radio className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-base-content">
                {activeFilterCount > 0 ? 'ไม่พบเหตุที่ตรงตัวกรอง' : 'ยังไม่พบข้อมูล'}
              </p>
              <p className="text-xs text-secondary-ink">
                {activeFilterCount > 0
                  ? 'ลองเลื่อนลดเกณฑ์ขนาดหรือเพิ่มระยะทางดูครับ'
                  : 'แตะลองใหม่เพื่อดึงข้อมูลล่าสุด'}
              </p>
            </div>
            {activeFilterCount > 0 ? (
              <button
                type="button"
                onClick={resetFilters}
                className="btn btn-sm btn-primary rounded-full px-5"
              >
                ล้างตัวกรอง
              </button>
            ) : (
              onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="btn btn-sm btn-primary rounded-full px-5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  ลองใหม่
                </button>
              )
            )}
          </div>
        ) : (
          filteredEvents.map((ev) => {
            const isSel = ev.id === selectedId;
            const distKm = Math.round(haversineKmClient(userLat, userLon, ev.lat, ev.lon));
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
                {/* Clean Single-Line Magnitude Pill */}
                <div
                  className={`h-7 min-w-[48px] px-2 rounded-full font-data flex items-center justify-center shrink-0 tabular-nums text-xs font-bold leading-none ${magPillStyle(
                    ev.mag
                  )}`}
                >
                  M{ev.mag.toFixed(1)}
                </div>

                {/* Flag + Place + Meta */}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <CountryFlag code={region.code} className="w-4 h-3" />
                    <span className="text-[12.5px] font-semibold truncate text-base-content">
                      {ev.place}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-secondary-ink tabular-nums flex items-center gap-1 truncate">
                    <span>{formatThaiClock(ev.timeMs)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{distKm.toLocaleString()} กม.</span>
                    <span className="hidden xl:inline text-secondary-ink/70">
                      ({formatRelativeThaiTime(ev.timeMs)})
                    </span>
                  </div>
                </div>

                {isSel ? (
                  <span className="w-4 h-4 rounded-full bg-primary text-white flex items-center justify-center shrink-0">
                    <Check className="w-2.5 h-2.5 stroke-[3]" aria-label="เลือกอยู่" />
                  </span>
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-secondary-ink/40 shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Compact 24h Cumulative Disclosure */}
      {counts && (
        <details className="group border-t border-base-300/70 bg-base-200/40 shrink-0">
          <summary className="cursor-pointer select-none px-3.5 py-2 text-[10.5px] font-medium text-secondary-ink flex items-center justify-between gap-2 list-none hover:text-base-content">
            <span className="truncate">
              วันนี้ไหวแล้ว {counts.m2Plus} ครั้ง (ขนาด 4+ มี {counts.m4Plus} ครั้ง)
            </span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-3.5 pb-2.5 pt-1 space-y-1.5">
            <p className="text-[10px] text-secondary-ink">
              ยอดสะสมรวมขนาดใหญ่ไว้ในเกณฑ์ต่ำกว่าแล้ว (ห้ามบวกกัน · Mc ≈ {data?.mcEstimated.toFixed(1) ?? '4.5'})
            </p>
            <div className="grid grid-cols-4 gap-1 text-center">
              {[
                { label: 'M ≥ 2', value: counts.m2Plus, cls: '' },
                { label: 'M ≥ 3', value: counts.m3Plus, cls: '' },
                { label: 'M ≥ 4', value: counts.m4Plus, cls: '' },
                { label: 'M ≥ 5', value: counts.m5Plus, cls: 'tone-critical-text' },
              ].map((cell) => (
                <div key={cell.label} className="bg-base-100 rounded-xl px-1 py-1 border border-base-300/60">
                  <div className="text-[9.5px] text-secondary-ink">{cell.label}</div>
                  <div className={`font-data font-bold text-xs tabular-nums ${cell.cls}`}>{cell.value}</div>
                </div>
              ))}
            </div>
          </div>
        </details>
      )}
    </aside>
  );
}
