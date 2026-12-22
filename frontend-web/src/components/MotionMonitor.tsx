import { Activity, BellRing, Radio, RadioTower } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { API_BASE } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface Reading {
  deviceId: string;
  measuredMs: number;
  x: number;
  y: number;
  z: number;
  rmsMg: number;
  peakMg: number;
  thresholdMg: number;
  alert: boolean;
  buzzerNoise: boolean;
}

const MotionContext = createContext<{ readings: Reading[]; connected: boolean }>({
  readings: [], connected: false,
});

export function MotionProvider({ live, children }: { live: boolean; children: ReactNode }) {
  const [readings, setReadings] = useState<Reading[]>([]);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!live) return;
    const url = new URL(API_BASE + '/api/iot/motion', location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    let socket: WebSocket;
    let stopped = false;
    let retry = 1000;
    let timer: number;
    let expiry: number;
    function connect() {
      socket = new WebSocket(url);
      socket.onopen = () => {
        if (stopped) return;
        setConnected(true);
        retry = 1000;
      };
      socket.onmessage = ({ data }) => {
        if (stopped) return;
        let sample: Reading;
        try { sample = JSON.parse(data); } catch { return; }
        const age = Date.now() - sample.measuredMs;
        if (!Number.isFinite(age) || age >= 5000 || age < -2500) return;
        setReadings(prev => {
          const last = prev.at(-1);
          if (last && sample.measuredMs <= last.measuredMs) return prev;
          if (!last || sample.measuredMs - last.measuredMs > 2500) return [sample];
          return [...prev.filter(r => sample.measuredMs - r.measuredMs < 30000), sample].slice(-31);
        });
        window.clearTimeout(expiry);
        expiry = window.setTimeout(() => setReadings([]), 5000 - Math.max(0, age));
      };
      socket.onclose = () => {
        if (stopped) return;
        setConnected(false);
        setReadings([]);
        window.clearTimeout(expiry);
        timer = window.setTimeout(connect, retry);
        retry = Math.min(30000, retry * 2);
      };
    }
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
      socket.close();
      setReadings([]);
      setConnected(false);
    };
  }, [live]);
  return <MotionContext.Provider value={{ readings: live ? readings : [], connected: live && connected }}>
    {children}
  </MotionContext.Provider>;
}

export function useMotionAlert() {
  return useContext(MotionContext).readings.at(-1)?.alert === true;
}

export function MotionBanner({ onInspect }: { onInspect: () => void }) {
  const latest = useContext(MotionContext).readings.at(-1);
  const { pick } = useI18n();
  if (!latest?.alert) return null;
  return (
    <div role="alert" className="mx-3 mt-2 rounded-xl bg-orange-100 text-orange-950 px-4 py-2 flex gap-3 items-center text-xs shrink-0">
      <BellRing size={19} className="shrink-0" />
      <span className="flex-1 font-semibold">
        {pick('ตรวจพบแรงสั่นที่เครื่อง', 'Vibration at device', '设备检测到振动')} {latest.deviceId}
        {' · '}{pick('ยังไม่ยืนยันว่าเป็นแผ่นดินไหว', 'Earthquake not confirmed', '尚未确认地震')}
      </span>
      <button onClick={onInspect} type="button" className="underline cursor-pointer font-bold">{pick('ดูกราฟ', 'View graph', '查看图表')}</button>
    </div>
  );
}

