import {
  BellOff,
  BellRing,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Cpu,
  MapPin,
  Radio,
  RefreshCw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { MotionPanel, useMotionAlert } from './MotionMonitor';
import { useI18n } from '../lib/i18n';
import { simulatedDevice } from '../lib/simulatedDevice';
import { formatClockTime } from '../lib/timeFormat';
import type { IoTStatusPayload, PredictionResult } from '../types';
import { DeviceModel } from './DeviceModel';
import { SimulationBanner } from './SimulationBar';

interface VirtualIoTPanelProps {
  iotStatus: IoTStatusPayload | null;
  prediction: PredictionResult | null;
  mode: 'live' | 'simulation';
  userLat: number;
  userLon: number;
  onRefreshIoT: () => void;
  onExitSimulation?: () => void;
}

const ALERT_REASON: Record<string, [th: string, en: string, zh: string]> = {
  SHAKE_CRITICAL: ['แรงสั่นระดับวิกฤตกำลังมาถึงคุณ ส่งเสียงเตือน', 'Severe shaking is on its way to you. Buzzer on.', '强震即将到达您所在位置，蜂鸣器鸣响。'],
  SHAKE_ALERT: ['แรงสั่นชัดเจนกำลังมาถึงคุณ ส่งเสียงเตือน', 'Noticeable shaking is on its way to you. Buzzer on.', '明显震动即将到达您所在位置，蜂鸣器鸣响。'],
  SHAKE_POST_ARRIVAL: ['คลื่นแรงผ่านจุดของคุณไปแล้ว จึงไม่ส่งเสียงเตือน', 'Strong waves have already passed your location, so the buzzer stays off.', '强震波已通过您所在位置，因此不再鸣响。'],
  AFTERSHOCK_ELEVATED: ['โอกาสอาฟเตอร์ช็อกสูงใกล้พิกัด เปิดไฟแดงและส่งเสียงเตือน', 'High aftershock chance near you. Red light and buzzer on.', '附近余震概率高，亮红灯并鸣响。'],
  WATCH_SILENT: ['ระดับเฝ้าระวัง เปิดไฟแสดงสถานะแต่ยังไม่ส่งเสียงดัง', 'Watch level. The light is on and the buzzer stays off.', '关注级别，仅亮灯，不鸣响。'],
  HISTORICAL_SILENT: ['เหตุผ่านมานานกว่า 30 นาทีแล้ว ปิดเสียงอัตโนมัติเพื่อไม่ให้เตือนซ้ำ', 'The event is over 30 minutes old, so the buzzer stays off.', '地震已过去 30 分钟以上，不再重复鸣响。'],
  STALE_OR_NO_DATA: ['ยังไม่ได้รับข้อมูลใหม่ พักเสียงเตือนไว้ชั่วคราว', 'No fresh data yet, so the buzzer is paused.', '暂无最新数据，蜂鸣器已暂停。'],
  NORMAL: ['ไม่มีเหตุที่ต้องส่งเสียงเตือน', 'Nothing to sound an alert for.', '没有需要鸣响的事件。'],
};

const LED_BADGE_MAP: Record<string, { label: [string, string, string]; cls: string }> = {
  GREEN: { label: ['ไฟเขียว · ปกติ', 'Green · Normal', '绿灯 · 正常'], cls: 'bg-[#34C759]/15 text-[#1E7E34] dark:text-[#30D158]' },
  YELLOW: { label: ['ไฟเหลือง · เฝ้าระวัง', 'Yellow · Watch', '黄灯 · 关注'], cls: 'bg-[#FFCC00]/22 text-[#8A5A00] dark:text-[#FFD60A]' },
  ORANGE: { label: ['ไฟส้ม · เตือนภัย', 'Orange · Alert', '橙灯 · 预警'], cls: 'bg-[#FF9500]/18 text-[#B25000] dark:text-[#FF9F0A]' },
  RED: { label: ['ไฟแดง · อันตราย', 'Red · Danger', '红灯 · 危险'], cls: 'bg-[#FF3B30]/16 text-[#D70015] dark:text-[#FF6961]' },
};

export function VirtualIoTPanel({
  iotStatus,
  prediction,
  mode,
  userLat,
  userLon,
  onRefreshIoT,
  onExitSimulation,
}: VirtualIoTPanelProps) {
  const { lang, pick } = useI18n();
  const localAlert = useMotionAlert();
  const [copied, setCopied] = useState(false);

  const effectivePayload: IoTStatusPayload | null =
    mode === 'live'
      ? iotStatus
      : prediction?.mode === 'simulation'
        ? simulatedDevice(prediction)
        : null;

  const hasEvent = !!effectivePayload?.eventId && !effectivePayload.stale;
  const apiLed = hasEvent ? ['GREEN', 'YELLOW', 'ORANGE', 'RED'].indexOf(effectivePayload.led ?? '') : -1;
  const activeLed = localAlert && apiLed !== 3 ? 2 : apiLed;

  const copyPayload = async () => {
    if (!effectivePayload) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(effectivePayload, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const updatedText = effectivePayload?.updatedMs
    ? formatClockTime(effectivePayload.updatedMs, lang)
    : null;

  const endpointUrl =
    mode === 'simulation'
      ? '/api/simulate'
      : `/api/iot/status?lat=${userLat.toFixed(2)}&lon=${userLon.toFixed(2)}&eventId=${
          effectivePayload?.eventId ?? ''
        }`;

  return (
    <div className="max-w-[1280px] mx-auto space-y-4">
      {mode === 'simulation' && onExitSimulation && (
        <SimulationBanner onExitSimulation={onExitSimulation} />
      )}

      {/* Compact Apple-style Title Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-[14px] bg-gradient-to-br from-[#FF453A] to-[#D70015] text-white flex items-center justify-center shadow-[0_8px_18px_-6px_rgba(255,59,48,0.5)] shrink-0">
            <Cpu className="w-5 h-5" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl lg:text-2xl font-bold tracking-[-0.02em] text-base-content">
                {pick('อุปกรณ์เตือนแผ่นดินไหว ESP32', 'ESP32 Seismic Alert Device', 'ESP32 地震预警硬件')}
              </h1>
              <span className="text-xs shrink-0 font-semibold px-2.5 py-0.5 rounded-full bg-base-200 text-base-content">
                {mode === 'simulation'
                  ? pick('ข้อมูลจำลอง', 'Simulated', '模拟数据')
                  : pick('API · ทุก 15 วิ', 'Live · 15s Poll', '实时 · 每15秒')}
              </span>
            </div>
            <p className="text-xs text-secondary-ink">
              {pick(
                'ต้นแบบอุปกรณ์เตือน AIoT (โมเดล 3 มิติ + เซนเซอร์ ADXL345 + ไฟเตือน 4 ระดับ)',
                'AIoT alert prototype (3D model · ADXL345 sensor · 4-level LEDs · piezo buzzer)',
                'AIoT 预警原型（3D 模型 · ADXL345 传感器 · 4级指示灯 · 蜂鸣器）'
              )}
              {updatedText ? ` · ${pick('ตรวจล่าสุด', 'Updated', '更新于')} ${updatedText}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefreshIoT}
          className="ios-press inline-flex items-center gap-1.5 rounded-full bg-base-100 border border-base-300/70 px-4 py-2 text-xs font-semibold text-base-content hover:bg-base-200/70 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5 text-primary" />
          {pick('เช็กสถานะล่าสุด', 'Refresh Status', '刷新状态')}
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 grid min-w-0">
          <DeviceModel activeLed={activeLed} />
        </div>
        <div className="xl:col-span-5 flex flex-col min-w-0 gap-4">
          {mode === 'live' && <MotionPanel />}
          {!effectivePayload || !hasEvent ? (
            <section className="obs-panel p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="w-11 h-11 rounded-2xl bg-warning/15 text-warning flex items-center justify-center shrink-0">
                  <BellOff className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="font-bold text-base text-base-content">
                    {effectivePayload?.stale
                      ? pick('ยังไม่ได้รับข้อมูลใหม่ พักการเตือนชั่วคราว', 'No fresh data yet — alerts paused', '暂无最新数据，已暂停预警')
                      : pick('ยังไม่มีข้อมูลสำหรับเหตุที่เลือก', 'No data for the selected event', '所选地震暂无数据')}
                  </h3>
                  <p className="text-xs sm:text-sm text-secondary-ink mt-0.5">
                    {pick(
                      'พักการเตือนจาก API ระหว่างรอข้อมูลใหม่ เซนเซอร์ที่ตัวเครื่องยังทำงานแยกได้',
                      'API alerts are paused until new data arrives. The on-device sensor still works independently.',
                      '等待新数据时暂停 API 预警，设备本地传感器仍独立运行。'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onRefreshIoT}
                className="ios-press btn btn-sm btn-primary rounded-full px-5 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {pick('ลองใหม่', 'Try again', '重试')}
              </button>
            </section>
          ) : (
            <>
              <section className="obs-panel p-4">
                <div className="flex items-center justify-between gap-2 mb-3 text-sm font-bold">
                  <span>{mode === 'simulation' ? pick('ผลที่จุดติดตั้งอุปกรณ์', 'Impact at Device Site', '设备位置影响') : pick('ข้อมูลเหตุล่าสุดที่อุปกรณ์รับได้', 'Latest Event at Device', '设备收到的最新地震')}</span>
                  {(() => {
                    const ledInfo = LED_BADGE_MAP[effectivePayload.led ?? 'GREEN'] ?? LED_BADGE_MAP.GREEN;
                    return (
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${ledInfo.cls}`}>
                        {pick(ledInfo.label[0], ledInfo.label[1], ledInfo.label[2])}
                      </span>
                    );
                  })()}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center divide-x divide-base-300/60">
                  <div>
                    <div className="text-xs text-secondary-ink">{pick('ขนาด', 'Magnitude', '震级')}</div>
                    <div className="font-data text-base font-bold text-base-content">M {effectivePayload.mag.toFixed(1)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-secondary-ink">{pick('ระดับสั่น (MMI)', 'Shaking (MMI)', '震感 (MMI)')}</div>
                    <div className="font-data text-base font-bold text-primary">{effectivePayload.mmi.toFixed(1)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-secondary-ink">{pick('ระยะห่าง', 'Distance', '距离')}</div>
                    <div className="font-data text-base font-bold text-base-content">{Math.round(effectivePayload.distKm).toLocaleString()} {pick('กม.', 'km', 'km')}</div>
                  </div>
                </div>
              </section>
              <section className="obs-panel overflow-hidden">
                <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                        effectivePayload.shouldAlert
                          ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                          : 'bg-base-200 text-secondary-ink'
                      }`}
                    >
                      {effectivePayload.shouldAlert ? (
                        <BellRing className="w-5 h-5" />
                      ) : (
                        <BellOff className="w-5 h-5" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-secondary-ink">
                        {pick('สถานะการเตือนของอุปกรณ์', 'Device Alert Status', '设备预警状态')}
                      </div>
                      <p className="text-sm font-bold text-base-content">
                        {pick(...(ALERT_REASON[effectivePayload.alertReason ?? 'NORMAL'] ?? ALERT_REASON.NORMAL))}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={copyPayload}
                    className="ios-press inline-flex items-center gap-1.5 rounded-full bg-base-200 hover:bg-base-300/70 px-3.5 py-1.5 text-xs font-semibold text-base-content cursor-pointer shrink-0"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? pick('คัดลอกแล้ว', 'Copied', '已复制') : pick('คัดลอกข้อมูล JSON', 'Copy JSON', '复制 JSON')}</span>
                  </button>
                </div>

                {/* Collapsible Developer JSON Inspector */}
                <details className="group border-t border-base-300/70 bg-base-200/35">
                  <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-semibold text-secondary-ink flex items-center justify-between gap-2 list-none hover:text-base-content">
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Code2 className="w-3.5 h-3.5 text-secondary shrink-0" />
                      <span className="truncate font-data">{mode === 'simulation' ? 'POST' : 'GET'} {endpointUrl}</span>
                    </span>
                    <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180 shrink-0" />
                  </summary>
                  <div className="p-4 pt-2">
                    <pre className="rounded-2xl bg-[#0e1419] text-[#d6e6ec] font-data text-xs p-4 overflow-x-auto max-h-[260px] thin-scroll">
                      {JSON.stringify(effectivePayload, null, 2)}
                    </pre>
                  </div>
                </details>
              </section>
            </>
          )}
          {mode === 'simulation' && hasEvent && effectivePayload && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Feature 1: Auto-Polling */}
              <div className="obs-panel p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-[13px] bg-[#007AFF]/14 text-secondary flex items-center justify-center">
                    <Radio className="w-5 h-5" />
                  </span>
                  <span className="font-data text-xs font-bold px-2 py-0.5 rounded-full bg-[#007AFF]/12 text-secondary">
                    {pick('15 วิ', '15 s', '15 秒')}
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-base-content">{pick('ดึงข้อมูลอัตโนมัติ', 'Automatic updates', '自动获取数据')}</h3>
                  <p className="text-xs text-secondary-ink mt-1 leading-relaxed">
                    {pick('บอร์ดตรวจสถานะเหตุทุก 15 วินาที และส่งค่าแรงสั่นแยกทุกวินาที', 'The board checks for events every 15 seconds and sends its own vibration reading every second.', '设备每 15 秒检查一次地震状态，并每秒发送振动读数。')}
                  </p>
                </div>
              </div>

              {/* Feature 2: Smart Anti-Spam Buzzer */}
              <div className="obs-panel p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-[13px] bg-[#AF52DE]/14 text-[#8A2FB8] dark:text-[#D8A2F0] flex items-center justify-center">
                    <Zap className="w-5 h-5" />
                  </span>
                  <span className="font-data text-xs font-bold px-2 py-0.5 rounded-full bg-[#AF52DE]/12 text-[#8A2FB8] dark:text-[#D8A2F0]">
                    {pick('1× / เหตุ', '1× / event', '1× / 次')}
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-base-content">{pick('กันเสียงดังซ้ำ', 'No repeated alarms', '避免重复鸣响')}</h3>
                  <p className="text-xs text-secondary-ink mt-1 leading-relaxed">
                    {pick('จำรหัสเหตุล่าสุดไว้ เตือนครั้งเดียวต่อเหตุ และปิดเสียงอัตโนมัติเมื่อเกิน 30 นาที', 'It remembers the last event, sounds once per event, and stays quiet after 30 minutes.', '记住最近一次事件，每次事件只鸣响一次，超过 30 分钟自动静音。')}
                  </p>
                </div>
              </div>

              {/* Feature 3: Site-Specific MMI */}
              <div className="obs-panel p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-[13px] bg-[#FF9500]/14 text-[#FF9500] flex items-center justify-center">
                    <MapPin className="w-5 h-5" />
                  </span>
                  <span className="font-data text-xs font-bold px-2 py-0.5 rounded-full bg-[#FF9500]/14 text-[#B25000] dark:text-[#FF9F0A]">
                    MMI {effectivePayload.mmi.toFixed(1)}
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-base-content">{pick('ประเมินเฉพาะจุดตั้ง', 'Estimated for this spot', '按安装位置评估')}</h3>
                  <p className="text-xs text-secondary-ink mt-1 leading-relaxed">
                    {pick('คำนวณแรงสั่นตามพิกัด', 'Shaking calculated for', '按坐标计算震感')} <span className="font-data">{userLat.toFixed(2)}, {userLon.toFixed(2)}</span>{' '}
                    {pick(
                      `ห่าง ${Math.round(effectivePayload.distKm).toLocaleString()} กม.`,
                      `(${Math.round(effectivePayload.distKm).toLocaleString()} km away)`,
                      `距离 ${Math.round(effectivePayload.distKm).toLocaleString()} km`
                    )}
                  </p>
                </div>
              </div>

              {/* Feature 4: Fail-Safe Guard */}
              <div className="obs-panel p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-[13px] bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158] flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5" />
                  </span>
                  <span className="font-data text-xs font-bold px-2 py-0.5 rounded-full bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158]">
                    {effectivePayload.shouldAlert ? pick('ส่งเสียง', 'Sounding', '鸣响') : pick('เงียบ', 'Silent', '静音')}
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-base-content">{pick('เมื่อข้อมูลขาดหาย', 'When data stops', '数据中断时')}</h3>
                  <p className="text-xs text-secondary-ink mt-1 leading-relaxed">
                    {pick('เมื่อข้อมูลเหตุล่าช้า บอร์ดพักการเตือนจาก API ส่วนการตรวจแรงสั่นในพื้นที่ยังทำงานได้', 'If event data is late, API alerts pause and the local vibration sensor keeps working.', '地震数据延迟时暂停 API 预警，本地振动检测仍继续工作。')}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
