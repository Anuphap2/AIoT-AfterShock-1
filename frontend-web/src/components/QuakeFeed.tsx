import { Check, ChevronDown, ChevronRight, Radio, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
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

type MagFilter = 0 | 4 | 5;

const MAG_FILTERS: Array<{ label: string; min: MagFilter }> = [
  { label: 'ทั้งหมด', min: 0 },
  { label: 'M4+', min: 4 },
  { label: 'M5+', min: 5 },
];

function formatThaiClock(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const timeStr = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `วันนี้ ${timeStr} น.`;
  const dateStr = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
  return `${dateStr} ${timeStr} น.`;
}

function magBoxStyle(mag: number): string {
  if (mag >= 6.0) return 'bg-[#fde2e4] text-[#7f1d1d] border-[#f4a8b1] dark:bg-[#46161c] dark:text-[#ffb4bd] dark:border-[#7b2a34]';
  if (mag >= 5.0) return 'bg-[#ffd8b8] text-[#7c2d12] border-[#f4b183] dark:bg-[#45240e] dark:text-[#ffbe8a] dark:border-[#7f461d]';
  if (mag >= 4.0) return 'bg-[#ffefc2] text-[#713f12] border-[#f1d17b] dark:bg-[#3f3110] dark:text-[#fad97c] dark:border-[#73581d]';
  if (mag >= 3.0) return 'bg-[#f4f6d2] text-[#3f4b10] border-[#d7dc9b] dark:bg-[#2c3314] dark:text-[#dce494] dark:border-[#535e22]';
  return 'bg-[#e3f2df] text-[#1e4d2b] border-[#b7ddb0] dark:bg-[#162d1c] dark:text-[#98dfa8] dark:border-[#2c5e38]';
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
  const [minMagFilter, setMinMagFilter] = useState<MagFilter>(0);
  const counts = data?.cumulativeCounts24h;

  const filteredEvents = useMemo(() => {
    const list = data?.events ?? [];
    if (minMagFilter === 0) return list;
    return list.filter((ev) => ev.mag >= minMagFilter);
  }, [data?.events, minMagFilter]);

  const selectedHiddenByFilter = useMemo(() => {
    if (!selectedId || minMagFilter === 0) return false;
    const hit = data?.events.find((e) => e.id === selectedId);
    return Boolean(hit && hit.mag < minMagFilter);
  }, [data?.events, selectedId, minMagFilter]);

  return (
    <aside className="dashboard-feed-panel obs-panel flex flex-col h-full max-h-[620px] lg:max-h-none lg:h-[clamp(420px,56vh,720px)] overflow-hidden">
      {/* Fixed Header & Filters */}
      <div className="px-4 py-3.5 border-b border-base-300 space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-bold text-[18px] text-base-content leading-tight truncate">
              แผ่นดินไหวล่าสุด
            </h2>
            {data && (
              <span
                className="font-data text-xs font-semibold px-2 py-0.5 rounded-full bg-base-200 border border-base-300 text-secondary-ink shrink-0"
                title="จำนวนเหตุการณ์ในรอบ 7 วัน"
              >
                {filteredEvents.length}
              </span>
            )}
          </div>
          {counts && (
            <span className="text-[11px] text-secondary-ink tabular-nums shrink-0">
              24 ชม.: {counts.m2Plus}
            </span>
          )}
        </div>

        {(data?.events.length ?? 0) > 0 && (
          <div className="flex items-center gap-1.5" role="group" aria-label="กรองตามขนาด">
            {MAG_FILTERS.map((f) => {
              const active = minMagFilter === f.min;
              return (
                <button
                  key={f.min}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMinMagFilter(f.min)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors min-h-[36px] cursor-pointer border ${
                    active
                      ? 'bg-primary text-primary-content border-primary'
                      : 'bg-base-100 text-base-content border-base-300 hover:bg-base-200'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        )}

        {newEventsCount > 0 && onAckNewEvents && (
          <button
            type="button"
            onClick={onAckNewEvents}
            className="w-full py-1.5 px-3 rounded-lg bg-primary/10 border border-primary/30 text-primary text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-primary/15 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            มีเหตุใหม่ {newEventsCount} รายการ
          </button>
        )}

        {selectedHiddenByFilter && (
          <div className="rounded-lg bg-base-200 px-3 py-1.5 text-xs text-secondary-ink flex items-center justify-between gap-2">
            <span>เหตุที่เลือกถูกซ่อนโดยตัวกรองขนาด</span>
            <button
              type="button"
              onClick={() => setMinMagFilter(0)}
              className="text-primary font-semibold hover:underline cursor-pointer shrink-0"
            >
              ล้างตัวกรอง
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Rows Only */}
      <div className="overflow-y-auto thin-scroll flex-1 divide-y divide-base-300/75">
        {loading && !data ? (
          <div className="p-3 space-y-2.5" aria-busy="true" aria-label="กำลังโหลดรายการแผ่นดินไหว">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="flex items-center gap-3 p-1.5">
                <div className="w-12 h-11 rounded-lg skeleton-shimmer shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-3/4 rounded skeleton-shimmer" />
                  <div className="h-3 w-1/2 rounded skeleton-shimmer" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="px-4 py-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-base-200 text-secondary-ink mx-auto flex items-center justify-center">
              <Radio className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-base-content">
                {minMagFilter > 0
                  ? 'ไม่พบเหตุที่ตรงตัวกรอง'
                  : data
                    ? 'ยังไม่พบเหตุแผ่นดินไหวในช่วง 7 วัน'
                    : 'โหลดข้อมูลไม่ได้'}
              </p>
              <p className="text-xs text-secondary-ink">
                {minMagFilter > 0
                  ? `ไม่มีเหตุขนาด M${minMagFilter}+ ในรายการนี้`
                  : 'ลองรีเฟรชเพื่อเชื่อมต่อข้อมูลล่าสุดอีกครั้ง'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {minMagFilter > 0 ? (
                <button
                  type="button"
                  onClick={() => setMinMagFilter(0)}
                  className="btn btn-sm btn-primary min-h-[38px]"
                >
                  แสดงทั้งหมด
                </button>
              ) : (
                onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="btn btn-sm btn-primary min-h-[38px]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    ลองใหม่
                  </button>
                )
              )}
            </div>
          </div>
        ) : (
          filteredEvents.map((ev) => {
            const isSel = ev.id === selectedId;
            const distKm = Math.round(haversineKmClient(userLat, userLon, ev.lat, ev.lon));

            return (
              <button
                key={ev.id}
                type="button"
                aria-pressed={isSel}
                onClick={() => onSelect(ev)}
                className={`w-full text-left px-3.5 py-3 min-h-[64px] flex items-center gap-3 transition-colors cursor-pointer border-l-4 ${
                  isSel
                    ? 'bg-primary/[0.08] border-l-primary'
                    : 'border-l-transparent hover:bg-base-200/60'
                }`}
              >
                <div
                  className={`w-12 h-11 rounded-lg border font-data flex flex-col items-center justify-center shrink-0 tabular-nums ${magBoxStyle(
                    ev.mag
                  )}`}
                >
                  <span className="text-[15px] font-bold leading-none">{ev.mag.toFixed(1)}</span>
                  <span className="text-[10px] opacity-80 leading-none mt-1">{ev.magType}</span>
                </div>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm font-semibold truncate text-base-content">
                      {ev.place}
                    </span>
                    {ev.role === 'mainshock' && (
                      <span className="badge badge-xs badge-error badge-outline shrink-0">หลัก</span>
                    )}
                    {ev.role === 'aftershock' && (
                      <span className="badge badge-xs badge-warning badge-outline shrink-0">ตาม</span>
                    )}
                  </div>
                  <div className="text-xs text-secondary-ink tabular-nums flex flex-wrap items-center gap-x-1.5">
                    <span>{formatThaiClock(ev.timeMs)}</span>
                    <span className="hidden sm:inline" aria-hidden="true">·</span>
                    <span className="hidden sm:inline">{formatRelativeThaiTime(ev.timeMs)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{distKm.toLocaleString()} กม.</span>
                  </div>
                </div>

                {isSel ? (
                  <Check className="w-4 h-4 text-primary shrink-0 stroke-[2.5]" aria-label="เลือกอยู่" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-secondary-ink/50 shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Collapsible 24h Cumulative Statistics (kept clearly separate from 7d event count) */}
      {counts && (
        <details className="group border-t border-base-300 bg-base-200/40 shrink-0">
          <summary className="cursor-pointer select-none px-4 py-2.5 text-xs text-secondary-ink flex items-center justify-between list-none hover:text-base-content">
            <span>สถิติ 24 ชม. แยกขนาด (M2+ ถึง M5+)</span>
            <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-3 pt-1 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-secondary-ink">
              <span>ยอดสะสมซ้อนกัน (ห้ามบวกข้ามช่อง)</span>
              {data && <span className="font-data">Mc ≈ {data.mcEstimated.toFixed(1)}</span>}
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-center">
              {[
                { label: 'M2+', value: counts.m2Plus, cls: '' },
                { label: 'M3+', value: counts.m3Plus, cls: '' },
                { label: 'M4+', value: counts.m4Plus, cls: '' },
                { label: 'M5+', value: counts.m5Plus, cls: 'tone-critical-text' },
              ].map((cell) => (
                <div
                  key={cell.label}
                  className="bg-base-100 border border-base-300 rounded-lg px-1.5 py-1.5"
                >
                  <div className="text-[10px] text-secondary-ink">{cell.label}</div>
                  <div className={`font-data font-bold text-xs tabular-nums ${cell.cls}`}>
                    {cell.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </details>
      )}
    </aside>
  );
}
