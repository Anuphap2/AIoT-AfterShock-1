import { ArrowUpDown, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CountryBadge } from '../components/CountryBadge';
import { formatThaiDateTime } from '../lib/timeFormat';
import type { QuakesResponse, StoredQuake } from '../types';

type SortKey = 'timeMs' | 'mag' | 'depth';

export function EventsListPage({
  quakesData,
  onOpenEventDetail,
}: {
  quakesData: QuakesResponse | null;
  onOpenEventDetail: (q: StoredQuake) => void;
}) {
  const [query, setQuery] = useState('');
  const [minMag, setMinMag] = useState(2.0);
  const [source, setSource] = useState('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('timeMs');
  const [sortDesc, setSortDesc] = useState(true);

  const rows = useMemo(() => {
    const qLower = query.trim().toLowerCase();
    const list = (quakesData?.events ?? []).filter((ev) => {
      if (ev.mag < minMag) return false;
      if (source !== 'ALL' && ev.source !== source && !ev.mergedSources.includes(source)) return false;
      if (qLower && !`${ev.place} ${ev.id} ${ev.source}`.toLowerCase().includes(qLower)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const diff = a[sortKey] - b[sortKey];
      return sortDesc ? -diff : diff;
    });
  }, [quakesData, query, minMag, source, sortKey, sortDesc]);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDesc((d) => !d);
    else {
      setSortKey(k);
      setSortDesc(true);
    }
  };

  return (
    <div className="space-y-4">
      {/* Search & Filters */}
      <div className="ed-card p-4 flex flex-wrap items-center gap-3">
        <label className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#6b5e58] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาสถานที่, ประเทศ, Event ID..."
            className="input input-sm input-bordered w-full pl-9 bg-white border-[#e6ddd6]"
          />
        </label>

        <select
          value={minMag}
          onChange={(e) => setMinMag(Number(e.target.value))}
          className="select select-sm select-bordered bg-white border-[#e6ddd6]"
        >
          <option value={2.0}>ขนาดทั้งหมด (M2+)</option>
          <option value={3.0}>M 3.0+</option>
          <option value={4.0}>M 4.0+</option>
          <option value={5.0}>M 5.0+</option>
        </select>

        <select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className="select select-sm select-bordered bg-white border-[#e6ddd6]"
        >
          <option value="ALL">ทุกแหล่งข้อมูล</option>
          <option value="USGS">USGS</option>
          <option value="EMSC">EMSC</option>
          <option value="TMD">TMD</option>
        </select>

        <span className="text-xs font-data text-[#6b5e58] ml-auto">
          พบ {rows.length} เหตุการณ์
        </span>
      </div>

      {/* Table */}
      <div className="ed-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table table-sm w-full">
            <thead className="bg-[#f8f5ef] text-[#6b5e58] text-[11px] uppercase">
              <tr>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort('timeMs')}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    เวลาเกิดเหตุ <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort('mag')}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    Magnitude <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th>ประเทศ / พื้นที่</th>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort('depth')}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    Depth (กม.) <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th>Role</th>
                <th>หน่วยงาน</th>
                <th className="text-right">รายละเอียด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efe9e2] text-xs">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-[#6b5e58]">
                    ไม่พบเหตุการณ์ที่ตรงกับตัวกรอง
                  </td>
                </tr>
              ) : (
                rows.map((q) => (
                  <tr
                    key={q.id}
                    onClick={() => onOpenEventDetail(q)}
                    className="hover:bg-[#fdeae9]/60 cursor-pointer transition-colors"
                  >
                    <td className="font-data whitespace-nowrap">{formatThaiDateTime(q.timeMs)}</td>
                    <td>
                      <span
                        className={`font-data font-bold px-2 py-0.5 rounded-md ${
                          q.mag >= 5
                            ? 'bg-[#8f1d22] text-white'
                            : q.mag >= 4
                              ? 'bg-[#fdeae9] text-[#8f1d22]'
                              : 'bg-[#f3eee8] text-[#2b2828]'
                        }`}
                      >
                        M {q.mag.toFixed(1)}
                      </span>
                    </td>
                    <td>
                      <div className="space-y-0.5">
                        <CountryBadge
                          place={q.place}
                          lat={q.lat}
                          lon={q.lon}
                          size={18}
                          className="font-semibold text-[#2b2828]"
                        />
                        <div className="text-[11px] text-[#6b5e58]">{q.place}</div>
                      </div>
                    </td>
                    <td className="font-data">{q.depth.toFixed(1)}</td>
                    <td className="capitalize text-[#6b5e58]">{q.role}</td>
                    <td>
                      <span className="font-data text-[10.5px] px-2 py-0.5 rounded-full bg-[#f8f5ef] border border-[#e6ddd6]">
                        {q.mergedSources.join(', ')}
                      </span>
                    </td>
                    <td className="text-right">
                      <span className="text-[#8f1d22] font-semibold">เปิดดู →</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
