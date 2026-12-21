import { ArrowRight, Filter } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CountryBadge } from '../components/CountryBadge';
import { SeismicMap, type MapClickMode } from '../components/SeismicMap';
import { formatThaiDateTime, formatThaiShortTime } from '../lib/timeFormat';
import type { PredictionResult, QuakesResponse, StoredQuake } from '../types';

export function LiveMonitorPage({
  quakesData,
  selectedQuake,
  prediction,
  userLat,
  userLon,
  locationLabel,
  mapClickMode,
  onChangeClickMode,
  onSelectQuake,
  onOpenEventDetail,
  onChangeUserLocation,
}: {
  quakesData: QuakesResponse | null;
  selectedQuake: StoredQuake | null;
  prediction: PredictionResult | null;
  userLat: number;
  userLon: number;
  locationLabel: string;
  mapClickMode: MapClickMode;
  onChangeClickMode: (m: MapClickMode) => void;
  onSelectQuake: (q: StoredQuake) => void;
  onOpenEventDetail: (q: StoredQuake) => void;
  onChangeUserLocation: (lat: number, lon: number, label?: string) => void;
}) {
  const [hoursFilter, setHoursFilter] = useState<number>(168);
  const [minMag, setMinMag] = useState<number>(2.0);
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');

  const filtered = useMemo(() => {
    const cutoff = Date.now() - hoursFilter * 3600_000;
    return (quakesData?.events ?? []).filter((q) => {
      if (q.timeMs < cutoff) return false;
      if (q.mag < minMag) return false;
      if (sourceFilter !== 'ALL' && !q.mergedSources.includes(sourceFilter) && q.source !== sourceFilter) {
        return false;
      }
      return true;
    });
  }, [quakesData, hoursFilter, minMag, sourceFilter]);

  const active = selectedQuake ?? filtered[0] ?? null;

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="ed-card p-3.5 flex flex-wrap items-center gap-3 text-xs">
        <div className="inline-flex items-center gap-1.5 font-semibold text-[#8f1d22]">
          <Filter className="w-4 h-4" />
          <span>ตัวกรอง:</span>
        </div>

        <label className="inline-flex items-center gap-1.5">
          <span className="text-[#6b5e58]">ช่วงเวลา</span>
          <select
            value={hoursFilter}
            onChange={(e) => setHoursFilter(Number(e.target.value))}
            className="select select-xs select-bordered bg-white border-[#e6ddd6]"
          >
            <option value={24}>24 ชม.</option>
            <option value={72}>3 วัน</option>
            <option value={168}>7 วัน</option>
            <option value={720}>30 วัน</option>
          </select>
        </label>

        <label className="inline-flex items-center gap-1.5">
          <span className="text-[#6b5e58]">ขนาด (M)</span>
          <select
            value={minMag}
            onChange={(e) => setMinMag(Number(e.target.value))}
            className="select select-xs select-bordered bg-white border-[#e6ddd6]"
          >
            <option value={2.0}>ทั้งหมด (M2+)</option>
            <option value={3.0}>M 3.0+</option>
            <option value={4.0}>M 4.0+</option>
            <option value={5.0}>M 5.0+</option>
          </select>
        </label>

        <label className="inline-flex items-center gap-1.5">
          <span className="text-[#6b5e58]">แหล่งข้อมูล</span>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="select select-xs select-bordered bg-white border-[#e6ddd6]"
          >
            <option value="ALL">ทั้งหมด</option>
            <option value="USGS">USGS</option>
            <option value="EMSC">EMSC</option>
            <option value="TMD">TMD</option>
          </select>
        </label>

        <span className="ml-auto font-data text-[#6b5e58]">
          แสดง {filtered.length} / {quakesData?.events.length ?? 0} เหตุการณ์
        </span>
      </div>

      {/* 3-Column Live Monitor Matching Mockup Page 2 */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)_minmax(0,0.75fr)] gap-4 items-stretch">
        {/* Map */}
        <div className="min-w-0">
          <SeismicMap
            quakes={filtered}
            selectedQuakeId={active?.id ?? null}
            prediction={prediction}
            userLat={userLat}
            userLon={userLon}
            locationLabel={locationLabel}
            clickMode={mapClickMode}
            onChangeClickMode={onChangeClickMode}
            onSelectQuake={onSelectQuake}
            onChangeUserLocation={onChangeUserLocation}
          />
        </div>

        {/* Event List */}
        <div className="ed-card p-3.5 flex flex-col min-w-0 max-h-[540px]">
          <div className="pb-2.5 border-b border-[#e6ddd6] flex items-center justify-between">
            <h2 className="font-display font-bold text-base text-[#2b2828]">
              รายการเหตุการณ์
            </h2>
            <span className="text-[11px] font-data text-[#6b5e58]">{filtered.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto thin-scroll divide-y divide-[#efe9e2] mt-1">
            {filtered.map((q) => {
              const sel = active?.id === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onSelectQuake(q)}
                  className={`w-full text-left py-2.5 px-2 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    sel ? 'bg-[#fdeae9]' : 'hover:bg-[#f8f5ef]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-data text-xs font-bold text-[#8f1d22]">
                        M {q.mag.toFixed(1)}
                      </span>
                      <CountryBadge
                        place={q.place}
                        lat={q.lat}
                        lon={q.lon}
                        size={16}
                        className="text-xs font-semibold text-[#2b2828]"
                      />
                    </div>
                    <div className="text-[10.5px] text-[#6b5e58] truncate">{q.place}</div>
                  </div>
                  <span className="text-[10.5px] font-data text-[#6b5e58] shrink-0">
                    {formatThaiShortTime(q.timeMs)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Event Quick Detail */}
        <aside className="ed-card p-4 flex flex-col justify-between gap-4 min-w-0">
          {active ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8f1d22]">
                  รายละเอียดเหตุการณ์
                </span>
                <span className="text-[10px] font-data px-2 py-0.5 rounded-full bg-[#fdeae9] text-[#8f1d22]">
                  {active.source}
                </span>
              </div>

              <div>
                <div className="font-display font-bold text-4xl text-[#8f1d22] leading-none">
                  M {active.mag.toFixed(1)}
                </div>
                <div className="mt-2">
                  <CountryBadge
                    place={active.place}
                    lat={active.lat}
                    lon={active.lon}
                    size={22}
                    showCode
                    className="text-sm font-bold text-[#2b2828]"
                  />
                </div>
                <p className="text-xs text-[#6b5e58] mt-1">{active.place}</p>
              </div>

              <dl className="divide-y divide-[#efe9e2] text-xs">
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[#6b5e58]">ละติจูด</dt>
                  <dd className="font-data font-medium">{active.lat.toFixed(3)}°</dd>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[#6b5e58]">ลองจิจูด</dt>
                  <dd className="font-data font-medium">{active.lon.toFixed(3)}°</dd>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[#6b5e58]">ความลึก</dt>
                  <dd className="font-data font-medium">{active.depth.toFixed(1)} กม.</dd>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[#6b5e58]">เวลาเกิดเหตุ</dt>
                  <dd className="font-data font-medium text-right">{formatThaiDateTime(active.timeMs)}</dd>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[#6b5e58]">บทบาท (Role)</dt>
                  <dd className="font-medium capitalize">{active.role}</dd>
                </div>
                {prediction?.event.id === active.id && (
                  <div className="py-2 flex justify-between gap-2">
                    <dt className="text-[#6b5e58]">ระยะห่างจากคุณ</dt>
                    <dd className="font-data font-semibold text-[#8f1d22]">
                      {Math.round(prediction.siteImpact.epicentralDistKm).toLocaleString()} กม.
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-[#6b5e58]">
              เลือกเหตุการณ์จากแผนที่หรือรายการ
            </div>
          )}

          {active && (
            <button
              type="button"
              onClick={() => onOpenEventDetail(active)}
              className="w-full btn btn-sm bg-[#8f1d22] hover:bg-[#74161a] text-white border-none rounded-[10px] gap-1.5"
            >
              ดูรายละเอียดทั้งหมด
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
