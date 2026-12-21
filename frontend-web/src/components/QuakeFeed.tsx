import { Check, ChevronDown, ChevronRight, Radio, RefreshCw } from 'lucide-react';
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
    <aside className="obs-panel flex flex-col h-full min-h-0 overflow-hidden">
      {/* iOS Inspector Header + Segmented Control */}
      <div className="px-4 pt-3.5 pb-3 border-b border-base-300/70 space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-bold text-[17px] tracking-[-0.02em] text-base-content leading-tight truncate">
              แผ่นดินไหวล่าสุด
            </h2>
            {data && (
              <span
                className="font-data text-[11px] font-semibold px-2 py-0.5 rounded-full bg-base-200 text-secondary-ink shrink-0"
                title="จำนวนเหตุการณ์ในรอบ 7 วัน"
              >
                {filteredEvents.length}
              </span>
            )}
          </div>
          {counts && (
            <span className="text-[11px] font-medium text-secondary-ink tabular-nums shrink-0">
              24 ชม.: <strong className="text-base-content">{counts.m2Plus}</strong>
            </span>
          )}
        </div>

        {(data?.events.length ?? 0) > 0 && (
          <div className="ios-segmented w-full" role="group" aria-label="กรองตามขนาด">
            {MAG_FILTERS.map((f) => {
              const active = minMagFilter === f.min;
              return (
                <button
                  key={f.min}
                  type="button"
                  data-active={active}
                  aria-pressed={active}
                  onClick={() => setMinMagFilter(f.min)}
                  className="ios-segmented-item flex-1 text-center"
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
            className="w-full py-1.5 px-3 rounded-xl bg-primary/12 text-primary text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-primary/18 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            มีเหตุใหม่ {newEventsCount} รายการ
          </button>
        )}

        {selectedHiddenByFilter && (
          <div className="rounded-xl bg-base-200 px-3 py-1.5 text-xs text-secondary-ink flex items-center justify-between gap-2">
            <span>เหตุที่เลือกถูกซ่อนโดยตัวกรอง</span>
            <button
              type="button"
              onClick={() => setMinMagFilter(0)}
              className="text-secondary font-semibold hover:underline cursor-pointer shrink-0"
            >
              แสดงทั้งหมด
            </button>
          </div>
        )}
      </div>

      {/* Internal Scrollable iOS Grouped List */}
      <div className="overflow-y-auto thin-scroll flex-1 min-h-0 p-2 space-y-1">
        {loading && !data ? (
          <div className="p-2 space-y-2.5" aria-busy="true" aria-label="กำลังโหลดรายการแผ่นดินไหว">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="flex items-center gap-3 p-2">
                <div className="w-11 h-11 rounded-2xl skeleton-shimmer shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-3/4 rounded skeleton-shimmer" />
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
                {minMagFilter > 0 ? 'ไม่พบเหตุที่ตรงตัวกรอง' : 'ยังไม่พบข้อมูล'}
              </p>
              <p className="text-xs text-secondary-ink">
                {minMagFilter > 0
                  ? `ไม่มีเหตุขนาด M${minMagFilter}+ ในรายการนี้`
                  : 'แตะลองใหม่เพื่อดึงข้อมูลล่าสุด'}
              </p>
            </div>
            {minMagFilter > 0 ? (
              <button
                type="button"
                onClick={() => setMinMagFilter(0)}
                className="btn btn-sm btn-primary rounded-full px-5"
              >
                แสดงทั้งหมด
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
                className={`ios-press-sm w-full text-left px-3 py-2.5 rounded-2xl flex items-center gap-3 cursor-pointer ${
                  isSel
                    ? 'bg-primary/[0.10] ring-1 ring-primary/35'
                    : 'hover:bg-base-200/80'
                }`}
              >
                {/* Clean Single-Line Magnitude Pill */}
                <div
                  className={`h-8 min-w-[54px] px-2.5 rounded-full font-data flex items-center justify-center shrink-0 tabular-nums text-[13.5px] font-bold leading-none ${magPillStyle(
                    ev.mag
                  )}`}
                >
                  M{ev.mag.toFixed(1)}
                </div>

                {/* Flag + Place + Meta */}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <CountryFlag code={region.code} className="w-5 h-3.5" />
                    <span className="text-[13.5px] font-semibold truncate text-base-content">
                      {ev.place}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-secondary-ink tabular-nums flex items-center gap-1.5 truncate">
                    <span className="font-medium text-base-content/75">{region.countryTh}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatThaiClock(ev.timeMs)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{distKm.toLocaleString()} กม.</span>
                    <span className="hidden xl:inline text-secondary-ink/70">
                      ({formatRelativeThaiTime(ev.timeMs)})
                    </span>
                  </div>
                </div>

                {isSel ? (
                  <span className="w-5 h-5 rounded-full bg-primary text-white flex items-center justify-center shrink-0">
                    <Check className="w-3 h-3 stroke-[3]" aria-label="เลือกอยู่" />
                  </span>
                ) : (
                  <ChevronRight className="w-4 h-4 text-secondary-ink/40 shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Compact 24h Cumulative Disclosure (Item 10: explicit non-additive phrasing) */}
      {counts && (
        <details className="group border-t border-base-300/70 bg-base-200/40 shrink-0">
          <summary className="cursor-pointer select-none px-4 py-2 text-[11px] font-medium text-secondary-ink flex items-center justify-between gap-2 list-none hover:text-base-content">
            <span className="truncate">
              24 ชม.: พบ M≥2 จำนวน {counts.m2Plus} ครั้ง (ในนี้ M≥3 มี {counts.m3Plus} · M≥4 มี {counts.m4Plus})
            </span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-2.5 pt-1 space-y-1.5">
            <p className="text-[10.5px] text-secondary-ink">
              ยอดสะสมรวมขนาดใหญ่ไว้ในเกณฑ์ต่ำกว่าแล้ว (ห้ามบวกแต่ละช่องรวมกัน · Mc ≈ {data?.mcEstimated.toFixed(1) ?? '4.5'})
            </p>
            <div className="grid grid-cols-4 gap-1.5 text-center">
              {[
                { label: 'M ≥ 2', value: counts.m2Plus, cls: '' },
                { label: 'M ≥ 3', value: counts.m3Plus, cls: '' },
                { label: 'M ≥ 4', value: counts.m4Plus, cls: '' },
                { label: 'M ≥ 5', value: counts.m5Plus, cls: 'tone-critical-text' },
              ].map((cell) => (
                <div key={cell.label} className="bg-base-100 rounded-xl px-1.5 py-1.5 border border-base-300/60">
                  <div className="text-[10px] text-secondary-ink">{cell.label}</div>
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
