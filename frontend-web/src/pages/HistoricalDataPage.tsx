import { Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CountryBadge } from '../components/CountryBadge';
import { formatThaiDateTime } from '../lib/timeFormat';
import type { QuakesResponse, StoredQuake } from '../types';

export function HistoricalDataPage({
  quakesData,
  onOpenEventDetail,
}: {
  quakesData: QuakesResponse | null;
  onOpenEventDetail: (q: StoredQuake) => void;
}) {
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [minMag, setMinMag] = useState(2.0);

  const events = useMemo(() => {
    return (quakesData?.events ?? []).filter((e) => {
      if (e.mag < minMag) return false;
      if (sourceFilter !== 'ALL' && e.source !== sourceFilter && !e.mergedSources.includes(sourceFilter)) {
        return false;
      }
      return true;
    });
  }, [quakesData, sourceFilter, minMag]);

  const bySource = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const e of events) {
      counts[e.source] = (counts[e.source] ?? 0) + 1;
    }
    return counts;
  }, [events]);

  const exportCsv = () => {
    const header = ['id', 'time_iso', 'mag', 'mag_type', 'depth_km', 'lat', 'lon', 'source', 'role', 'place'];
    const lines = events.map((e) =>
      [
        e.id,
        new Date(e.timeMs).toISOString(),
        e.mag.toFixed(2),
        e.magType,
        e.depth.toFixed(1),
        e.lat.toFixed(4),
        e.lon.toFixed(4),
        e.source,
        e.role,
        `"${e.place.replace(/"/g, '""')}"`,
      ].join(',')
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `earthquake-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="ed-card p-4 flex flex-wrap items-center gap-3">
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="select select-sm select-bordered bg-white border-[#e6ddd6]"
        >
          <option value="ALL">ทุกหน่วยงาน</option>
          <option value="USGS">USGS</option>
          <option value="EMSC">EMSC</option>
          <option value="TMD">TMD</option>
        </select>

        <select
          value={minMag}
          onChange={(e) => setMinMag(Number(e.target.value))}
          className="select select-sm select-bordered bg-white border-[#e6ddd6]"
        >
          <option value={2.0}>M 2.0+</option>
          <option value={3.0}>M 3.0+</option>
          <option value={4.0}>M 4.0+</option>
          <option value={5.0}>M 5.0+</option>
        </select>

        <div className="flex flex-wrap gap-2 text-xs">
          {Object.entries(bySource).map(([src, cnt]) => (
            <span key={src} className="px-2.5 py-1 rounded-full bg-[#f8f5ef] border border-[#e6ddd6] font-data">
              {src}: <strong>{cnt}</strong>
            </span>
          ))}
        </div>

        <button
          type="button"
          onClick={exportCsv}
          disabled={events.length === 0}
          className="ml-auto btn btn-sm bg-[#8f1d22] hover:bg-[#74161a] text-white border-none gap-1.5"
        >
          <Download className="w-4 h-4" /> ส่งออก CSV ({events.length})
        </button>
      </div>

      <div className="ed-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table table-sm w-full">
            <thead className="bg-[#f8f5ef] text-[11px] uppercase text-[#6b5e58]">
              <tr>
                <th>เวลาเกิดเหตุ</th>
                <th>ขนาด (M)</th>
                <th>ประเทศ / พื้นที่</th>
                <th>ความลึก (กม.)</th>
                <th>หน่วยงาน</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efe9e2] text-xs">
              {events.map((e) => (
                <tr
                  key={e.id}
                  onClick={() => onOpenEventDetail(e)}
                  className="hover:bg-[#fdeae9]/60 cursor-pointer"
                >
                  <td className="font-data whitespace-nowrap">{formatThaiDateTime(e.timeMs)}</td>
                  <td className="font-data font-bold text-[#8f1d22]">M {e.mag.toFixed(1)}</td>
                  <td>
                    <CountryBadge place={e.place} lat={e.lat} lon={e.lon} size={16} className="font-semibold" />
                    <span className="text-[#6b5e58] ml-1.5 text-[11px]">{e.place}</span>
                  </td>
                  <td className="font-data">{e.depth.toFixed(1)}</td>
                  <td className="font-data">{e.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
