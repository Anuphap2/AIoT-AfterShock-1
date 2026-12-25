import { Box, Check, ChevronDown, Cable, Maximize, Minimize, Minus, Plus, RotateCcw, Rotate3D, Waves } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../lib/i18n';
import type { createDeviceViewer } from '../lib/deviceViewer';

const sensor = 'ADXL345_Sensor';
const iconButton = 'ios-press grid place-items-center w-11 h-11 cursor-pointer rounded-full bg-base-100/90 text-base-content shadow-sm hover:text-secondary';

const startWith3d = () =>
  window.matchMedia('(min-width: 768px)').matches &&
  !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

export function DeviceModel({ activeLed }: { activeLed: number }) {
  const { pick } = useI18n();
  const panel = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<Awaited<ReturnType<typeof createDeviceViewer>>>(undefined);
  // The model is 2-3 MB, so phones and data savers start with the picture and load it on request.
  const [wanted, setWanted] = useState(startWith3d);
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const [part, setPart] = useState('assembled');
  const wiring = part === 'Wiring' || part.startsWith('Cable_');
  const assembled = part === 'assembled' || wiring;
  const view = wiring ? 'Wiring' : assembled ? 'assembled' : '';
  const [fullscreen, setFullscreen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const ready = status === 'ready';
  const inspectParts = [
    ['Layer1_Cover', pick('1 · ฝาใสและสกรู', '1 · Cover & screws', '1 · 透明盖和螺丝')],
    ['Layer2_TopShell', pick('2 · กรอบบน', '2 · Upper frame', '2 · 上壳')],
    ['Layer3_Components', pick('3 · ไฟและเสียง', '3 · LEDs & buzzer', '3 · 指示灯和蜂鸣器')],
    ['Layer4_Boards', pick('4 · แผงวงจร', '4 · Boards', '4 · 电路板')],
    ['Layer5_BottomBase', pick('5 · ฐานกล่อง', '5 · Base', '5 · 底座')],
    [sensor, 'ADXL345'],
  ];
  const parts = [
    ['assembled', pick('ประกอบแล้ว', 'Assembled', '组装图')],
    ['Wiring', pick('วงจรภายใน', 'Wiring', '内部接线')],
    ['', pick('แยกชิ้นส่วน', 'Exploded', '爆炸图')],
    ...inspectParts,
  ];
  const activePartLabel = inspectParts.find(([value]) => value === part)?.[1];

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
    if (!wanted) return;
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
  }, [assembled, wanted]);

  useEffect(() => {
    if (ready) viewer.current?.show(part === 'assembled' ? '' : part);
  }, [part, ready]);

  useEffect(() => {
    if (ready) viewer.current?.setLed(activeLed);
  }, [activeLed, ready]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  function select(value: string) {
    if (value === part) viewer.current?.show(value === 'assembled' ? '' : value);
    setPart(value);
    setWanted(true);
    setMenuOpen(false);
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
          <div ref={menuRef} className="relative text-xs font-semibold">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(open => !open)}
              className={`ios-press flex items-center gap-1.5 rounded-full cursor-pointer pl-3 pr-2.5 min-h-11 max-w-[160px] transition-colors border ${
                activePartLabel
                  ? 'bg-secondary/10 border-secondary/30 text-secondary'
                  : 'bg-base-200/80 border-base-300/60 text-base-content hover:bg-base-200'
              }`}
            >
              <span className="truncate">{activePartLabel ?? pick('เลือกชิ้นส่วน', 'Inspect part', '选择部件')}</span>
              <ChevronDown
                size={15}
                className={`shrink-0 transition-transform duration-200 ${menuOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {menuOpen && (
              <div
                role="listbox"
                aria-label={pick('เลือกชิ้นส่วน', 'Inspect part', '选择部件')}
                className="absolute right-0 top-full z-30 mt-2 w-48 origin-top-right rounded-2xl border border-base-300/60 bg-base-100/95 p-1.5 shadow-xl backdrop-blur-md"
              >
                <div className="px-2.5 pb-1.5 pt-1 text-xs font-semibold tracking-wide text-base-content/50">
                  {pick('เลือกชิ้นส่วน', 'Inspect part', '选择部件')}
                </div>
                <div className="flex flex-col gap-0.5">
                  {inspectParts.map(([value, label]) => {
                    const selected = part === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => select(value)}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                          selected
                            ? 'bg-secondary/12 font-semibold text-secondary'
                            : 'font-medium text-base-content hover:bg-base-200/80'
                        }`}
                      >
                        <span className="truncate">{label}</span>
                        {selected && <Check size={14} className="shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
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
          <div className="absolute z-10 inset-x-1 top-2 flex justify-center gap-1 pr-8 text-xs">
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
          role="img"
          aria-hidden={!ready}
          aria-label={pick('โมเดล ESP32 ลากเพื่อหมุน', 'Drag to rotate ESP32 model', '拖动旋转 ESP32 模型')}
        />
        {!wanted && (
          <button
            type="button"
            onClick={() => setWanted(true)}
            className="ios-press absolute inset-x-0 bottom-4 mx-auto w-fit inline-flex items-center gap-2 rounded-full bg-[#0062cc] text-white px-5 min-h-11 text-sm font-semibold shadow-lg cursor-pointer"
          >
            <Rotate3D size={18} />
            {pick('เปิดโมเดล 3 มิติ (ราว 3 MB)', 'Open 3D model (about 3 MB)', '打开 3D 模型（约 3 MB）')}
          </button>
        )}
        {wanted && status === 'loading' && (
          <span role="status" className="absolute bottom-3 inset-x-0 text-center text-xs text-slate-600 dark:text-slate-200">
            {pick('กำลังโหลดโมเดล...', 'Loading model...', '正在加载模型...')}
          </span>
        )}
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
            <span className="pointer-events-none absolute bottom-3 left-3 flex gap-1 items-center text-xs text-slate-600 dark:text-slate-200">
              <Rotate3D size={15} />{pick('ลากเพื่อหมุน', 'Drag to rotate', '拖动旋转')}
            </span>
          </>
        )}
      </div>
      {ready && wiring && (
        <div className="flex flex-wrap justify-center items-center gap-x-3 gap-y-1 text-xs font-data">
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
          <p className="text-xs text-secondary-ink">{pick('วัดแรงสั่นในพื้นที่และส่งค่าจากบอร์ดผ่าน Wi-Fi', 'Local measurements over Wi-Fi.', '在设备 OLED 和串口查看数据。')}</p>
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
