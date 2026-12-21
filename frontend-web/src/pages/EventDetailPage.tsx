import { ArrowLeft, ExternalLink, MapPin } from 'lucide-react';
import { useState } from 'react';
import { CountryBadge } from '../components/CountryBadge';
import { formatThaiDateTime } from '../lib/timeFormat';
import type { PredictionResult, StoredQuake } from '../types';

type DetailTab = 'overview' | 'waves' | 'impact' | 'json';

export function EventDetailPage({
  event,
  prediction,
  onBack,
  onOpenAftershock,
}: {
  event: StoredQuake | null;
  prediction: PredictionResult | null;
  onBack: () => void;
  onOpenAftershock: () => void;
}) {
  const [tab, setTab] = useState<DetailTab>('overview');

  if (!event) {
    return (
      <div className="ed-card p-10 text-center space-y-3">
        <p className="text-sm text-[#6b5e58]">ยังไม่ได้เลือกเหตุการณ์</p>
        <button type="button" onClick={onBack} className="btn btn-sm bg-[#8f1d22] text-white border-none">
          กลับหน้ารายการเหตุการณ์
        </button>
      </div>
    );
  }

  const pred = prediction?.event.id === event.id ? prediction : null;

  return (
    <div className="space-y-5">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6b5e58] hover:text-[#8f1d22] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          กลับหน้ารายการ
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAftershock}
            className="btn btn-sm bg-[#8f1d22] hover:bg-[#74161a] text-white border-none rounded-[10px]"
          >
            วิเคราะห์ Aftershock Forecast
          </button>
          {event.detailUrl && (
            <a
              href={event.detailUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm bg-white border-[#e6ddd6] hover:bg-[#fdeae9] rounded-[10px] gap-1"
            >
              แหล่งข้อมูลต้นฉบับ <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Main Summary Card matching Mockup Page 3 */}
      <section className="ed-card p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6">
        <div className="flex flex-col justify-between gap-3 lg:border-r lg:border-[#e6ddd6] lg:pr-6">
          <div>
            <div className="text-xs uppercase tracking-wider text-[#6b5e58] font-medium">
              Magnitude ({event.magType})
            </div>
            <div className="font-display font-bold text-5xl text-[#8f1d22] leading-tight tabular-nums">
              M {event.mag.toFixed(1)}
            </div>
          </div>
          <div className="space-y-1">
            <CountryBadge
              place={event.place}
              lat={event.lat}
              lon={event.lon}
              size={24}
              showCode
              className="text-base font-bold text-[#2b2828]"
            />
            <p className="text-xs text-[#6b5e58]">{event.place}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#6b5e58]">ความลึก (Depth)</div>
            <div className="font-data text-lg font-semibold">{event.depth.toFixed(1)} กม.</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#6b5e58]">ละติจูด (Lat)</div>
            <div className="font-data text-lg font-semibold">{event.lat.toFixed(4)}°</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#6b5e58]">ลองจิจูด (Lon)</div>
            <div className="font-data text-lg font-semibold">{event.lon.toFixed(4)}°</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#6b5e58]">เวลาเกิดเหตุ</div>
            <div className="font-data text-sm font-medium mt-0.5">{formatThaiDateTime(event.timeMs)}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#6b5e58]">แหล่งข้อมูล</div>
            <div className="font-medium mt-0.5">{event.mergedSources.join(' · ')}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#6b5e58]">สถานะข้อมูล</div>
            <div className="font-medium mt-0.5">
              {event.isProvisional ? 'เบื้องต้น (Provisional)' : 'ตรวจสอบแล้ว (Reviewed)'}
            </div>
          </div>
        </div>
      </section>

      {/* Tabs matching Mockup Page 3 */}
      <div className="ed-card overflow-hidden">
        <div className="flex border-b border-[#e6ddd6] overflow-x-auto no-scrollbar px-4">
          {([
            ['overview', 'ภาพรวม'],
            ['waves', 'เวลาคลื่น P/S (AK135)'],
            ['impact', 'ผลกระทบ & รัศมี'],
            ['json', 'ข้อมูลดิบ (JSON)'],
          ] as Array<[DetailTab, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                tab === id
                  ? 'border-[#8f1d22] text-[#8f1d22]'
                  : 'border-transparent text-[#6b5e58] hover:text-[#2b2828]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-5">
          {tab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div className="rounded-xl bg-[#f8f5ef] border border-[#e6ddd6] p-4 space-y-2">
                <h3 className="font-bold text-[#2b2828]">ข้อมูลเพิ่มเติม (Metadata)</h3>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between"><dt className="text-[#6b5e58]">Event ID</dt><dd className="font-data">{event.id}</dd></div>
                  <div className="flex justify-between"><dt className="text-[#6b5e58]">Cluster ID</dt><dd className="font-data">{event.clusterId ?? '—'}</dd></div>
                  <div className="flex justify-between"><dt className="text-[#6b5e58]">บทบาท (Role)</dt><dd className="capitalize">{event.role}</dd></div>
                  <div className="flex justify-between"><dt className="text-[#6b5e58]">ลักษณะความลึก</dt><dd>{event.depth <= 70 ? 'ตื้น (Shallow)' : event.depth <= 300 ? 'ปานกลาง (Intermediate)' : 'ลึก (Deep)'}</dd></div>
                </dl>
              </div>
              <div className="rounded-xl bg-[#fdeae9]/60 border border-[#f2cfd0] p-4 space-y-2">
                <h3 className="font-bold text-[#8f1d22] flex items-center gap-1.5">
                  <MapPin className="w-4 h-4" />
                  หมายเหตุความถูกต้องของข้อมูล
                </h3>
                <p className="text-xs text-[#4a3233] leading-relaxed">
                  ข้อมูลพิกัด ขนาด และความลึกมาจากแหล่งเปิดจริง ({event.mergedSources.join(', ')}).
                  ไม่มีการแสดงกราฟคลื่น Seismogram จำลองแทนข้อมูลจากสถานีตรวจวัดจริง
                </p>
              </div>
            </div>
          )}

          {tab === 'waves' && (
            pred ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-xl bg-[#f8f5ef] border border-[#e6ddd6] p-4">
                  <div className="text-xs text-[#6b5e58]">ระยะห่างแนวราบถึงคุณ</div>
                  <div className="font-data text-2xl font-bold text-[#2b2828]">
                    {Math.round(pred.siteImpact.epicentralDistKm).toLocaleString()} กม.
                  </div>
                </div>
                <div className="rounded-xl bg-[#f8f5ef] border border-[#e6ddd6] p-4">
                  <div className="text-xs text-[#6b5e58]">เวลาเดินทางคลื่น P (ทฤษฎี AK135)</div>
                  <div className="font-data text-2xl font-bold text-[#2563eb]">
                    {pred.siteImpact.pWaveSec.toFixed(1)} วินาที
                  </div>
                </div>
                <div className="rounded-xl bg-[#fdeae9] border border-[#f2cfd0] p-4">
                  <div className="text-xs text-[#8f1d22]">เวลาเดินทางคลื่น S (ทฤษฎี AK135)</div>
                  <div className="font-data text-2xl font-bold text-[#8f1d22]">
                    {pred.siteImpact.sWaveSec.toFixed(1)} วินาที
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[#6b5e58]">กำลังคำนวณเวลาเดินทางคลื่นเชิงทฤษฎีจาก API...</p>
            )
          )}

          {tab === 'impact' && (
            pred ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div className="rounded-xl bg-[#f8f5ef] p-3.5 border border-[#e6ddd6]">
                  <div className="text-[#6b5e58]">MMI ที่ตำแหน่งคุณ</div>
                  <div className="font-display text-2xl font-bold text-[#2b2828]">{pred.siteImpact.mmiRoman}</div>
                  <div className="text-[#6b5e58]">{pred.siteImpact.mmiRangeLabel}</div>
                </div>
                <div className="rounded-xl bg-[#f8f5ef] p-3.5 border border-[#e6ddd6]">
                  <div className="text-[#6b5e58]">Vs30 / Site Class</div>
                  <div className="font-data text-xl font-bold">{Math.round(pred.siteImpact.vs30)} m/s</div>
                  <div>{pred.siteImpact.siteClass}</div>
                </div>
                <div className="rounded-xl bg-[#f8f5ef] p-3.5 border border-[#e6ddd6]">
                  <div className="text-[#6b5e58]">Aftershock Zone</div>
                  <div className="font-data text-xl font-bold">{Math.round(pred.radii.aftershockZoneKm)} กม.</div>
                </div>
                <div className="rounded-xl bg-[#f8f5ef] p-3.5 border border-[#e6ddd6]">
                  <div className="text-[#6b5e58]">Rupture Length</div>
                  <div className="font-data text-xl font-bold">{pred.radii.ruptureLengthKm.toFixed(1)} กม.</div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[#6b5e58]">กำลังโหลดข้อมูลผลกระทบ...</p>
            )
          )}

          {tab === 'json' && (
            <pre className="bg-[#2b2828] text-[#f8f5ef] rounded-xl p-4 text-xs font-data overflow-x-auto max-h-96">
              {JSON.stringify(event, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
