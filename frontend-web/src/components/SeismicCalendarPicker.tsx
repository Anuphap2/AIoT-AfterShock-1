import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { formatLocalDateInput, type QuakeFilterState } from '../lib/quakeFilter';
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

export function SeismicCalendarPicker({
  events,
  filter,
  onChangeFilter,
}: SeismicCalendarPickerProps) {
  const { lang, pick } = useI18n();
  const today = useMemo(() => new Date(), []);
  const todayStr = useMemo(() => formatLocalDateInput(today), [today]);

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
          className={`ios-press py-1 rounded-xl text-[10.5px] font-semibold cursor-pointer ${
            filter.dateMode === 'today'
              ? 'bg-primary text-white'
              : 'bg-base-200/80 text-secondary-ink hover:text-base-content'
          }`}
        >
          {pick('วันนี้', 'Today', '今天')}
        </button>
        <button
          type="button"
          onClick={() => applyQuickPreset('yesterday')}
          className={`ios-press py-1 rounded-xl text-[10.5px] font-semibold cursor-pointer ${
            filter.dateMode === 'single' && filter.singleDate === formatLocalDateInput(addDays(today, -1))
              ? 'bg-primary text-white'
              : 'bg-base-200/80 text-secondary-ink hover:text-base-content'
          }`}
        >
          {pick('เมื่อวาน', 'Yesterday', '昨天')}
        </button>
        <button
          type="button"
          onClick={() => applyQuickPreset(3)}
          className={`ios-press py-1 rounded-xl text-[10.5px] font-semibold cursor-pointer ${
            filter.dateMode === 'range' &&
            filter.rangeStart === formatLocalDateInput(addDays(today, -2)) &&
            filter.rangeEnd === todayStr
              ? 'bg-primary text-white'
              : 'bg-base-200/80 text-secondary-ink hover:text-base-content'
          }`}
        >
          {pick('3 วัน', '3 Days', '近3天')}
        </button>
        <button
          type="button"
          onClick={() => applyQuickPreset(7)}
          className={`ios-press py-1 rounded-xl text-[10.5px] font-semibold cursor-pointer ${
            filter.dateMode === 'range' &&
            filter.rangeStart === formatLocalDateInput(addDays(today, -6)) &&
            filter.rangeEnd === todayStr
              ? 'bg-primary text-white'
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
            aria-label="เดือนก่อนหน้า"
            onClick={() => setViewMonth(new Date(year, month - 1, 1))}
            className="w-7 h-7 rounded-full hover:bg-base-300/60 flex items-center justify-center text-base-content cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-bold text-base-content">{monthLabel}</span>
          <button
            type="button"
            aria-label="เดือนถัดไป"
            onClick={() => setViewMonth(new Date(year, month + 1, 1))}
            className="w-7 h-7 rounded-full hover:bg-base-300/60 flex items-center justify-center text-base-content cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Weekday Labels */}
        <div className="grid grid-cols-7 text-center text-[10px] font-semibold text-secondary-ink">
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
                className={`relative h-8 flex flex-col items-center justify-center text-[11.5px] font-data transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#FF2D20] text-white font-bold rounded-full shadow-sm'
                    : isInRange
                      ? 'bg-[#FF2D20]/15 text-base-content font-semibold rounded-none'
                      : isToday
                        ? 'ring-1 ring-[#FF2D20]/60 text-[#FF2D20] font-bold rounded-full hover:bg-base-300/60'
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
        <div className="flex items-center justify-between text-[10px] text-secondary-ink pt-1 border-t border-base-300/50">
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

      {/* Time-of-Day Range Picker (Quick Slots + Exact HH:MM Start/End) */}
      <div className="rounded-2xl bg-base-200/55 border border-base-300/60 p-2.5 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-base-content inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-primary" />
            {pick('ช่วงเวลา (ชั่วโมง:นาที)', 'Time of Day', '时间段筛选')}
          </span>
          {(filter.timeStart !== '00:00' || filter.timeEnd !== '23:59') && (
            <button
              type="button"
              onClick={() => onChangeFilter({ ...filter, timeStart: '00:00', timeEnd: '23:59' })}
              className="text-[10.5px] font-semibold text-primary hover:underline cursor-pointer"
            >
              {pick('ทั้งวัน', 'All day', '全天')}
            </button>
          )}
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
                className={`ios-press py-1 rounded-xl text-[10px] font-semibold cursor-pointer ${
                  active
                    ? 'bg-primary text-white'
                    : 'bg-base-100/80 text-secondary-ink hover:text-base-content'
                }`}
              >
                {slot.label}
              </button>
            );
          })}
        </div>

        {/* Custom 24-Hour Inline Sliders (Zero clunky AM/PM browser popup!) */}
        {(() => {
          const startHr = Math.min(23, Math.max(0, Number(filter.timeStart.split(':')[0]) || 0));
          const endHrRaw = filter.timeEnd === '23:59' ? 24 : Number(filter.timeEnd.split(':')[0]) || 24;
          const endHr = Math.min(24, Math.max(1, endHrRaw));
          const fmtHr = (h: number) =>
            h >= 24 ? '23:59' : `${String(h).padStart(2, '0')}:00`;
          const displayHr = (h: number) => `${String(h).padStart(2, '0')}:00`;

          return (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[11px] font-data font-bold text-base-content bg-base-100/80 rounded-xl px-2.5 py-1.5">
                <span className="font-sans text-[10.5px] font-semibold text-secondary-ink">
                  {pick('เวลาที่เลือก', 'Selected', '已选时间')}
                </span>
                <span className="text-primary tabular-nums">
                  {displayHr(startHr)} – {displayHr(endHr)} {pick('น.', '', '')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-secondary-ink">
                    <span>{pick('เริ่ม', 'From', '开始')}</span>
                    <span className="font-data font-bold text-base-content">{displayHr(startHr)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={23}
                    step={1}
                    value={startHr}
                    aria-label="เวลาเริ่มต้น (24 ชม.)"
                    onChange={(e) => {
                      const nextStart = Number(e.target.value);
                      const nextEnd = nextStart >= endHr ? Math.min(24, nextStart + 1) : endHr;
                      onChangeFilter({
                        ...filter,
                        timeStart: fmtHr(nextStart),
                        timeEnd: fmtHr(nextEnd),
                      });
                    }}
                    className="range range-xs range-primary w-full cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-secondary-ink">
                    <span>{pick('ถึง', 'To', '结束')}</span>
                    <span className="font-data font-bold text-base-content">{displayHr(endHr)}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={24}
                    step={1}
                    value={endHr}
                    aria-label="เวลาสิ้นสุด (24 ชม.)"
                    onChange={(e) => {
                      const nextEnd = Number(e.target.value);
                      const nextStart = nextEnd <= startHr ? Math.max(0, nextEnd - 1) : startHr;
                      onChangeFilter({
                        ...filter,
                        timeStart: fmtHr(nextStart),
                        timeEnd: fmtHr(nextEnd),
                      });
                    }}
                    className="range range-xs range-primary w-full cursor-pointer"
                  />
                </label>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
