import { ChevronLeft, ChevronRight, FlaskConical, Play, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { useDialog } from '../lib/useDialog';
import { SafetyPictogram } from './SafetyPictogram';

interface SimulationGuideModalProps {
  open: boolean;
  onClose: () => void;
}

function SlideAnimation({ step }: { step: 1 | 2 | 3 }) {
  const { pick } = useI18n();
  if (step === 1) {
    return (
      <div className="h-36 rounded-[22px] bg-base-200/80 border border-base-300/60 flex items-center justify-center p-4 overflow-hidden">
        <svg viewBox="0 0 240 110" className="w-full h-full max-w-[230px]" aria-hidden="true">
          {/* Mini map grid */}
          <rect x="8" y="10" width="128" height="90" rx="14" fill="#E8F1F5" className="dark:fill-[#1A242D]" />
          <path d="M8 55 H136 M72 10 V100" stroke="currentColor" strokeOpacity="0.08" strokeWidth="1.5" />
          {/* Pulsing red epicenter pin */}
          <circle cx="72" cy="54" r="24" fill="#FF3B30" fillOpacity="0.16" className="seismic-pulse-ring" style={{ transformOrigin: '72px 54px' }} />
          <circle cx="72" cy="54" r="8" fill="#FF3B30" stroke="#FFFFFF" strokeWidth="2.5" />
          <rect x="44" y="68" width="56" height="16" rx="8" fill="#1C1C1E" />
          <text x="72" y="80" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700">M 6.3</text>

          {/* Mini right control panel with animated slider */}
          <rect x="148" y="10" width="84" height="90" rx="14" fill="var(--ios-surface)" stroke="var(--ios-hairline)" />
          <rect x="158" y="24" width="46" height="6" rx="3" fill="currentColor" opacity="0.2" />
          <rect x="158" y="39" width="64" height="6" rx="3" fill="#FF3B30" opacity="0.22" />
          <circle cx="194" cy="42" r="5.5" fill="#FF3B30" className="picto-step-away" />
          <rect x="158" y="56" width="64" height="6" rx="3" fill="currentColor" opacity="0.12" />
          <rect x="158" y="72" width="64" height="18" rx="9" fill="#FF3B30" />
          <text x="190" y="84" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="700">{pick('คำนวณ', 'Run', '计算')}</text>
        </svg>
      </div>
    );
  }

  if (step === 2) {
    return (
      <div className="h-36 rounded-[22px] bg-base-200/80 border border-base-300/60 flex flex-col items-center justify-center gap-2.5 p-4 overflow-hidden">
        <svg viewBox="0 0 240 84" className="w-full h-24 max-w-[230px]" aria-hidden="true">
          {/* Expanding Blue P-Wave & Red S-Wave */}
          <circle
            cx="74"
            cy="42"
            r="34"
            fill="none"
            stroke="#0284c7"
            strokeWidth="2.2"
            strokeDasharray="6 4"
            className="picto-crouch-pulse"
            style={{ transformOrigin: '74px 42px' }}
          />
          <circle
            cx="74"
            cy="42"
            r="22"
            fill="#FF3B30"
            fillOpacity="0.14"
            stroke="#FF3B30"
            strokeWidth="2.5"
            className="picto-calm-breathe"
            style={{ transformOrigin: '74px 42px' }}
          />
          <circle cx="74" cy="42" r="6" fill="#FF3B30" stroke="#FFFFFF" strokeWidth="2" />
          {/* Dashed travel path to user */}
          <line x1="82" y1="42" x2="178" y2="42" stroke="#0f5c63" strokeWidth="1.8" strokeDasharray="4 4" />
          {/* User Pin */}
          <circle cx="186" cy="42" r="7" fill="#34C759" stroke="#FFFFFF" strokeWidth="2.5" />
          <text x="186" y="64" textAnchor="middle" fill="currentColor" fontSize="12" fontWeight="700">
            {pick('จุดของคุณ', 'You', '您')}
          </text>
        </svg>
        <div className="inline-flex items-center gap-2 rounded-full bg-base-100 border border-base-300/70 px-3 py-1 shadow-sm">
          <span className="w-6 h-6 rounded-full bg-brand text-white flex items-center justify-center picto-crouch-pulse">
            <Play className="w-3 h-3 ml-0.5 fill-current" />
          </span>
          <span className="text-xs font-bold text-base-content">{pick('กดปุ่มนี้เพื่อเริ่มปล่อยคลื่น', 'Press this to start the waves', '点击此处开始释放地震波')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="h-36 rounded-[22px] bg-base-200/80 border border-base-300/60 flex items-center justify-center gap-4 p-4">
      <SafetyPictogram pose="drop" className="w-16 h-16" />
      <SafetyPictogram pose="stay-away" className="w-16 h-16" />
      <SafetyPictogram pose="calm" className="w-16 h-16" />
    </div>
  );
}

export function SimulationGuideModal({ open, onClose }: SimulationGuideModalProps) {
  const { pick } = useI18n();
  const [pageIndex, setPageIndex] = useState(0);

  const slides = [
    {
      step: 1 as const,
      title: pick('ปักจุด & ปรับขนาด', 'Pin Epicenter & Set Magnitude', '设置震中与震级'),
      desc: pick(
        'เลือกจุดบนแผนที่ หรือปรับความแรง ความลึก และรอยเลื่อนในแท็บ "ปรับค่า"',
        'Search or tap on the map, or tune strength, depth, and fault type in Settings',
        '搜索或点击地图定位震中，在“参数”标签统一调整震级、深度与断层类型'
      ),
    },
    {
      step: 2 as const,
      title: pick('กดปุ่มเล่นเพื่อปล่อยคลื่น', 'Press Play to Release Waves', '点击播放释放地震波'),
      desc: pick(
        'กดเล่นใต้แผนที่ ปรับความเร็วได้ 1× / 5× / 15×',
        'Press Play under the map and adjust speed (1× / 5× / 15×)',
        '点击地图下方播放键，支持 1× / 5× / 15× 倍速切换'
      ),
    },
    {
      step: 3 as const,
      title: pick('ดูไทม์ไลน์ & ผลกระทบ', 'Timeline & Safety Verdict', '查看时间线与震感评估'),
      desc: pick(
        'สลับแท็บ "ไทม์ไลน์" และ "ผลประเมิน" ด้านบนได้ทันที',
        'Switch straight to the Timeline and Verdict tabs at the top',
        '直接点击顶部“时间轴”与“评估”标签查看结果'
      ),
    },
  ];

  useEffect(() => {
    if (open) setPageIndex(0);
  }, [open]);

  const dialogRef = useDialog(open, onClose);
  if (!open) return null;

  const slide = slides[pageIndex];
  const isFirst = pageIndex === 0;
  const isLast = pageIndex === slides.length - 1;

  return (
    <div
      ref={dialogRef}
      className="ios-backdrop-enter fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[4px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sim-guide-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ios-sheet-enter obs-float w-full sm:max-w-[400px] rounded-t-[28px] sm:rounded-[28px] max-h-[96dvh] overflow-y-auto thin-scroll p-5 sm:p-6 space-y-4 bg-base-100">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#FF9500]/15 text-[#FF9500] flex items-center justify-center shrink-0">
              <FlaskConical className="w-5 h-5" />
            </span>
            <div>
              <div className="text-xs font-bold tone-watch-text">
                {pick(
                  `ขั้นตอนที่ ${slide.step} จาก ${slides.length} · โหมดลองจำลอง`,
                  `Step ${slide.step} of ${slides.length} · Simulation Mode`,
                  `第 ${slide.step} / ${slides.length} 步 · 模拟模式`
                )}
              </div>
              <h2 id="sim-guide-title" className="text-base font-bold text-base-content leading-tight">
                {pick('วิธีสั่งจำลองด้วยตัวเอง', 'How to Run a Simulation', '如何手动运行模拟')}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={pick('ปิดคำแนะนำโหมดจำลอง', 'Close simulation guide', '关闭模拟指南')}
            className="btn btn-circle btn-ghost w-11 h-11 -mt-1 -mr-2 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Animated Slide Content */}
        <div key={slide.step} className="ios-view-enter space-y-3">
          <SlideAnimation step={slide.step} />
          <div className="text-center space-y-1 px-1">
            <h3 className="text-base font-bold text-base-content">{slide.title}</h3>
            <p className="text-xs text-secondary-ink leading-relaxed">{slide.desc}</p>
          </div>
        </div>

        {/* iOS Page Dots (● ○ ○) */}
        <div className="flex items-center justify-center">
          {slides.map((s, idx) => (
            <button
              key={s.step}
              type="button"
              aria-label={pick(`ขั้นตอนที่ ${s.step}`, `Step ${s.step}`, `第 ${s.step} 步`)}
              aria-current={idx === pageIndex ? 'step' : undefined}
              onClick={() => setPageIndex(idx)}
              className="w-11 h-11 grid place-items-center cursor-pointer"
            >
              <span
                className={`h-2 rounded-full transition-all ${
                  idx === pageIndex ? 'w-6 bg-primary' : 'w-2 bg-base-content/30'
                }`}
              />
            </button>
          ))}
        </div>

        {/* Page Navigation Footer Buttons */}
        <div className="flex items-center gap-2 pt-1">
          {isFirst ? (
            <button
              type="button"
              onClick={onClose}
              className="ios-press min-h-11 px-4 rounded-2xl bg-base-200 hover:bg-base-300/70 text-xs font-semibold text-secondary-ink cursor-pointer"
            >
              {pick('ข้าม', 'Skip', '跳过')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPageIndex((i) => Math.max(0, i - 1))}
              className="ios-press min-h-11 px-3.5 rounded-2xl bg-base-200 hover:bg-base-300/70 text-xs font-semibold text-base-content inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              {pick('ย้อนกลับ', 'Back', '上一步')}
            </button>
          )}

          {isLast ? (
            <button
              type="button"
              onClick={onClose}
              className="ios-press flex-1 min-h-11 px-4 rounded-2xl bg-brand text-white text-sm font-bold shadow-[0_8px_20px_-6px_rgba(255,59,48,0.5)] cursor-pointer"
            >
              {pick('เริ่มทดลองจำลองเลย', 'Start Simulating', '开始模拟')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPageIndex((i) => Math.min(slides.length - 1, i + 1))}
              className="ios-press flex-1 min-h-11 px-4 rounded-2xl bg-brand text-white text-sm font-bold inline-flex items-center justify-center gap-1 shadow-[0_8px_20px_-6px_rgba(255,59,48,0.45)] cursor-pointer"
            >
              <span>{pick('ถัดไป', 'Next', '下一步')}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
