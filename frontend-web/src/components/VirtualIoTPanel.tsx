import { Cpu, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import type { IoTStatusPayload, PredictionResult } from '../types';

interface VirtualIoTPanelProps {
  iotStatus: IoTStatusPayload | null;
  prediction: PredictionResult | null;
  mode: 'live' | 'simulation';
  userLat: number;
  userLon: number;
  onRefreshIoT: () => void;
}

const LED_CLASSES = {
  GREEN: 'bg-[#15803d] ring-[#15803d]/30',
  YELLOW: 'bg-[#ca8a04] ring-[#ca8a04]/30',
  ORANGE: 'bg-[#c2410c] ring-[#c2410c]/30',
  RED: 'bg-[#b91c1c] ring-[#b91c1c]/40 animate-pulse',
} as const;

export function VirtualIoTPanel({
  iotStatus,
  prediction,
  mode,
  userLat,
  userLon,
  onRefreshIoT,
}: VirtualIoTPanelProps) {
  const [audioMuted, setAudioMuted] = useState(true);

  // In simulation mode, mirror the active simulated prediction onto the Virtual IoT OLED/LED
  const effectivePayload: IoTStatusPayload =
    mode === 'simulation' && prediction
      ? {
          level: prediction.siteImpact.alertLevel,
          label: prediction.siteImpact.alertLabel,
          led: (['GREEN', 'YELLOW', 'ORANGE', 'RED'] as const)[prediction.siteImpact.alertLevel],
          buzzer: prediction.siteImpact.alertLevel >= 2 ? prediction.siteImpact.alertLevel : 0,
          eventId: prediction.event.id,
          place: prediction.event.place,
          mag: prediction.event.mag,
          magType: prediction.event.magType,
          distKm: prediction.siteImpact.epicentralDistKm,
          mmi: prediction.siteImpact.estimatedMmi,
          asProb24hM4: prediction.mlComparison.hybridProb24hM4,
          updatedMs: Date.now(),
        }
      : iotStatus ?? {
          level: 0,
          label: 'NORMAL',
          led: 'GREEN',
          buzzer: 0,
          eventId: null,
          place: 'No active alert',
          mag: 0,
          magType: '-',
          distKm: 0,
          mmi: 1.0,
          asProb24hM4: 0,
          updatedMs: Date.now(),
        };

  const playTestTone = () => {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = effectivePayload.level >= 3 ? 'sawtooth' : 'sine';
      osc.frequency.value = effectivePayload.level >= 3 ? 880 : effectivePayload.level === 2 ? 660 : 440;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
      setAudioMuted(false);
    } catch {
      // AudioContext blocked or unsupported
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Simulated Hardware Panel */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 pb-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-primary" />
            <h2 className="font-semibold text-base">
              โหนดแจ้งเตือน IoT จำลอง (ESP32 HTTP Polling Node)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={playTestTone}
              className="btn btn-xs btn-outline min-h-8"
              title="ทดสอบเสียง Buzzer ตามระดับความรุนแรงปัจจุบัน"
            >
              {audioMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              ทดสอบเสียง Buzzer
            </button>
            <button
              type="button"
              onClick={onRefreshIoT}
              className="btn btn-xs btn-primary min-h-8"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              ดึงสถานะใหม่
            </button>
          </div>
        </div>

        {/* Simulated 128x64 OLED Display */}
        <div className="bg-[#0d1418] text-[#9be7d8] border-2 border-[#2a3942] rounded-box p-4 font-data text-xs space-y-1.5">
          <div className="flex justify-between border-b border-[#2a3942] pb-1.5 text-[11px]">
            <span>ESP32-AIOT-NODE ({mode.toUpperCase()})</span>
            <span>STATUS: {effectivePayload.label}</span>
          </div>
          <div className="text-base font-bold text-[#e6f9f5]">
            {effectivePayload.eventId
              ? `${effectivePayload.magType} ${effectivePayload.mag.toFixed(1)} | MMI ${effectivePayload.mmi.toFixed(1)}`
              : 'ALL CLEAR | MMI 1.0'}
          </div>
          <div className="truncate text-[#9be7d8]/90">
            LOC: {effectivePayload.place ?? 'ASEAN Monitor'}
          </div>
          <div className="flex justify-between pt-1 text-[11px]">
            <span>DIST: {effectivePayload.distKm.toFixed(1)} km</span>
            <span>AS 24h(M4+): {(effectivePayload.asProb24hM4 * 100).toFixed(1)}%</span>
          </div>
        </div>

        {/* 4-Level LED Indicators */}
        <div className="grid grid-cols-4 gap-2 text-center text-xs">
          {(['GREEN', 'YELLOW', 'ORANGE', 'RED'] as const).map((color, idx) => {
            const active = effectivePayload.led === color;
            const labels = ['ปกติ', 'เฝ้าระวัง', 'เตือนภัย', 'วิกฤต'];
            return (
              <div
                key={color}
                className={`border rounded-box p-2.5 flex flex-col items-center gap-1.5 ${
                  active ? 'border-base-content bg-base-200/80 font-semibold' : 'border-base-300 opacity-55'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full ring-4 ${
                    active ? LED_CLASSES[color] : 'bg-base-300 ring-transparent'
                  }`}
                />
                <span>
                  L{idx}: {labels[idx]}
                </span>
              </div>
            );
          })}
        </div>

        <p className="text-xs text-base-content/75 leading-relaxed">
          บอร์ด ESP32/ESP8266 ยิงคำขอ <code className="font-data">HTTP GET</code> ทุก 15 วินาทีไปยัง Cloudflare Worker โดยไม่ต้องตั้งเซิร์ฟเวอร์ MQTT เอง ดูโค้ดพร้อมแฟลชในโฟลเดอร์ <code className="font-data">firmware/esp32_alert_node/</code>
        </p>
      </section>

      {/* Raw JSON Endpoint Inspector */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 space-y-3">
        <h3 className="font-semibold text-sm">
          Payload จริงที่จ่ายให้บอร์ด IoT (ขนาดกะทัดรัด &lt; 500 bytes)
        </h3>
        <div className="bg-base-200 border border-base-300 rounded px-3 py-2 font-data text-xs break-all">
          GET /api/iot/status?lat={userLat.toFixed(4)}&amp;lon={userLon.toFixed(4)}
        </div>
        <pre className="bg-[#11161a] text-[#dce7ed] rounded-box p-4 text-xs font-data overflow-x-auto leading-relaxed">
          {JSON.stringify(effectivePayload, null, 2)}
        </pre>
      </section>
    </div>
  );
}
