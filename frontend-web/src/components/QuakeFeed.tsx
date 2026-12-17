import { ChevronDown, Clock, Database, MapPin, Radio } from 'lucide-react';
import { formatRelativeThaiTime, haversineKmClient } from '../lib/humanize';
import type { QuakesResponse, StoredQuake } from '../types';

interface QuakeFeedProps {
  data: QuakesResponse | null;
  loading: boolean;
  selectedId: string | null;
  userLat: number;
  userLon: number;
  onSelect: (q: StoredQuake) => void;
}

export function QuakeFeed({ data, loading, selectedId, userLat, userLon, onSelect }: QuakeFeedProps) {
  const counts = data?.cumulativeCounts24h;

  return (
    <aside className="bg-base-100 border border-base-300 rounded-box flex flex-col h-full max-h-[545px]">
      <div className="px-4 py-3 border-b border-base-300 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-primary" />
          <h2 className="font-semibold text-sm sm:text-base">แผ่นดินไหวล่าสุด</h2>
        </div>
        {counts && (
          <span className="text-xs text-base-content/65 font-data">
            {counts.m2Plus} เหตุ (24 ชม.)
          </span>
        )}
      </div>

      {data?.stale && (
        <div className="px-4 py-2 bg-warning/10 text-warning text-xs flex items-center gap-1.5 border-b border-base-300">
          <Database className="w-3.5 h-3.5 shrink-0" />
          <span>กำลังแสดงข้อมูลล่าสุดที่บันทึกไว้</span>
        </div>
      )}

      <div className="overflow-y-auto divide-y divide-base-300 flex-1">
        {loading && !data ? (
          <div className="p-6 text-center text-sm text-base-content/70">
            กำลังโหลดรายการแผ่นดินไหว...
          </div>
        ) : (data?.events.length ?? 0) === 0 ? (
          <div className="p-6 text-center text-sm text-base-content/70">
            ยังไม่พบเหตุการณ์ในช่วงเวลานี้
          </div>
        ) : (
          data?.events.map((ev) => {
            const isSel = ev.id === selectedId;
            const distKm = Math.round(haversineKmClient(userLat, userLon, ev.lat, ev.lon));
            const magColor =
              ev.mag >= 6.0
                ? 'bg-error text-error-content'
                : ev.mag >= 5.0
                  ? 'bg-warning text-warning-content'
                  : ev.mag >= 4.0
                    ? 'bg-accent/90 text-accent-content'
                    : 'bg-base-200 text-base-content border border-base-300';

            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => onSelect(ev)}
                className={`w-full text-left px-3.5 py-3 min-h-[60px] flex items-center gap-3 transition-colors hover:bg-base-200/60 ${
                  isSel ? 'bg-primary/10 border-l-4 border-l-primary' : ''
                }`}
              >
                <div
                  className={`px-2 py-1.5 rounded-box font-data shrink-0 text-center min-w-[52px] ${magColor}`}
                >
                  <div className="text-sm font-bold leading-tight">{ev.mag.toFixed(1)}</div>
                  <div className="text-[10px] opacity-80">{ev.magType}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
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

      {/* Scientific 24h cumulative summary tucked neatly at bottom so everyday list stays calm */}
      {counts && (
        <details className="group border-t border-base-300 bg-base-200/35">
          <summary className="cursor-pointer select-none px-4 py-2 text-xs text-base-content/70 flex items-center justify-between list-none">
            <span>สถิติ 24 ชม. แยกตามขนาด (M2+ ถึง M5+)</span>
            <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-3 pt-1 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-base-content/65">
              <span>ยอดสะสมซ้อนกัน (ไม่บวกรวมข้ามช่อง)</span>
              {data && <span className="font-data">Mc ≈ {data.mcEstimated.toFixed(1)}</span>}
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-center">
              <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
                <div className="text-[10px] text-base-content/65">M2+</div>
                <div className="font-data font-semibold text-xs">{counts.m2Plus}</div>
              </div>
              <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
                <div className="text-[10px] text-base-content/65">M3+</div>
                <div className="font-data font-semibold text-xs">{counts.m3Plus}</div>
              </div>
              <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
                <div className="text-[10px] text-base-content/65">M4+</div>
                <div className="font-data font-semibold text-xs">{counts.m4Plus}</div>
              </div>
              <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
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
