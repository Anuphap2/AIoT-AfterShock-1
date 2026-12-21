import { Bell, CheckCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AlertsResponse, HealthResponse } from '../lib/api';
import { formatThaiDateTime } from '../lib/timeFormat';

const PREF_KEY = 'earthquake_monitor_alert_prefs_v1';

interface AlertPrefs {
  mag4Enabled: boolean;
  near100Enabled: boolean;
  dailySummary: boolean;
}

export function AlertCenterPage({
  alerts,
  health,
}: {
  alerts: AlertsResponse | null;
  health: HealthResponse | null;
}) {
  const [prefs, setPrefs] = useState<AlertPrefs>(() => {
    try {
      const raw = localStorage.getItem(PREF_KEY);
      if (raw) return JSON.parse(raw) as AlertPrefs;
    } catch {
      // ignore
    }
    return { mag4Enabled: true, near100Enabled: true, dailySummary: false };
  });

  useEffect(() => {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-5">
      {/* Real Alerts History from /api/alerts */}
      <section className="ed-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-lg text-[#2b2828]">
              ประวัติการแจ้งเตือนจริง (<code className="font-data text-sm">/api/alerts</code>)
            </h2>
            <p className="text-xs text-[#6b5e58]">
              แจ้งเตือนที่ยังใช้งานอยู่: {alerts?.activeCount ?? 0} รายการ
            </p>
          </div>
          <Bell className="w-5 h-5 text-[#8f1d22]" />
        </div>

        {!alerts || alerts.alerts.length === 0 ? (
          <div className="rounded-xl bg-[#e8f5e9]/70 border border-[#c8e6c9] p-6 text-center space-y-1.5">
            <CheckCircle2 className="w-8 h-8 text-[#166534] mx-auto" />
            <p className="text-sm font-semibold text-[#166534]">ไม่มีการแจ้งเตือนระดับสูงในขณะนี้</p>
            <p className="text-xs text-[#166534]/80">ระบบกำลังเฝ้าติดตามฟีด USGS / EMSC / TMD อย่างต่อเนื่อง</p>
          </div>
        ) : (
          <div className="divide-y divide-[#efe9e2]">
            {alerts.alerts.map((a) => (
              <div key={a.alertId} className="py-3 flex items-start justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold text-[#8f1d22]">{a.level}</span>
                  <div className="font-semibold text-[#2b2828] mt-0.5">
                    {a.title ?? a.place ?? 'เหตุการณ์แจ้งเตือน'}
                  </div>
                  {a.message && <p className="text-[#6b5e58] mt-0.5">{a.message}</p>}
                </div>
                <span className="font-data text-[#6b5e58] shrink-0">
                  {formatThaiDateTime(a.createdAtMs)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Alert Threshold Toggles & Channel Status */}
      <aside className="space-y-4">
        <section className="ed-card p-5 space-y-3">
          <h2 className="font-display font-bold text-lg text-[#2b2828]">ตั้งค่าการแจ้งเตือน (ในเครื่อง)</h2>
          <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
            <span>เมื่อเกิดแผ่นดินไหว ≥ M 4.0</span>
            <input
              type="checkbox"
              className="toggle toggle-sm toggle-primary"
              checked={prefs.mag4Enabled}
              onChange={(e) => setPrefs((p) => ({ ...p, mag4Enabled: e.target.checked }))}
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
            <span>เมื่ออยู่ในรัศมีที่กำหนด (100 กม.)</span>
            <input
              type="checkbox"
              className="toggle toggle-sm toggle-primary"
              checked={prefs.near100Enabled}
              onChange={(e) => setPrefs((p) => ({ ...p, near100Enabled: e.target.checked }))}
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm cursor-pointer">
            <span>สรุปเหตุการณ์ประจำวัน (Daily Report)</span>
            <input
              type="checkbox"
              className="toggle toggle-sm toggle-primary"
              checked={prefs.dailySummary}
              onChange={(e) => setPrefs((p) => ({ ...p, dailySummary: e.target.checked }))}
            />
          </label>
        </section>

        <section className="ed-card p-5 space-y-2.5 text-xs">
          <h2 className="font-display font-bold text-base text-[#2b2828]">ช่องทางการแจ้งเตือนฝั่งเซิร์ฟเวอร์</h2>
          <div className="flex justify-between items-center py-1">
            <span>Discord Webhook</span>
            <span className={health?.notificationChannels?.discord ? 'text-[#166534] font-semibold' : 'text-[#6b5e58]'}>
              {health?.notificationChannels?.discord ? 'เชื่อมต่อแล้ว' : 'ยังไม่ตั้งค่า'}
            </span>
          </div>
          <div className="flex justify-between items-center py-1">
            <span>LINE Notify / Messaging</span>
            <span className={health?.notificationChannels?.line ? 'text-[#166534] font-semibold' : 'text-[#6b5e58]'}>
              {health?.notificationChannels?.line ? 'เชื่อมต่อแล้ว' : 'ยังไม่ตั้งค่า'}
            </span>
          </div>
        </section>
      </aside>
    </div>
  );
}
