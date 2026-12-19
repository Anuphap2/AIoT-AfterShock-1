import { ChevronDown, Clock, Database, FlaskConical, MapPin, Radio, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatRelativeThaiTime, haversineKmClient } from '../lib/humanize';
import type { QuakesResponse, StoredQuake } from '../types';

interface QuakeFeedProps {
  data: QuakesResponse | null;
  loading: boolean;
  selectedId: string | null;
  userLat: number;
  userLon: number;
  onSelect: (q: StoredQuake) => void;
  onRetry?: () => void;
  onSwitchToSimulation?: () => void;
}

type MagFilter = 0 | 4 | 5;

const MAG_FILTERS: Array<{ label: string; min: MagFilter }> = [
  { label: 'ทั้งหมด', min: 0 },
  { label: 'M4+', min: 4 },
  { label: 'M5+', min: 5 },
];

export function QuakeFeed({
  data,
  loading,
  selectedId,
  userLat,
  userLon,
  onSelect,
  onRetry,
  onSwitchToSimulation,
}: QuakeFeedProps) {
  const [minMagFilter, setMinMagFilter] = useState<MagFilter>(0);
  const counts = data?.cumulativeCounts24h;

  const filteredEvents = useMemo(() => {
    const list = data?.events ?? [];
    if (minMagFilter === 0) return list;
    return list.filter((ev) => ev.mag >= minMagFilter);
  }, [data?.events, minMagFilter]);

  return (
    <aside className="surface-card flex flex-col h-full max-h-[560px] lg:max-h-[612px] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-base-300 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Radio className="w-4 h-4 text-primary shrink-0" />
            <h2 className="font-semibold text-sm sm:text-base truncate">แผ่นดินไหวล่าสุด</h2>
          </div>
          {data && (
            <span className="text-[11px] font-data text-base-content/65 bg-base-200 px-2 py-0.5 rounded-full shrink-0">
              {filteredEvents.length} เหตุ
            </span>
          )}
        </div>

        {/* Quick Magnitude Filter Pills */}
        {(data?.events.length ?? 0) > 0 && (
          <div className="flex items-center gap-1" role="group" aria-label="กรองตามขนาด">
            {MAG_FILTERS.map((f) => {
              const active = minMagFilter === f.min;
              return (
                <button
                  key={f.min}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMinMagFilter(f.min)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors min-h-[30px] cursor-pointer ${
                    active
                      ? 'bg-primary text-primary-content shadow-sm'
                      : 'bg-base-200/75 text-base-content/75 hover:bg-base-200 hover:text-base-content'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
            {counts && (
              <span className="ml-auto text-[11px] text-base-content/55 font-data">
                24 ชม.: {counts.m2Plus}
              </span>
            )}
          </div>
        )}
      </div>

      {data?.stale && (
        <div className="px-4 py-2 bg-warning/10 text-warning text-xs flex items-center gap-1.5 border-b border-base-300">
          <Database className="w-3.5 h-3.5 shrink-0" />
          <span>กำลังแสดงข้อมูลล่าสุดที่บันทึกไว้</span>
        </div>
      )}

      {/* Feed List */}
      <div className="overflow-y-auto thin-scroll flex-1 p-2 space-y-1">
        {loading && !data ? (
          <div className="space-y-2 p-1" aria-busy="true" aria-label="กำลังโหลดรายการแผ่นดินไหว">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="flex items-center gap-3 p-2.5 rounded-xl bg-base-200/40">
                <div className="w-[52px] h-[44px] rounded-lg skeleton-shimmer shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-3/4 rounded skeleton-shimmer" />
                  <div className="h-3 w-1/2 rounded skeleton-shimmer" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="px-4 py-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-base-200 text-base-content/50 mx-auto flex items-center justify-center">
              <Radio className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-base-content">
                {minMagFilter > 0
                  ? `ไม่พบเหตุขนาด M${minMagFilter}+ ในช่วงเวลานี้`
                  : 'ยังไม่พบเหตุแผ่นดินไหวในช่วงนี้'}
              </p>
              <p className="text-xs text-base-content/60">
                {minMagFilter > 0
                  ? 'ลองเปลี่ยนตัวกรองกลับเป็น “ทั้งหมด” เพื่อดูเหตุขนาดเล็กกว่า'
                  : 'ลองรีเฟรชเพื่อดึงข้อมูลล่าสุด หรือสลับไปโหมดจำลองเหตุการณ์'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {minMagFilter > 0 ? (
                <button
                  type="button"
                  onClick={() => setMinMagFilter(0)}
                  className="btn btn-xs btn-primary min-h-[32px]"
                >
                  แสดงทั้งหมด
                </button>
              ) : (
                <>
                  {onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="btn btn-xs btn-primary min-h-[32px]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      รีเฟรชข้อมูล
                    </button>
                  )}
                  {onSwitchToSimulation && (
                    <button
                      type="button"
                      onClick={onSwitchToSimulation}
                      className="btn btn-xs btn-outline min-h-[32px]"
                    >
                      <FlaskConical className="w-3.5 h-3.5 text-accent" />
                      โหมดจำลองเหตุ
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          filteredEvents.map((ev) => {
            const isSel = ev.id === selectedId;
            const distKm = Math.round(haversineKmClient(userLat, userLon, ev.lat, ev.lon));
            const magColor =
              ev.mag >= 6.0
                ? 'bg-error text-error-content'
                : ev.mag >= 5.0
                  ? 'bg-warning text-warning-content'
                  : ev.mag >= 4.0
                    ? 'bg-accent text-accent-content'
                    : 'bg-base-200 text-base-content';

            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => onSelect(ev)}
                className={`w-full text-left px-2.5 py-2.5 min-h-[60px] rounded-xl flex items-center gap-3 transition-all cursor-pointer border ${
                  isSel
                    ? 'bg-primary/[0.09] border-primary/40 shadow-sm'
                    : 'border-transparent hover:bg-base-200/70'
                }`}
              >
                <div
                  className={`px-2 py-1.5 rounded-lg font-data shrink-0 text-center min-w-[50px] ${magColor}`}
                >
                  <div className="text-sm font-bold leading-tight">{ev.mag.toFixed(1)}</div>
                  <div className="text-[10px] opacity-80 leading-none mt-0.5">{ev.magType}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {isSel && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-sm font-medium truncate text-base-content">
                      {ev.place}
                    </span>
                    {ev.role === 'mainshock' && (
                      <span className="badge badge-xs badge-error badge-outline shrink-0">
                        เหตุหลัก
                      </span>
                    )}
                    {ev.role === 'aftershock' && (
                      <span className="badge badge-xs badge-warning badge-outline shrink-0">
                        อาฟเตอร์ช็อก
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-base-content/65">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatRelativeThaiTime(ev.timeMs)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-data">
                      <MapPin className="w-3 h-3" />
                      ห่าง {distKm.toLocaleString()} กม.
                    </span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Scientific 24h cumulative summary tucked neatly at bottom */}
      {counts && (
        <details className="group border-t border-base-300 bg-base-200/40">
          <summary className="cursor-pointer select-none px-4 py-2.5 text-xs text-base-content/70 flex items-center justify-between list-none hover:text-base-content transition-colors">
            <span>สถิติ 24 ชม. แยกตามขนาด (M2+ ถึง M5+)</span>
            <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-3 pt-1 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-base-content/65">
              <span>ยอดสะสมซ้อนกัน (ไม่บวกรวมข้ามช่อง)</span>
              {data && <span className="font-data">Mc ≈ {data.mcEstimated.toFixed(1)}</span>}
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-center">
              <div className="bg-base-100 border border-base-300 rounded-lg px-1.5 py-1.5">
                <div className="text-[10px] text-base-content/65">M2+</div>
                <div className="font-data font-semibold text-xs">{counts.m2Plus}</div>
              </div>
              <div className="bg-base-100 border border-base-300 rounded-lg px-1.5 py-1.5">
                <div className="text-[10px] text-base-content/65">M3+</div>
                <div className="font-data font-semibold text-xs">{counts.m3Plus}</div>
              </div>
              <div className="bg-base-100 border border-base-300 rounded-lg px-1.5 py-1.5">
                <div className="text-[10px] text-base-content/65">M4+</div>
                <div className="font-data font-semibold text-xs">{counts.m4Plus}</div>
              </div>
              <div className="bg-base-100 border border-base-300 rounded-lg px-1.5 py-1.5">
                <div className="text-[10px] text-base-content/65">M5+</div>
                <div className="font-data font-semibold text-xs text-error">{counts.m5Plus}</div>
              </div>
            </div>
          </div>
        </details>
      )}
    </aside>
  );
}
