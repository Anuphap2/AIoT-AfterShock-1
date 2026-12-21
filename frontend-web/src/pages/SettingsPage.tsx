import { Database, MapPin, Server } from 'lucide-react';
import type { HealthResponse } from '../lib/api';
import { formatThaiDateTime } from '../lib/timeFormat';

export function SettingsPage({
  locationLabel,
  userLat,
  userLon,
  health,
  onOpenLocation,
}: {
  locationLabel: string;
  userLat: number;
  userLon: number;
  health: HealthResponse | null;
  onOpenLocation: () => void;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <section className="ed-card p-5 space-y-4">
        <h2 className="font-display font-bold text-lg text-[#2b2828] flex items-center gap-2">
          <MapPin className="w-5 h-5 text-[#8f1d22]" /> ตำแหน่งอ้างอิงเริ่มต้น
        </h2>
        <div className="rounded-xl bg-[#f8f5ef] border border-[#e6ddd6] p-4 space-y-1 text-sm">
          <div className="font-bold text-[#2b2828]">{locationLabel}</div>
          <div className="font-data text-xs text-[#6b5e58]">
            Lat: {userLat.toFixed(4)}° · Lon: {userLon.toFixed(4)}°
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenLocation}
          className="btn btn-sm bg-[#8f1d22] hover:bg-[#74161a] text-white border-none"
        >
          เปลี่ยนตำแหน่งพื้นที่
        </button>
      </section>

      <section className="ed-card p-5 space-y-3 text-xs">
        <h2 className="font-display font-bold text-lg text-[#2b2828] flex items-center gap-2">
          <Server className="w-5 h-5 text-[#8f1d22]" /> สถานะ Backend API (<code className="font-data text-sm">/api/health</code>)
        </h2>
        <dl className="divide-y divide-[#efe9e2]">
          <div className="py-2 flex justify-between"><dt className="text-[#6b5e58]">สถานะ</dt><dd className="font-semibold text-[#166534]">{health?.status ?? '—'}</dd></div>
          <div className="py-2 flex justify-between"><dt className="text-[#6b5e58]">โมเดลหลัก</dt><dd className="font-data font-medium">{health?.model ?? '—'}</dd></div>
          <div className="py-2 flex justify-between"><dt className="text-[#6b5e58]">Mc Estimated</dt><dd className="font-data">{health?.mcEstimated ?? '—'}</dd></div>
          <div className="py-2 flex justify-between"><dt className="text-[#6b5e58]">จำนวนเหตุการณ์ในฐานข้อมูล</dt><dd className="font-data font-bold">{health?.storedEvents ?? '—'}</dd></div>
          <div className="py-2 flex justify-between">
            <dt className="text-[#6b5e58]">Ingestion ล่าสุด</dt>
            <dd className="font-data">{health?.lastIngestion ? formatThaiDateTime(health.lastIngestion.ranAtMs) : '—'}</dd>
          </div>
        </dl>
        {health?.lastIngestion && (
          <div className="flex flex-wrap gap-2 pt-1">
            <span className="px-2 py-0.5 rounded-full bg-[#f8f5ef] border border-[#e6ddd6] font-data">
              USGS: {health.lastIngestion.counts.usgs}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#f8f5ef] border border-[#e6ddd6] font-data">
              EMSC: {health.lastIngestion.counts.emsc}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#f8f5ef] border border-[#e6ddd6] font-data">
              TMD: {health.lastIngestion.counts.tmd}
            </span>
          </div>
        )}
      </section>

      <section className="ed-card p-5 lg:col-span-2 space-y-2 text-xs text-[#6b5e58]">
        <h2 className="font-display font-bold text-base text-[#2b2828] flex items-center gap-2">
          <Database className="w-4 h-4 text-[#8f1d22]" /> ขอบเขตทางวิทยาศาสตร์และความถูกต้องของข้อมูล
        </h2>
        <p className="leading-relaxed">
          ระบบนี้เป็นต้นแบบด้าน <strong>Earthquake Monitoring</strong>, <strong>Aftershock Forecasting</strong> และ{' '}
          <strong>Seismic Impact Estimation</strong> ที่ใช้ข้อมูลเปิดจริงจาก USGS, EMSC และกรมอุตุนิยมวิทยา (TMD) —
          ไม่ใช่ระบบทำนายแผ่นดินไหวล่วงหน้า และไม่ใช่คำเตือนแผ่นดินไหวอย่างเป็นทางการจากหน่วยงานรัฐ
        </p>
      </section>
    </div>
  );
}
