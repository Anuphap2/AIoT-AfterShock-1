import { Clock, Database, Radio } from 'lucide-react';
import type { QuakesResponse, StoredQuake } from '../types';

interface QuakeFeedProps {
  data: QuakesResponse | null;
  loading: boolean;
  selectedId: string | null;
  onSelect: (q: StoredQuake) => void;
}

const ROLE_LABELS: Record<StoredQuake['role'], { text: string; cls: string }> = {
  mainshock: { text: 'Mainshock ชั่วคราว', cls: 'badge-error badge-outline' },
  aftershock: { text: 'Aftershock', cls: 'badge-warning badge-outline' },
  foreshock: { text: 'Foreshock', cls: 'badge-info badge-outline' },
  unclassified: { text: 'ยังจำแนกไม่ได้', cls: 'badge-ghost' },
};

function formatThaiTime(ms: number): string {
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(ms));
}

export function QuakeFeed({ data, loading, selectedId, onSelect }: QuakeFeedProps) {
  const counts = data?.cumulativeCounts24h;

  return (
    <aside className="bg-base-100 border border-base-300 rounded-box flex flex-col h-full max-h-[545px]">
      <div className="px-4 py-2.5 border-b border-base-300 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-primary" />
          <h2 className="font-semibold text-sm sm:text-base">เหตุการณ์ล่าสุดในอาเซียน</h2>
        </div>
        {data && (
          <span className="font-data text-xs text-base-content/70">
            Mc ≈ {data.mcEstimated.toFixed(1)}
          </span>
        )}
      </div>

      {counts && (
        <div className="px-4 py-2.5 border-b border-base-300 bg-base-200/50">
          <div className="grid grid-cols-4 gap-1.5 text-center">
            <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
              <div className="text-[11px] text-base-content/70">M ≥ 2</div>
              <div className="font-data font-semibold text-sm">{counts.m2Plus}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
              <div className="text-[11px] text-base-content/70">M ≥ 3</div>
              <div className="font-data font-semibold text-sm">{counts.m3Plus}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
              <div className="text-[11px] text-base-content/70">M ≥ 4</div>
              <div className="font-data font-semibold text-sm">{counts.m4Plus}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-1.5 py-1">
              <div className="text-[11px] text-base-content/70">M ≥ 5</div>
              <div className="font-data font-semibold text-sm text-error">{counts.m5Plus}</div>
            </div>
          </div>
          <p className="text-[11px] text-base-content/65 mt-1.5 leading-snug">
            ยอดสะสม 24 ชม. ที่เครือข่ายตรวจพบ (ยอดซ้อนกัน ห้ามนำมาบวกกัน)
          </p>
        </div>
      )}

      {data?.stale && (
        <div className="px-4 py-1.5 bg-warning/15 text-warning text-xs flex items-center gap-1.5 border-b border-base-300">
          <Database className="w-3.5 h-3.5 shrink-0" />
          <span>กำลังแสดงข้อมูลสำรองล่าสุดจากฐานข้อมูล D1</span>
        </div>
      )}

      <div className="overflow-y-auto divide-y divide-base-300 flex-1">
        {loading && !data ? (
          <div className="p-6 text-center text-sm text-base-content/70">
            กำลังดึงข้อมูลจาก USGS / EMSC / TMD...
          </div>
        ) : (data?.events.length ?? 0) === 0 ? (
          <div className="p-6 text-center text-sm text-base-content/70">
            ไม่พบเหตุการณ์แผ่นดินไหวในช่วงเวลาที่เลือก ลองกดปุ่มซิงก์หรือเปิดโหมดจำลองเหตุการณ์
          </div>
        ) : (
          data?.events.map((ev) => {
            const isSel = ev.id === selectedId;
            const roleMeta = ROLE_LABELS[ev.role] ?? ROLE_LABELS.unclassified;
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
                className={`w-full text-left px-3.5 py-2.5 min-h-[44px] flex items-start gap-3 transition-colors hover:bg-base-200/70 ${
                  isSel ? 'bg-primary/10 border-l-3 border-l-primary' : ''
                }`}
              >
                <div className={`px-2 py-1 rounded font-data text-xs font-semibold shrink-0 text-center min-w-[54px] ${magColor}`}>
                  <div>{ev.mag.toFixed(1)}</div>
                  <div className="text-[10px] opacity-85 font-normal">{ev.magType}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{ev.place}</div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-base-content/70">
                    <span className="inline-flex items-center gap-1 font-data">
                      <Clock className="w-3 h-3" />
                      {formatThaiTime(ev.timeMs)}
                    </span>
                    <span className="font-data">ลึก {ev.depth.toFixed(1)} กม.</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span className={`badge badge-xs ${roleMeta.cls}`}>{roleMeta.text}</span>
                    <span className="badge badge-xs badge-ghost font-data">
                      {ev.mergedSources.join('+')}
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
