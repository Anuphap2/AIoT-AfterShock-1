import { ChevronLeft, ChevronRight, Clock, Minus, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { formatLocalDateInput, formatLocalTimeInput, type QuakeFilterState } from '../lib/quakeFilter';
import type { StoredQuake } from '../types';

interface SeismicCalendarPickerProps {
  events: StoredQuake[];
  filter: QuakeFilterState;
  onChangeFilter: (next: QuakeFilterState) => void;
}

function addDays(base: Date, delta: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + delta);
  return d;
}

function normalizeTimeInput(raw: string, fallback: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 0) return fallback;
  let hh = 0;
  let mm = 0;
  if (digits.length <= 2) {
    hh = Number(digits);
    mm = 0;
  } else if (digits.length === 3) {
    hh = Number(digits.slice(0, 1));
    mm = Number(digits.slice(1, 3));
  } else {
    hh = Number(digits.slice(0, 2));
    mm = Number(digits.slice(2, 4));
  }
  hh = Math.min(23, Math.max(0, Number.isFinite(hh) ? hh : 0));
  mm = Math.min(59, Math.max(0, Number.isFinite(mm) ? mm : 0));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function stepTimeMinutes(hhmm: string, deltaMin: number): string {
  const parts = hhmm.split(':').map(Number);
  const base = (parts[0] || 0) * 60 + (parts[1] || 0);
  const next = Math.min(1439, Math.max(0, base + deltaMin));
  const h = Math.floor(next / 60);
  const m = next % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function SeismicCalendarPicker({
  events,
  filter,
  onChangeFilter,
}: SeismicCalendarPickerProps) {
  const { lang, pick } = useI18n();
  const today = useMemo(() => new Date(), []);
  const todayStr = useMemo(() => formatLocalDateInput(today), [today]);
  const [startDraft, setStartDraft] = useState(filter.timeStart);
  const [endDraft, setEndDraft] = useState(filter.timeEnd);

  useEffect(() => {
    setStartDraft(filter.timeStart);
    setEndDraft(filter.timeEnd);
  }, [filter.timeStart, filter.timeEnd]);

  const initialAnchor = useMemo(() => {
    const src = filter.dateMode === 'range' ? filter.rangeEnd : filter.singleDate;
    const parts = src.split('-').map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      return new Date(parts[0], parts[1] - 1, 1);
    }
    return new Date(today.getFullYear(), today.getMonth(), 1);
  }, [today]);

  const [viewMonth, setViewMonth] = useState<Date>(initialAnchor);
  const [rangeStartPick, setRangeStartPick] = useState<string | null>(null);

  // Map YYYY-MM-DD -> { count, maxMag } so users immediately see which dates have earthquakes!
  const dayStats = useMemo(() => {
    const map = new Map<string, { count: number; maxMag: number }>();
    for (const ev of events) {
      const key = formatLocalDateInput(new Date(ev.timeMs));
      const cur = map.get(key);
      if (!cur) {
        map.set(key, { count: 1, maxMag: ev.mag });
      } else {
        cur.count += 1;
        if (ev.mag > cur.maxMag) cur.maxMag = ev.mag;
      }
    }
    return map;
  }, [events]);

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstDayOfWeek = new Date(year, month, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const monthLabel = useMemo(() => {
    const locale = lang === 'en' ? 'en-US' : lang === 'zh' ? 'zh-CN' : 'th-TH';
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(viewMonth);
  }, [viewMonth, lang]);

  const weekdays =
    lang === 'en'
      ? ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
      : lang === 'zh'
        ? ['日', '一', '二', '三', '四', '五', '六']
        : ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

  // Determine highlighted start & end for visual rendering
  let selStart = '';
  let selEnd = '';
  if (rangeStartPick) {
    selStart = rangeStartPick;
    selEnd = rangeStartPick;
  } else if (filter.dateMode === 'today') {
    selStart = todayStr;
    selEnd = todayStr;
  } else if (filter.dateMode === 'single') {
    selStart = filter.singleDate;
    selEnd = filter.singleDate;
  } else if (filter.dateMode === 'range') {
    selStart = filter.rangeStart <= filter.rangeEnd ? filter.rangeStart : filter.rangeEnd;
    selEnd = filter.rangeStart <= filter.rangeEnd ? filter.rangeEnd : filter.rangeStart;
  }

  /**
   * Effortless 1-Tap / 2-Tap Calendar Interaction:
   * - Tap 1st date: filters immediately to that exact day (singleDate)
   * - Tap 2nd different date: expands cleanly into a date range (start..end)!
   * - Tap a 3rd date: starts fresh on that single day
   */
  const handleDayTap = (dateStr: string) => {
    if (!rangeStartPick) {
      // First tap -> immediately show that single day, and remember it as potential range start
      setRangeStartPick(dateStr);
      onChangeFilter({
        ...filter,
        dateMode: dateStr === todayStr ? 'today' : 'single',
        singleDate: dateStr,
      });
      return;
    }

    if (rangeStartPick === dateStr) {
      // Tapping same day again locks single day and clears pending range
      setRangeStartPick(null);
      onChangeFilter({
        ...filter,
        dateMode: dateStr === todayStr ? 'today' : 'single',
        singleDate: dateStr,
      });
      return;
    }

    // Second tap on another day -> immediately set clean inclusive range!
    const [start, end] = rangeStartPick < dateStr ? [rangeStartPick, dateStr] : [dateStr, rangeStartPick];
    setRangeStartPick(null);
    onChangeFilter({
      ...filter,
      dateMode: 'range',
      rangeStart: start,
      rangeEnd: end,
    });
  };

  const applyQuickPreset = (daysBack: number | 'today' | 'yesterday') => {
    setRangeStartPick(null);
    setViewMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    if (daysBack === 'today') {
      onChangeFilter({ ...filter, dateMode: 'today', singleDate: todayStr });
      return;
    }
    if (daysBack === 'yesterday') {
      const yStr = formatLocalDateInput(addDays(today, -1));
      onChangeFilter({ ...filter, dateMode: 'single', singleDate: yStr });
      return;
    }
    const startStr = formatLocalDateInput(addDays(today, -(daysBack - 1)));
    onChangeFilter({
      ...filter,
      dateMode: 'range',
      rangeStart: startStr,
      rangeEnd: todayStr,
    });
  };

  const cells: Array<{ key: string; day: number | null; dateStr: string }> = [];
  for (let i = 0; i < firstDayOfWeek; i++) {
    cells.push({ key: `blank-${i}`, day: null, dateStr: '' });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ key: dateStr, day: d, dateStr });
  }

  return (
    <div className="space-y-2">
      {/* 1-Tap Quick Date Presets */}
      <div className="grid grid-cols-4 gap-1">
        <button
          type="button"
          onClick={() => applyQuickPreset('today')}
          className={`ios-press min-h-11 rounded-xl text-xs font-semibold cursor-pointer ${
            filter.dateMode === 'today'
              ? 'bg-brand text-white'
              : 'bg-base-200/80 text-secondary-ink hover:text-base-content'
          }`}
        >
          {pick('วันนี้', 'Today', '今天')}
        </button>
        <button
          type="button"
          onClick={() => applyQuickPreset('yesterday')}
          className={`ios-press min-h-11 rounded-xl text-xs font-semibold cursor-pointer ${
            filter.dateMode === 'single' && filter.singleDate === formatLocalDateInput(addDays(today, -1))
              ? 'bg-brand text-white'
              : 'bg-base-200/80 text-secondary-ink hover:text-base-content'
          }`}
        >
          {pick('เมื่อวาน', 'Yesterday', '昨天')}
        </button>
        <button
          type="button"
          onClick={() => applyQuickPreset(3)}
          className={`ios-press min-h-11 rounded-xl text-xs font-semibold cursor-pointer ${
            filter.dateMode === 'range' &&
            filter.rangeStart === formatLocalDateInput(addDays(today, -2)) &&
            filter.rangeEnd === todayStr
              ? 'bg-brand text-white'
              : 'bg-base-200/80 text-secondary-ink hover:text-base-content'
          }`}
        >
          {pick('3 วัน', '3 Days', '近3天')}
        </button>
        <button
          type="button"
          onClick={() => applyQuickPreset(7)}
          className={`ios-press min-h-11 rounded-xl text-xs font-semibold cursor-pointer ${
            filter.dateMode === 'range' &&
            filter.rangeStart === formatLocalDateInput(addDays(today, -6)) &&
            filter.rangeEnd === todayStr
              ? 'bg-brand text-white'
              : 'bg-base-200/80 text-secondary-ink hover:text-base-content'
          }`}
        >
          {pick('7 วัน', '7 Days', '近7天')}
        </button>
      </div>

      {/* Inline iOS Calendar Grid (No clunky native browser popup!) */}
      <div className="rounded-2xl bg-base-200/55 border border-base-300/60 p-2.5 space-y-2">
        {/* Month Navigation */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label={pick('เดือนก่อนหน้า', 'Previous month', '上个月')}
            onClick={() => setViewMonth(new Date(year, month - 1, 1))}
            className="w-11 h-11 rounded-full hover:bg-base-300/60 flex items-center justify-center text-base-content cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-bold text-base-content">{monthLabel}</span>
          <button
            type="button"
            aria-label={pick('เดือนถัดไป', 'Next month', '下个月')}
            onClick={() => setViewMonth(new Date(year, month + 1, 1))}
            className="w-11 h-11 rounded-full hover:bg-base-300/60 flex items-center justify-center text-base-content cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Weekday Labels */}
        <div className="grid grid-cols-7 text-center text-xs font-semibold text-secondary-ink">
          {weekdays.map((w) => (
            <div key={w} className="py-0.5">
              {w}
            </div>
          ))}
        </div>

        {/* Days Grid with Seismic Activity Dots */}
        <div className="grid grid-cols-7 gap-y-1 text-center">
          {cells.map((cell) => {
            if (cell.day === null) {
              return <div key={cell.key} />;
            }
            const stat = dayStats.get(cell.dateStr);
            const isStart = selStart === cell.dateStr;
            const isEnd = selEnd === cell.dateStr;
            const isSelected = isStart || isEnd;
            const isInRange =
              selStart !== '' && selEnd !== '' && cell.dateStr > selStart && cell.dateStr < selEnd;
            const isToday = cell.dateStr === todayStr;

            const dotColor = !stat
              ? ''
              : stat.maxMag >= 5.0
                ? 'bg-[#FF3B30]'
                : stat.maxMag >= 4.0
                  ? 'bg-[#FF9500]'
                  : 'bg-[#34C759]';

            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => handleDayTap(cell.dateStr)}
                title={
                  stat
                    ? `${cell.dateStr}: ${stat.count} ${pick('เหตุ', 'events', '次')} (max M${stat.maxMag.toFixed(1)})`
                    : cell.dateStr
                }
                className={`relative h-11 flex flex-col items-center justify-center text-xs font-data transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-brand text-white font-bold rounded-full shadow-sm'
                    : isInRange
                      ? 'bg-brand/15 text-base-content font-semibold rounded-none'
                      : isToday
                        ? 'ring-1 ring-[#FF2D20]/60 text-primary font-bold rounded-full hover:bg-base-300/60'
                        : stat
                          ? 'text-base-content font-semibold rounded-full hover:bg-base-300/70'
                          : 'text-secondary-ink/55 rounded-full hover:bg-base-300/40'
                }`}
              >
                <span className="leading-none">{cell.day}</span>
                {stat && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                      isSelected ? 'bg-white' : dotColor
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Helpful 1-line Hint */}
        <div className="flex items-center justify-between text-xs text-secondary-ink pt-1 border-t border-base-300/50">
          <span>
            {rangeStartPick
              ? pick('แตะอีกวันเพื่อเลือกช่วงวันที่', 'Tap another day for a range', '再点一天可选择日期范围')
              : pick('แตะ 1 ครั้งดูวันเดียว · แตะ 2 วันดูช่วง', 'Tap 1 day or 2 days for range', '点1次看单日 · 点2天选范围')}
          </span>
          <span className="inline-flex items-center gap-1 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF3B30]" />
            {pick('มีเหตุ', 'Quakes', '有震情')}
          </span>
        </div>
      </div>

      {/* Time-of-Day Range Picker (Easy 24h Typeable Inputs + ±30m Steppers + Current Time Default) */}
      <div className="rounded-2xl bg-base-200/55 border border-base-300/60 p-2.5 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-base-content inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-primary" />
            {pick('ช่วงเวลา (24 ชม.)', 'Time Range (24h)', '时间段 (24小时制)')}
          </span>
          <button
            type="button"
            onClick={() => {
              const nowStr = formatLocalTimeInput(new Date());
              onChangeFilter({ ...filter, timeStart: '00:00', timeEnd: nowStr });
            }}
            className="text-xs font-semibold text-primary hover:underline cursor-pointer"
          >
            {pick('ถึงตอนนี้', 'Up to Now', '截至现在')}
          </button>
        </div>

        {/* 1-Tap Time Slot Chips */}
        <div className="grid grid-cols-5 gap-1">
          {[
            { label: pick('ทั้งวัน', 'All', '全天'), s: '00:00', e: '23:59' },
            { label: pick('ดึก', '00–06', '凌晨'), s: '00:00', e: '06:00' },
            { label: pick('เช้า', '06–12', '上午'), s: '06:00', e: '12:00' },
            { label: pick('บ่าย', '12–18', '下午'), s: '12:00', e: '18:00' },
            { label: pick('ค่ำ', '18–24', '晚上'), s: '18:00', e: '23:59' },
          ].map((slot) => {
            const active = filter.timeStart === slot.s && filter.timeEnd === slot.e;
            return (
              <button
                key={slot.s + slot.e}
                type="button"
                onClick={() => onChangeFilter({ ...filter, timeStart: slot.s, timeEnd: slot.e })}
                className={`ios-press min-h-11 rounded-xl text-xs font-semibold cursor-pointer ${
                  active
                    ? 'bg-brand text-white'
                    : 'bg-base-100/80 text-secondary-ink hover:text-base-content'
                }`}
              >
                {slot.label}
              </button>
            );
          })}
        </div>

        {/* Clean 24-Hour Typeable Inputs + Quick ±30m Buttons (Zero clunky AM/PM popup!) */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
          {/* Start Time */}
          <div className="flex items-center h-11 rounded-xl bg-base-100 border border-base-300/80 overflow-hidden focus-within:border-primary/60">
            <button
              type="button"
              aria-label={pick('ลดเวลาเริ่ม 30 นาที', 'Start 30 minutes earlier', '开始时间提前 30 分钟')}
              onClick={() =>
                onChangeFilter({ ...filter, timeStart: stepTimeMinutes(filter.timeStart, -30) })
              }
              className="w-9 h-full flex items-center justify-center text-secondary-ink hover:bg-base-200 cursor-pointer shrink-0"
            >
              <Minus className="w-3 h-3" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              maxLength={5}
              aria-label={pick('เวลาเริ่มต้น (24 ชม.)', 'Start time (24-hour)', '开始时间（24 小时制）')}
              placeholder="00:00"
              value={startDraft}
              onChange={(e) => setStartDraft(e.target.value)}
              onBlur={() => {
                const norm = normalizeTimeInput(startDraft, '00:00');
                setStartDraft(norm);
                onChangeFilter({ ...filter, timeStart: norm });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const norm = normalizeTimeInput(startDraft, '00:00');
                  setStartDraft(norm);
                  onChangeFilter({ ...filter, timeStart: norm });
                }
              }}
              className="flex-1 min-w-0 h-full bg-transparent text-center font-data text-xs font-bold text-base-content focus:outline-none tabular-nums"
            />
            <button
              type="button"
              aria-label={pick('เพิ่มเวลาเริ่ม 30 นาที', 'Start 30 minutes later', '开始时间推后 30 分钟')}
              onClick={() =>
                onChangeFilter({ ...filter, timeStart: stepTimeMinutes(filter.timeStart, 30) })
              }
              className="w-9 h-full flex items-center justify-center text-secondary-ink hover:bg-base-200 cursor-pointer shrink-0"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <span className="text-xs font-bold text-secondary-ink">–</span>

          {/* End Time */}
          <div className="flex items-center h-11 rounded-xl bg-base-100 border border-base-300/80 overflow-hidden focus-within:border-primary/60">
            <button
              type="button"
              aria-label={pick('ลดเวลาสิ้นสุด 30 นาที', 'End 30 minutes earlier', '结束时间提前 30 分钟')}
              onClick={() =>
                onChangeFilter({ ...filter, timeEnd: stepTimeMinutes(filter.timeEnd, -30) })
              }
              className="w-9 h-full flex items-center justify-center text-secondary-ink hover:bg-base-200 cursor-pointer shrink-0"
            >
              <Minus className="w-3 h-3" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              maxLength={5}
              aria-label={pick('เวลาสิ้นสุด (24 ชม.)', 'End time (24-hour)', '结束时间（24 小时制）')}
              placeholder="23:59"
              value={endDraft}
              onChange={(e) => setEndDraft(e.target.value)}
              onBlur={() => {
                const norm = normalizeTimeInput(endDraft, formatLocalTimeInput(new Date()));
                setEndDraft(norm);
                onChangeFilter({ ...filter, timeEnd: norm });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const norm = normalizeTimeInput(endDraft, formatLocalTimeInput(new Date()));
                  setEndDraft(norm);
                  onChangeFilter({ ...filter, timeEnd: norm });
                }
              }}
              className="flex-1 min-w-0 h-full bg-transparent text-center font-data text-xs font-bold text-base-content focus:outline-none tabular-nums"
            />
            <button
              type="button"
              aria-label={pick('เพิ่มเวลาสิ้นสุด 30 นาที', 'End 30 minutes later', '结束时间推后 30 分钟')}
              onClick={() =>
                onChangeFilter({ ...filter, timeEnd: stepTimeMinutes(filter.timeEnd, 30) })
              }
              className="w-9 h-full flex items-center justify-center text-secondary-ink hover:bg-base-200 cursor-pointer shrink-0"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
