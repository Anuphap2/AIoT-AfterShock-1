import { Clock, Database, MapPin, Radio } from 'lucide-react';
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

const ROLE_LABELS: Record<StoredQuake['role'], { text: string; cls: string }> = {
  mainshock: { text: 'เหตุหลัก', cls: 'badge-error badge-outline' },
  aftershock: { text: 'อาฟเตอร์ช็อก', cls: 'badge-warning badge-outline' },
  foreshock: { text: 'เหตุนำ', cls: 'badge-info badge-outline' },
  unclassified: { text: 'รอจำแนก', cls: 'badge-ghost' },
};

export function QuakeFeed({ data, loading, selectedId, userLat, userLon, onSelect }: QuakeFeedProps) {
  const counts = data?.cumulativeCounts24h;

  return (
    <aside className="bg-base-100 border border-base-300 rounded-box flex flex-col h-full max-h-[545px]">
      <div className="px-4 py-3 border-b border-base-300 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-primary" />
          <h2 className="font-semibold text-sm sm:text-base">แผ่นดินไหวล่าสุดใกล้ไทยและอาเซียน</h2>
        </div>
      </div>

      {counts && (
        <div className="px-4 py-2.5 border-b border-base-300 bg-base-200/45 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-base-content/70">
            <span>จำนวนเหตุใน 24 ชม. ที่ผ่านมา (ยอดสะสมซ้อนกัน)</span>
            {data && (
              <span className="font-data" title="ขนาดต่ำสุดที่เครือข่ายตรวจจับได้ค่อนข้างครบ (Magnitude of Completeness)">
                Mc ≈ {data.mcEstimated.toFixed(1)}
              </span>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1.5 text-center">
            <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
              <div className="text-[11px] text-base-content/70">M2+</div>
              <div className="font-data font-semibold text-sm">{counts.m2Plus}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
              <div className="text-[11px] text-base-content/70">M3+</div>
              <div className="font-data font-semibold text-sm">{counts.m3Plus}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
              <div className="text-[11px] text-base-content/70">M4+</div>
              <div className="font-data font-semibold text-sm">{counts.m4Plus}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
              <div className="text-[11px] text-base-content/70">M5+</div>
              <div className="font-data font-semibold text-sm text-error">{counts.m5Plus}</div>
            </div>
          </div>
        </div>
      )}

      {data?.stale && (
        <div className="px-4 py-2 bg-warning/15 text-warning text-xs flex items-center gap-1.5 border-b border-base-300">
          <Database className="w-3.5 h-3.5 shrink-0" />
          <span>กำลังแสดงข้อมูลล่าสุดที่บันทึกไว้ (กำลังรอซิงก์จากหน่วยงาน)</span>
        </div>
      )}

      <div className="overflow-y-auto divide-y divide-base-300 flex-1">
        {loading && !data ? (
          <div className="p-6 text-center text-sm text-base-content/70">
            กำลังโหลดรายงานแผ่นดินไหวล่าสุด...
          </div>
        ) : (data?.events.length ?? 0) === 0 ? (
          <div className="p-6 text-center text-sm text-base-content/70">
            ยังไม่พบเหตุการณ์ในช่วงเวลานี้ กดปุ่มอัปเดตข้อมูลหรือลองโหมดจำลองเหตุการณ์ได้
          </div>
        ) : (
          data?.events.map((ev) => {
            const isSel = ev.id === selectedId;
            const roleMeta = ROLE_LABELS[ev.role] ?? ROLE_LABELS.unclassified;
            const distKm = Math.round(haversineKmClient(userLat, userLon, ev.lat, ev.lon));
            const magColor =
              ev.mag >= 6.0
                ? 'bg-error text-error-content'
                : ev.mag >= 5.0
                  ? 'bg-warning text-warning-content'
                  : ev.mag >= 4.0
                    ? 'bg-accent/90 text-accent-content'
                    : 'bg-base-300 text-base-content';

            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => onSelect(ev)}
                className={`w-full text-left px-3.5 py-3 min-h-[56px] flex items-start gap-3 transition-colors hover:bg-base-200/60 ${
                  isSel ? 'bg-primary/10 border-l-4 border-l-primary' : ''
                }`}
              >
                <div className={`px-2 py-1.5 rounded font-data text-xs font-semibold shrink-0 text-center min-w-[54px] ${magColor}`}>
                  <div className="text-sm leading-tight">{ev.mag.toFixed(1)}</div>
                  <div className="text-[10px] opacity-85 font-normal">{ev.magType}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate text-base-content">{ev.place}</div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-base-content/70">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatRelativeThaiTime(ev.timeMs)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-data">
                      <MapPin className="w-3 h-3" />
                      ห่าง {distKm.toLocaleString()} กม.
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <span className={`badge badge-xs ${roleMeta.cls}`}>{roleMeta.text}</span>
                    <span className="text-[11px] text-base-content/60 font-data">
                      ลึก {ev.depth.toFixed(0)} กม.
                    </span>
                    <span className="text-[11px] text-base-content/55 font-data">
                      {ev.mergedSources.join(' / ')}
                    </span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
