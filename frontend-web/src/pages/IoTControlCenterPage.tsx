import { Bell, RefreshCw, Volume2, Wifi, WifiOff } from 'lucide-react';
import { useRef, useState } from 'react';
import { formatThaiDateTime } from '../lib/timeFormat';
import type { IoTStatusPayload } from '../types';

export function IoTControlCenterPage({
  iotStatus,
  userLat,
  userLon,
  locationLabel,
  onRefresh,
}: {
  iotStatus: IoTStatusPayload | null;
  userLat: number;
  userLon: number;
  locationLabel: string;
  onRefresh: () => void;
}) {
  const [testLed, setTestLed] = useState<'GREEN' | 'YELLOW' | 'ORANGE' | 'RED' | null>(null);
  const [buzzing, setBuzzing] = useState(false);
  const [lastTestMsg, setLastTestMsg] = useState<string | null>(null);
  const audioRef = useRef<AudioContext | null>(null);

  const effectiveLed = testLed ?? iotStatus?.led ?? 'GREEN';
  const online = iotStatus !== null && !iotStatus.stale;

  const ledColorMap: Record<string, string> = {
    GREEN: '#22c55e',
    YELLOW: '#facc15',
    ORANGE: '#f97316',
    RED: '#ef4444',
  };

  const triggerTestBuzzer = () => {
    try {
      const ctx = audioRef.current ?? new AudioContext();
      audioRef.current = ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      setBuzzing(true);
      osc.start();
      setTimeout(() => {
        osc.stop();
        setBuzzing(false);
      }, 320);
      setLastTestMsg('ทดสอบเสียง Buzzer (880 Hz) ในเบราว์เซอร์เรียบร้อย');
    } catch {
      setLastTestMsg('เบราว์เซอร์บล็อกเสียงอัตโนมัติ กรุณาลองกดอีกครั้ง');
    }
  };

  const triggerTestLed = () => {
    const seq: Array<'GREEN' | 'YELLOW' | 'ORANGE' | 'RED'> = ['GREEN', 'YELLOW', 'ORANGE', 'RED'];
    let i = 0;
    setLastTestMsg('กำลังไล่ไฟทดสอบ LED L0 → L3...');
    const timer = setInterval(() => {
      if (i >= seq.length) {
        clearInterval(timer);
        setTestLed(null);
        setLastTestMsg('ทดสอบไฟ LED เสร็จสมบูรณ์ กลับสู่สถานะจาก API');
      } else {
        setTestLed(seq[i]);
        i += 1;
      }
    }, 350);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-5">
        {/* Hardware Prototype Diagram (ESP32 + OLED + LED + Buzzer) */}
        <section className="ed-card p-6 flex flex-col items-center justify-center gap-4">
          <div className="w-full flex items-center justify-between text-xs">
            <span className="font-semibold text-[#8f1d22] uppercase tracking-wider">
              Virtual Hardware Prototype · ESP32 + OLED + LED + Buzzer
            </span>
            <button
              type="button"
              onClick={onRefresh}
              className="btn btn-xs bg-[#f8f5ef] border-[#e6ddd6] hover:bg-[#fdeae9] gap-1"
            >
              <RefreshCw className="w-3 h-3" /> รีเฟรชสถานะ
            </button>
          </div>

          <div className="w-full max-w-md flex flex-col sm:flex-row items-center justify-around gap-6 py-4">
            {/* ESP32 PCB */}
            <svg viewBox="0 0 180 230" className="w-40 h-52 shrink-0" aria-label="ESP32 DevKit prototype">
              <rect x="20" y="10" width="140" height="210" rx="10" fill="#1e2421" stroke="#374151" strokeWidth="2" />
              {/* Gold pins left/right */}
              {Array.from({ length: 12 }).map((_, i) => (
                <g key={i}>
                  <circle cx="30" cy={28 + i * 16} r="3.2" fill="#eab308" />
                  <circle cx="150" cy={28 + i * 16} r="3.2" fill="#eab308" />
                </g>
              ))}
              {/* RF Shield */}
              <rect x="48" y="28" width="84" height="72" rx="4" fill="#cbd5e1" stroke="#94a3b8" strokeWidth="1.5" />
              <text x="90" y="68" textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155" fontFamily="monospace">
                ESP32
              </text>
              {/* USB Port */}
              <rect x="70" y="196" width="40" height="22" rx="3" fill="#94a3b8" />
              {/* Status LEDs */}
              {(['GREEN', 'YELLOW', 'ORANGE', 'RED'] as const).map((color, idx) => (
                <circle
                  key={color}
                  cx={58 + idx * 21}
                  cy="140"
                  r="6"
                  fill={effectiveLed === color ? ledColorMap[color] : '#374151'}
                  stroke="#111827"
                  strokeWidth="1.2"
                />
              ))}
              <text x="90" y="160" textAnchor="middle" fontSize="8" fill="#cbd5e1" fontFamily="monospace">
                G · Y · O · R
              </text>
            </svg>

            {/* OLED + Buzzer Stack */}
            <div className="space-y-4 w-full max-w-[180px]">
              {/* OLED Screen */}
              <div className="rounded-xl bg-[#0f172a] border-4 border-[#334155] p-3 text-[#38bdf8] font-data shadow-md">
                <div className="text-[10px] opacity-75">OLED 0.96&quot; · API LIVE</div>
                <div className="text-xl font-bold leading-tight mt-0.5">
                  M {iotStatus ? iotStatus.mag.toFixed(1) : '0.0'}
                </div>
                <div className="text-xs font-semibold text-white mt-0.5">
                  {iotStatus?.label ?? 'STANDBY'}
                </div>
                <div className="text-[10px] text-[#94a3b8] mt-1">
                  dist: {iotStatus ? `${Math.round(iotStatus.distKm)} km` : '—'}
                </div>
              </div>

              {/* Piezo Buzzer */}
              <div className="flex items-center gap-3 rounded-xl bg-[#f8f5ef] border border-[#e6ddd6] p-3">
                <div
                  className={`w-11 h-11 rounded-full flex items-center justify-center border-4 transition-all ${
                    buzzing || (iotStatus?.buzzer ?? 0) > 0
                      ? 'bg-[#8f1d22] border-[#fdeae9] text-white scale-105'
                      : 'bg-[#2b2828] border-[#6b5e58] text-white/80'
                  }`}
                >
                  <Volume2 className="w-5 h-5" />
                </div>
                <div className="text-xs">
                  <div className="font-bold text-[#2b2828]">Buzzer</div>
                  <div className="text-[#6b5e58]">
                    {buzzing ? 'กำลังส่งเสียงทดสอบ' : (iotStatus?.buzzer ?? 0) > 0 ? `Level ${iotStatus?.buzzer}` : 'เงียบ (Standby)'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-[#6b5e58] text-center">
            ต้นแบบจำลองเชื่อมต่อ API จริง <code className="font-data">/api/iot/status</code> สำหรับพิกัด {locationLabel} ({userLat.toFixed(2)}, {userLon.toFixed(2)}) — ยังไม่มีฮาร์ดแวร์จริงเชื่อมต่อกับเซิร์ฟเวอร์นี้
          </p>
        </section>

        {/* Status & Controls */}
        <aside className="space-y-4">
          <section className="ed-card p-5 space-y-3">
            <h2 className="font-display font-bold text-lg text-[#2b2828]">สถานะอุปกรณ์</h2>
            <div className="flex items-center gap-2 text-sm font-semibold">
              {online ? (
                <span className="inline-flex items-center gap-1.5 text-[#166534] bg-[#e8f5e9] px-3 py-1 rounded-full">
                  <Wifi className="w-4 h-4" /> เชื่อมต่อข้อมูล API (Fresh)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[#92400e] bg-[#fef3c7] px-3 py-1 rounded-full">
                  <WifiOff className="w-4 h-4" /> ข้อมูลเก่า / รออัปเดต (Stale)
                </span>
              )}
            </div>
            <dl className="text-xs divide-y divide-[#efe9e2] pt-1">
              <div className="py-2 flex justify-between"><dt className="text-[#6b5e58]">สถานะไฟ LED</dt><dd className="font-data font-semibold">{effectiveLed}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[#6b5e58]">ระดับเสียง Buzzer</dt><dd className="font-data font-semibold">{iotStatus?.buzzer ?? 0}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[#6b5e58]">Watch Level</dt><dd className="font-data font-semibold">{iotStatus?.watchLevel ?? '—'}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[#6b5e58]">MMI ที่ตำแหน่งคุณ</dt><dd className="font-data font-semibold">{iotStatus ? iotStatus.mmi.toFixed(1) : '—'}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[#6b5e58]">อัปเดตล่าสุด</dt><dd className="font-data">{iotStatus ? formatThaiDateTime(iotStatus.updatedMs) : '—'}</dd></div>
            </dl>
          </section>

          <section className="ed-card p-5 space-y-3">
            <h2 className="font-display font-bold text-lg text-[#2b2828]">ทดสอบการแจ้งเตือน (ในเบราว์เซอร์)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={triggerTestBuzzer}
                className="btn btn-sm bg-[#fdeae9] hover:bg-[#8f1d22] hover:text-white text-[#8f1d22] border-[#f2cfd0] gap-1.5"
              >
                <Volume2 className="w-4 h-4" /> ทดสอบ Buzzer
              </button>
              <button
                type="button"
                onClick={triggerTestLed}
                className="btn btn-sm bg-[#f8f5ef] hover:bg-[#2b2828] hover:text-white text-[#2b2828] border-[#e6ddd6] gap-1.5"
              >
                <Bell className="w-4 h-4" /> ทดสอบ LED
              </button>
            </div>
            {lastTestMsg && (
              <p className="text-xs text-[#166534] bg-[#e8f5e9] rounded-lg px-3 py-2">
                {lastTestMsg}
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