export function MotionPanel() {
  const { readings, connected } = useContext(MotionContext);
  const { pick } = useI18n();
  const latest = readings.at(-1);
  const threshold = latest?.thresholdMg ?? 60;
  const max = Math.max(threshold * 1.5, ...readings.map(r => r.rmsMg * 1.15));
  const y = (mg: number) => 106 - 96 * mg / max;
  const points = readings.map(r =>
    [396 - (latest!.measuredMs - r.measuredMs) / 30000 * 392, y(r.rmsMg)].join(',')
  ).join(' ');
  const color = latest?.alert ? '#f97316' : '#0d9488';

  return (
    <section className="obs-panel p-5 flex flex-col gap-3 min-w-0" aria-label="ADXL345">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold">
          <Activity size={19} className="text-teal-600" />
          {pick('แรงสั่นที่ตัวเครื่อง', 'Local vibration', '设备振动')}
        </h2>
        <span className={`inline-flex items-center gap-1 text-[11px] font-semibold rounded-full px-2.5 py-1 ${latest ? 'text-teal-700 bg-teal-100' : 'text-secondary-ink bg-base-200'}`}>
          <Radio size={14} />{latest ? pick('สด · 1 วิ', 'Live · 1s', '实时 · 1秒') :
            connected ? pick('รอเซนเซอร์', 'Waiting for sensor', '等待传感器') : pick('กำลังเชื่อมต่อ', 'Connecting', '正在连接')}
        </span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div>
          <div className="text-xs text-secondary-ink">{pick('ระดับสั่นสะเทือนตอนนี้ (RMS)', 'Current Vibration (RMS)', '当前振动强度 (RMS)')}</div>
          <div className="text-3xl font-bold tabular-nums" style={{ color }}>
            {latest?.rmsMg.toFixed(1) ?? '—'} <span className="text-sm font-medium">mg</span>
          </div>
        </div>
        <div className="text-right text-xs text-secondary-ink">
          <div className="font-data">{pick('สูงสุด', 'Peak', '峰值')} {latest?.peakMg.toFixed(1) ?? '—'} mg</div>
          {latest && <div>{latest.deviceId} · {new Date(latest.measuredMs).toLocaleTimeString()}</div>}
        </div>
      </div>
      <div>
        <div className="relative bg-base-200/60 rounded-xl overflow-hidden">
          <svg viewBox="0 0 400 115" preserveAspectRatio="none" className="w-full h-32" role="img" aria-label={pick('ค่า RMS ย้อนหลัง 30 วินาที','30 second RMS history','最近30秒 RMS')}>
            {[10,34,58,82,106].map(v => <path key={v} d={`M0 ${v}h400`} stroke="currentColor" opacity=".09" />)}
            {latest && <>
              <path d={`M0 ${y(threshold)}h400`} stroke="#f97316" strokeDasharray="5 4" />
              <polyline points={points} stroke={color} strokeWidth="2.5" fill="none" strokeLinejoin="round" />
              <circle cx={396} cy={y(latest.rmsMg)} r="3.5" fill={color} />
            </>}
          </svg>
          {!latest && <div className="absolute inset-0 grid place-content-center text-center px-4 gap-2 text-xs text-secondary-ink">
            <RadioTower className="mx-auto" size={24} />
            {pick('ยังไม่ได้รับค่าใหม่จาก ADXL345', 'No fresh ADXL345 readings', '暂无最新 ADXL345 数据')}
          </div>}
        </div>
        <div className="flex justify-between text-[11px] text-secondary-ink mt-1">
          <span>{pick('30 วิที่แล้ว', '−30 s', '30秒前')}</span>
          {latest && <span className="text-orange-600 dark:text-orange-400">{pick('เส้นเตือนสั่น', 'Alert line', '预警线')} {threshold} mg</span>}
          <span>{pick('ตอนนี้', 'Now', '现在')}</span>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(['x','y','z'] as const).map(axis => <div key={axis} className="rounded-xl px-3 py-2 bg-base-200/70">
          <div className="text-[11px] font-semibold text-secondary-ink">{axis.toUpperCase()} · mg</div>
          <div className="font-data text-sm font-semibold">{latest?.[axis].toFixed(1) ?? '—'}</div>
        </div>)}
      </div>
      {latest?.alert && <div role="alert" className="text-sm font-bold rounded-xl bg-orange-100 text-orange-900 px-3 py-2">
        {pick('ตรวจพบแรงสั่นต่อเนื่องที่เครื่อง ยังไม่ยืนยันว่าเป็นแผ่นดินไหว', 'Sustained vibration at device. Earthquake not confirmed.', '检测到持续振动，尚未确认地震。')}
      </div>}
      <p className="text-[11px] text-secondary-ink leading-relaxed">
        {latest?.buzzerNoise ? pick('เสียงเตือนกำลังดัง จึงข้ามการวัดรอบนี้ชั่วคราว', 'Buzzer active; pausing vibration check briefly.', '蜂鸣器响铃中，暂时跳过本次检测。') :
          pick('วัดแรงสั่น 3 ทิศทาง · แจ้งเตือนเมื่อกราฟเกินเส้นส้มติดต่อกัน 2 วินาที (การขยับเครื่องอาจทำให้เตือนได้)',
            '3-axis sensor · Alerts if shaking stays above the orange line for 2s (moving the box can also trigger it).',
            '三轴振动检测 · 曲线连续 2 秒超过橙色线即触发提醒（移动设备也可能触发）。')}
      </p>
    </section>
  );
}
