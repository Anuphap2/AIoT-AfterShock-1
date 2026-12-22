import { Box, ChevronDown, Cable, Maximize, Minimize, Minus, Plus, RotateCcw, Rotate3D, Waves } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../lib/i18n';
import type { createDeviceViewer } from '../lib/deviceViewer';

const sensor = 'ADXL345_Sensor';
const iconButton = 'ios-press grid place-items-center w-9 h-9 cursor-pointer rounded-full bg-base-100/90 text-base-content shadow-sm hover:text-secondary';

export function DeviceModel({ activeLed }: { activeLed: number }) {
  const { pick } = useI18n();
  const panel = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<Awaited<ReturnType<typeof createDeviceViewer>>>(undefined);
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const [part, setPart] = useState('assembled');
  const wiring = part === 'Wiring' || part.startsWith('Cable_');
  const assembled = part === 'assembled' || wiring;
  const view = wiring ? 'Wiring' : assembled ? 'assembled' : '';
  const [fullscreen, setFullscreen] = useState(false);
  const ready = status === 'ready';
  const parts = [
    ['assembled', pick('ประกอบแล้ว', 'Assembled', '组装图')],
    ['Wiring', pick('วงจรภายใน', 'Wiring', '内部接线')],
    ['', pick('แยกชิ้นส่วน', 'Exploded', '爆炸图')],
    ['Layer1_Cover', pick('1 · ฝาใสและสกรู', '1 · Cover & screws', '1 · 透明盖和螺丝')],
    ['Layer2_TopShell', pick('2 · กรอบบน', '2 · Upper frame', '2 · 上壳')],
    ['Layer3_Components', pick('3 · ไฟและเสียง', '3 · LEDs & buzzer', '3 · 指示灯和蜂鸣器')],
    ['Layer4_Boards', pick('4 · แผงวงจร', '4 · Boards', '4 · 电路板')],
    ['Layer5_BottomBase', pick('5 · ฐานกล่อง', '5 · Base', '5 · 底座')],
    [sensor, 'ADXL345'],
  ];

  const bundles = [
    ['Wiring', pick('ทั้งหมด', 'All', '全部')],
    ['Cable_Power', pick('ไฟเลี้ยง', 'Power', '电源')],
    ['Cable_I2C', 'I²C'],
    ['Cable_Control', pick('ควบคุม', 'Control', '控制')],
  ];

  const wireKey = [
    ['Cable_Power', '#dc3539', '3V3'],
    ['Cable_Power', '#20252f', 'GND'],
    ['Cable_I2C', '#16b4d9', 'SDA · 21'],
    ['Cable_I2C', '#efb726', 'SCL · 22'],
    ['Cable_Control', '#945ad7', 'BUZ · 14'],
    ['Cable_Control', '#fc7d24', 'MUTE · 13'],
  ];

  useEffect(() => {
    const controller = new AbortController();
    const el = canvas.current!;
    setStatus('loading');
    const syncFullscreen = () => setFullscreen(document.fullscreenElement === panel.current);
    document.addEventListener('fullscreenchange', syncFullscreen, { signal: controller.signal });
    import('../lib/deviceViewer')
      .then(({ createDeviceViewer }) => {
        if (!controller.signal.aborted) return createDeviceViewer(el, controller.signal, assembled);
      })
      .then(api => {
        if (!api || controller.signal.aborted) return;
        viewer.current = api;
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('fallback');
      });
    return () => {
      controller.abort();
      viewer.current = undefined;
    };
  }, [assembled]);

  useEffect(() => {
    if (ready) viewer.current?.show(part === 'assembled' ? '' : part);
  }, [part, ready]);

  useEffect(() => {
    if (ready) viewer.current?.setLed(activeLed);
  }, [activeLed, ready]);

  function select(value: string) {
    if (value === part) viewer.current?.show(value === 'assembled' ? '' : value);
    setPart(value);
  }

  return (
    <section ref={panel} className="obs-panel @container min-w-0 flex flex-col gap-3 p-4 sm:p-5 fullscreen:rounded-none fullscreen:overflow-auto">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold">
          <span className="grid place-items-center w-7 h-7 rounded-lg bg-secondary/15 text-secondary">
            <Box size={17} />
          </span>
          {pick('โมเดล 3 มิติ', '3D prototype', '3D 原型')}
        </h2>
        {status !== 'fallback' && (
          <label className="relative text-xs font-semibold">
            <select
              aria-label={pick('เลือกชั้นโมเดล', 'Select layer', '选择层')}
              className="appearance-none rounded-full bg-base-200 cursor-pointer pl-3 pr-7 py-2 max-w-[145px]"
              value={assembled || !part ? 'layers' : part}
              onChange={event => select(event.target.value)}
            >
              <option value="layers" disabled>{pick('เลือกชิ้นส่วน', 'Inspect part', '选择部件')}</option>
              {parts.slice(3).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" size={15} />
          </label>
        )}
      </div>
      {status !== 'fallback' && (
        <div className="ios-segmented shrink-0" role="group" aria-label={pick('มุมมอง', 'Views', '视图')}>
          {parts.slice(0, 3).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={view === value}
              data-active={view === value}
              className="ios-segmented-item flex-1 text-[12px] font-semibold py-1.5"
              onClick={() => select(value)}>{label}</button>
          ))}
        </div>
      )}
      <div className="relative flex-1 min-h-[335px] sm:min-h-[390px] @min-[720px]:min-h-[min(52vh,570px)] rounded-2xl overflow-hidden bg-[radial-gradient(ellipse_at_center,#fafbfe,#e1e7ef)] dark:bg-[radial-gradient(ellipse_at_center,#404955,#212732)]">
        {ready && wiring && (
          <div className="absolute z-10 inset-x-1 top-2 flex justify-center gap-1 pr-8 text-[11px]">
            {bundles.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={key === part} onClick={() => select(key)}
                className={`px-2.5 py-2 cursor-pointer rounded-full font-semibold shadow-sm ${key === part ? 'bg-secondary text-white' : 'bg-base-100'}`}>
                {label}
              </button>
            ))}
          </div>
        )}
        {!ready && <img src={assembled ? '/models/esp32-assembled.webp' : '/models/esp32.webp'} className="absolute inset-0 size-full object-contain p-2" alt={pick('ต้นแบบ ESP32', 'ESP32 prototype', 'ESP32 原型')} />}
        <canvas
          ref={canvas}
          className="absolute inset-0 size-full cursor-grab active:cursor-grabbing"
          aria-label={pick('โมเดล ESP32 ลากเพื่อหมุน', 'Drag to rotate ESP32 model', '拖动旋转 ESP32 模型')}
        />
        {ready && (
          <>
            <div className="absolute right-2 top-2 flex flex-col gap-1.5">
              {document.fullscreenEnabled && (
                <button type="button" className={iconButton}
                  aria-label={fullscreen ? pick('ออกจากเต็มจอ', 'Exit fullscreen', '退出全屏') : pick('เต็มจอ', 'Fullscreen', '全屏')}
                  onClick={() => fullscreen ? document.exitFullscreen() : panel.current?.requestFullscreen()}>
                  {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
                </button>
              )}
              <button type="button" className={iconButton} aria-label={pick('คืนมุมมอง', 'Reset view', '重置视图')} onClick={() => select(part)}>
                <RotateCcw size={17} />
              </button>
            </div>
            <div className="absolute right-2 bottom-2 flex flex-col gap-1.5">
              <button type="button" className={iconButton} aria-label={pick('ขยาย', 'Zoom in', '放大')} onClick={() => viewer.current?.zoom(1.25)}><Plus size={18} /></button>
              <button type="button" className={iconButton} aria-label={pick('ย่อ', 'Zoom out', '缩小')} onClick={() => viewer.current?.zoom(.8)}><Minus size={18} /></button>
            </div>
            <span className="pointer-events-none absolute bottom-3 left-3 flex gap-1 items-center text-[11px] text-slate-600 dark:text-slate-200">
              <Rotate3D size={15} />{pick('ลากเพื่อหมุน', 'Drag to rotate', '拖动旋转')}
            </span>
          </>
        )}
      </div>
      {ready && wiring && (
        <div className="flex flex-wrap justify-center items-center gap-x-3 gap-y-1 text-[11px] font-data">
          {wireKey.filter(([group]) => part === 'Wiring' || part === group).map(([, color, name]) => (
            <span key={name} className="inline-flex items-center gap-1.5">
              <span className="rounded-full h-1 w-4 ring-1 ring-base-content/15" style={{ backgroundColor: color }} />
              {name}
            </span>
          ))}
          {part === 'Cable_Control' && <span>LED · 25 / 26 / 33 / 27</span>}
        </div>
      )}
      <a className="inline-flex gap-2 items-center justify-center rounded-xl bg-base-200 text-xs py-2.5 font-semibold hover:text-secondary"
        href="/models/wiring.html" target="_blank" rel="noopener noreferrer">
        <Cable size={16} />{pick('ผังต่อสายและตำแหน่งขา GPIO', 'Wiring and GPIO guide (Thai)', '接线与引脚指南（泰语）')}
      </a>
      <div className="flex items-center gap-2.5">
        <span className="grid place-items-center rounded-xl size-9 bg-teal-500/15 text-teal-600 dark:text-teal-300 shrink-0"><Waves size={19} /></span>
        <div className="flex-1">
          <h3 className="text-xs font-bold">{pick('เซนเซอร์วัดแรงสั่น 3 แกน', '3-axis accelerometer', '三轴加速度计')} ADXL345</h3>
          <p className="text-[11px] text-secondary-ink">{pick('วัดแรงสั่นในพื้นที่และส่งค่าจากบอร์ดผ่าน Wi-Fi', 'Local measurements over Wi-Fi.', '在设备 OLED 和串口查看数据。')}</p>
        </div>
        {ready && (
          <button type="button" onClick={() => select(part === sensor ? 'assembled' : sensor)}
            className="ios-press cursor-pointer rounded-full text-xs font-semibold px-3 py-2 bg-secondary/10 text-secondary">
            {part === sensor ? pick('ดูทั้งเครื่อง', 'Show device', '查看整机') : pick('ดูเซนเซอร์', 'Inspect', '查看传感器')}
          </button>
        )}
      </div>
    </section>
  );
}
