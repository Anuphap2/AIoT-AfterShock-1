import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { primaryAftershockProb } from '../lib/humanize';
import { formatThaiDuration } from '../lib/timeFormat';
import type { PredictionResult } from '../types';
import { SafetyPictogram, type SafetyPose } from './SafetyPictogram';

interface EarthquakeStoryModalProps {
  open: boolean;
  prediction: PredictionResult | null;
  locationLabel: string;
  onClose: () => void;
}

interface StoryScene {
  id: string;
  timeTag: string;
  title: string;
  summary: string;
  actionPose: SafetyPose;
  actionLabel: string;
  accent: string;
}

const AUTO_ADVANCE_MS = 5500;

function StoryStageSvg({
  step,
  mag,
  depth,
  pWaveText,
  sWaveText,
  probPct,
}: {
  step: number;
  mag: number;
  depth: number;
  pWaveText: string;
  sWaveText: string;
  probPct: number;
}) {
  switch (step) {
    /* SCENE 1: FAULT RUPTURE AT T = 0 */
    case 0:
      return (
        <svg viewBox="0 0 380 185" className="w-full h-full" aria-hidden="true">
          {/* Sky & Ground Cross-Section */}
          <rect width="380" height="58" fill="#E0F2FE" className="dark:fill-[#0F172A]" />
          <rect y="58" width="380" height="127" fill="#78350F" fillOpacity="0.16" />
          {/* Surface Grass/City Line */}
          <line x1="0" y1="58" x2="380" y2="58" stroke="#64748B" strokeWidth="2" />
          {/* Simple Surface Buildings */}
          <g fill="#475569" className="dark:fill-slate-400">
            <rect x="46" y="34" width="18" height="24" rx="2" />
            <rect x="70" y="24" width="22" height="34" rx="2" />
            <rect x="292" y="30" width="20" height="28" rx="2" />
            <rect x="318" y="38" width="16" height="20" rx="2" />
          </g>
          {/* Left Tectonic Slab sliding up-right */}
          <g className="story-plate-left">
            <polygon points="0,58 210,58 145,185 0,185" fill="#92400E" fillOpacity="0.22" />
            <path d="M90 132 L118 114" stroke="#F59E0B" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M110 112 L120 113 L116 122" fill="none" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          {/* Right Tectonic Slab sliding down-left */}
          <g className="story-plate-right">
            <polygon points="210,58 380,58 380,185 145,185" fill="#7C2D12" fillOpacity="0.28" />
            <path d="M265 112 L237 130" stroke="#EF4444" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M245 132 L235 131 L239 122" fill="none" stroke="#EF4444" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          {/* Fault Line Crack */}
          <line x1="210" y1="58" x2="145" y2="185" stroke="#DC2626" strokeWidth="3" strokeDasharray="6 4" />
          {/* Hypocenter Expanding Shockwaves */}
          <g transform="translate(178, 120)">
            <circle r="12" fill="none" stroke="#EF4444" strokeWidth="2.5" className="story-wave-expand" />
            <circle r="12" fill="none" stroke="#F97316" strokeWidth="2" className="story-wave-expand story-delay-1" />
            <circle r="12" fill="none" stroke="#EF4444" strokeWidth="1.5" className="story-wave-expand story-delay-2" />
            <circle r="7.5" fill="#DC2626" />
            <circle r="3" fill="#FFFFFF" />
          </g>
          {/* Depth Label */}
          <g transform="translate(204, 114)">
            <rect width="128" height="24" rx="12" fill="#DC2626" />
            <text x="64" y="15.5" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="700">
              จุดแตกหัก M{mag.toFixed(1)} · ลึก {depth.toFixed(0)} กม.
            </text>
          </g>
        </svg>
      );

    /* SCENE 2: P-WAVE RACING AHEAD TO TRIGGER EARLY WARNING */
    case 1:
      return (
        <svg viewBox="0 0 380 185" className="w-full h-full" aria-hidden="true">
          <rect width="380" height="72" fill="#EFF6FF" className="dark:fill-[#0F172A]" />
          <rect y="72" width="380" height="113" fill="#1E3A8A" fillOpacity="0.1" />
          <line x1="0" y1="72" x2="380" y2="72" stroke="#64748B" strokeWidth="2" />

          {/* Epicenter on Left */}
          <g transform="translate(46, 130)">
            <circle r="7" fill="#DC2626" />
            <circle r="3" fill="#FFFFFF" />
          </g>

          {/* Fast Blue P-Wave Racing Right */}
          <g className="story-pwave-race">
            <path d="M80 76 Q102 128 80 180" fill="none" stroke="#007AFF" strokeWidth="4" strokeLinecap="round" />
            <path d="M94 76 Q116 128 94 180" fill="none" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
            <rect x="64" y="84" width="54" height="20" rx="10" fill="#007AFF" />
            <text x="91" y="97.5" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="700">
              P-Wave
            </text>
          </g>

          {/* Slower Red S-Wave Trailing Behind */}
          <g className="story-swave-trail">
            <path d="M52 80 Q68 128 52 176" fill="none" stroke="#FF3B30" strokeWidth="4.5" strokeLinecap="round" />
          </g>

          {/* IoT Sensor Box + Phone Alert on Right */}
          <g transform="translate(274, 24)">
            {/* Radio Signal Arcs */}
            <path d="M18 12 Q30 0 42 12" fill="none" stroke="#007AFF" strokeWidth="2.4" strokeLinecap="round" className="picto-calm-breathe" />
            <path d="M12 6 Q30 -10 48 6" fill="none" stroke="#007AFF" strokeWidth="2" strokeLinecap="round" opacity="0.55" className="picto-calm-breathe" />
            {/* Building / Home */}
            <rect x="6" y="18" width="48" height="30" rx="5" fill="#1E293B" />
            <rect x="14" y="25" width="12" height="10" rx="1.5" fill="#38BDF8" />
            <rect x="34" y="25" width="12" height="10" rx="1.5" fill="#FDE047" />
            {/* Alert Bell Badge */}
            <circle cx="58" cy="18" r="11" fill="#FF3B30" className="picto-crouch-pulse" />
            <text x="58" y="22" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800">
              !
            </text>
          </g>

          {/* Timing Pill */}
          <g transform="translate(178, 146)">
            <rect width="184" height="24" rx="12" fill="#007AFF" />
            <text x="92" y="15.5" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="700">
              คลื่นแรกถึงใน {pWaveText} · เตือนก่อนสั่น
            </text>
          </g>
        </svg>
      );

    /* SCENE 3: S-WAVE MAIN SHAKING ARRIVES */
    case 2:
      return (
        <svg viewBox="0 0 380 185" className="w-full h-full" aria-hidden="true">
          <rect width="380" height="122" fill="#FEF2F2" className="dark:fill-[#1F1214]" />
          <rect y="122" width="380" height="63" fill="#DC2626" fillOpacity="0.14" />

          {/* Rolling Shear Wave Ground */}
          <path
            d="M0 122 Q32 110 64 122 T128 122 T192 122 T256 122 T320 122 T384 122"
            fill="none"
            stroke="#DC2626"
            strokeWidth="4"
            className="story-ground-roll"
          />
          <path
            d="M0 140 Q32 128 64 140 T128 140 T192 140 T256 140 T320 140 T384 140"
            fill="none"
            stroke="#F97316"
            strokeWidth="2.5"
            opacity="0.7"
            className="story-ground-roll"
          />

          {/* Swaying High-Rise Building */}
          <g className="story-building-sway" style={{ transformOrigin: '132px 122px' }}>
            <rect x="102" y="28" width="60" height="94" rx="6" fill="#1E293B" />
            <rect x="112" y="40" width="12" height="12" rx="2" fill="#FDE047" />
            <rect x="138" y="40" width="12" height="12" rx="2" fill="#FDE047" />
            <rect x="112" y="60" width="12" height="12" rx="2" fill="#FCA5A5" />
            <rect x="138" y="60" width="12" height="12" rx="2" fill="#FDE047" />
            <rect x="112" y="80" width="12" height="12" rx="2" fill="#FDE047" />
            <rect x="138" y="80" width="12" height="12" rx="2" fill="#FCA5A5" />
            {/* Shake Lines */}
            <path d="M88 46 Q82 56 88 66" fill="none" stroke="#DC2626" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M176 46 Q182 56 176 66" fill="none" stroke="#DC2626" strokeWidth="2.5" strokeLinecap="round" />
          </g>

          {/* ISO Drop Action Callout Inside Scene */}
          <g transform="translate(220, 34)">
            <rect width="128" height="72" rx="14" fill="#D92D20" />
            <rect x="3" y="3" width="122" height="66" rx="11.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.5" />
            {/* Mini Table + Person */}
            <rect x="18" y="24" width="38" height="4.5" rx="2" fill="#FFFFFF" />
            <rect x="21" y="28" width="4" height="24" rx="1.5" fill="#FFFFFF" />
            <rect x="49" y="28" width="4" height="24" rx="1.5" fill="#FFFFFF" />
            <circle cx="38" cy="36" r="4" fill="#FFFFFF" className="picto-drop-body" />
            <rect x="27" y="42" width="18" height="9" rx="4.5" fill="#FFFFFF" className="picto-drop-body" />
            <text x="66" y="34" fill="#FFFFFF" fontSize="11.5" fontWeight="800">
              หมอบ!
            </text>
            <text x="66" y="50" fill="#FEE2E2" fontSize="9.5" fontWeight="600">
              บังหัว ใต้โต๊ะ
            </text>
          </g>

          {/* S-Wave Arrival Badge */}
          <g transform="translate(104, 152)">
            <rect width="172" height="24" rx="12" fill="#DC2626" />
            <text x="86" y="15.5" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="700">
              คลื่นแรง (S) ถึงใน {sWaveText}
            </text>
          </g>
        </svg>
      );

    /* SCENE 4: EVACUATE VIA STAIRS TO SAFE ASSEMBLY POINT */
    case 3:
      return (
        <svg viewBox="0 0 380 185" className="w-full h-full" aria-hidden="true">
          <rect width="380" height="128" fill="#ECFDF5" className="dark:fill-[#0B1F17]" />
          <rect y="128" width="380" height="57" fill="#008A4B" fillOpacity="0.16" />
          <line x1="0" y1="128" x2="380" y2="128" stroke="#059669" strokeWidth="2" />

          {/* Building + Stairs on Left */}
          <rect x="34" y="40" width="66" height="88" rx="5" fill="#334155" />
          {/* Crossed-out Lift */}
          <rect x="46" y="54" width="22" height="24" rx="3" fill="#FFFFFF" />
          <circle cx="57" cy="66" r="9" fill="none" stroke="#D92D20" strokeWidth="2.4" />
          <line x1="51" y1="60" x2="63" y2="72" stroke="#D92D20" strokeWidth="2.4" />
          {/* Exit Door */}
          <rect x="74" y="92" width="18" height="36" rx="2" fill="#008A4B" />

          {/* Running ISO Person Moving Right Toward Open Safe Zone */}
          <g className="story-evac-walk">
            <circle cx="152" cy="86" r="6" fill="#008A4B" />
            <path
              d="M146 95 L158 96 L166 101 L163 105 L155 101 L150 110 L159 117 L156 127 L151 126 L153 118 L146 113 L140 123 L135 120 L143 108 L146 100 L140 100 L135 106 L131 103 L138 95 Z"
              fill="#008A4B"
            />
          </g>

          {/* Dashed Wayfinding Arrows */}
          <path d="M182 108 H234 M224 100 L236 108 L224 116" fill="none" stroke="#008A4B" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="picto-step-away" />

          {/* Open-Air Assembly Point Sign on Right */}
          <g transform="translate(262, 46)">
            <rect width="74" height="62" rx="12" fill="#008A4B" />
            <rect x="3" y="3" width="68" height="56" rx="9.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="1.5" />
            <g stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" fill="none">
              <path d="M11 11 L17 17 M13 17 H17 V13" />
              <path d="M63 11 L57 17 M61 17 H57 V13" />
              <path d="M11 51 L17 45 M13 45 H17 V49" />
              <path d="M63 51 L57 45 M61 45 H57 V49" />
            </g>
            <circle cx="37" cy="24" r="4" fill="#FFFFFF" />
            <rect x="33" y="30" width="8" height="14" rx="3.5" fill="#FFFFFF" />
            <circle cx="26" cy="27" r="3" fill="#FFFFFF" />
            <rect x="23" y="32" width="6" height="11" rx="2.5" fill="#FFFFFF" />
            <circle cx="48" cy="27" r="3" fill="#FFFFFF" />
            <rect x="45" y="32" width="6" height="11" rx="2.5" fill="#FFFFFF" />
            <rect x="35" y="62" width="4" height="20" fill="#065F46" />
          </g>

          <g transform="translate(100, 148)">
            <rect width="180" height="24" rx="12" fill="#008A4B" />
            <text x="90" y="15.5" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="700">
              ลงบันไดหนีไฟ → จุดรวมพลที่โล่ง
            </text>
          </g>
        </svg>
      );

    /* SCENE 5: AFTERSHOCKS & GRADUAL DECAY OVER 24–48H+ */
    case 4:
    default:
      return (
        <svg viewBox="0 0 380 185" className="w-full h-full" aria-hidden="true">
          <rect width="380" height="185" fill="#FFFBEB" className="dark:fill-[#1A1610]" />

          {/* Omori-Utsu Decay Curve Background */}
          <path
            d="M36 144 C78 44, 130 96, 198 118 C258 134, 305 139, 350 142"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="4"
            strokeLinecap="round"
            className="story-decay-line"
          />
          <line x1="36" y1="144" x2="354" y2="144" stroke="#94A3B8" strokeWidth="1.5" />

          {/* Mainshock Spike */}
          <g transform="translate(56, 62)">
            <circle r="10" fill="#DC2626" className="picto-crouch-pulse" />
            <text x="0" y="-16" textAnchor="middle" fill="#DC2626" fontSize="10.5" fontWeight="800">
              เหตุหลัก M{mag.toFixed(1)}
            </text>
          </g>

          {/* Secondary Aftershock Pulses Getting Smaller */}
          <g transform="translate(128, 94)">
            <circle r="11" fill="none" stroke="#F59E0B" strokeWidth="2" className="story-wave-expand" />
            <circle r="6.5" fill="#F59E0B" />
          </g>
          <g transform="translate(202, 118)">
            <circle r="9" fill="none" stroke="#F59E0B" strokeWidth="1.8" className="story-wave-expand story-delay-1" />
            <circle r="5" fill="#F59E0B" />
          </g>
          <g transform="translate(284, 134)">
            <circle r="7" fill="none" stroke="#10B981" strokeWidth="1.5" className="story-wave-expand story-delay-2" />
            <circle r="4" fill="#10B981" />
          </g>

          {/* Time Axis Labels */}
          <text x="56" y="162" textAnchor="middle" fill="#64748B" fontSize="10" fontWeight="600">
            0 ชม.
          </text>
          <text x="148" y="162" textAnchor="middle" fill="#64748B" fontSize="10" fontWeight="600">
            24 ชม.
          </text>
          <text x="242" y="162" textAnchor="middle" fill="#64748B" fontSize="10" fontWeight="600">
            48 ชม.
          </text>
          <text x="332" y="162" textAnchor="middle" fill="#64748B" fontSize="10" fontWeight="600">
            7 วัน+
          </text>

          {/* Probability Callout */}
          <g transform="translate(174, 24)">
            <rect width="184" height="30" rx="15" fill="#D97706" />
            <text x="92" y="19" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="700">
              โอกาสสั่นซ้ำ M≥4 (48 ชม.): ~{probPct}%
            </text>
          </g>
        </svg>
      );
  }
}

export function EarthquakeStoryModal({
  open,
  prediction,
  locationLabel,
  onClose,
}: EarthquakeStoryModalProps) {
  const [step, setStep] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);

  const mag = prediction?.event.mag ?? 6.3;
  const depth = prediction?.event.depth ?? 10;
  const pWaveText = prediction ? formatThaiDuration(prediction.siteImpact.pWaveSec) : '10–25 วินาที';
  const sWaveText = prediction ? formatThaiDuration(prediction.siteImpact.sWaveSec) : '20–45 วินาที';
  const probPct = prediction ? Math.round(primaryAftershockProb(prediction) * 100) : 62;

  const scenes: StoryScene[] = [
    {
      id: 'rupture',
      timeTag: 'วินาทีที่ 0 · จุดเริ่มต้น',
      title: '1. แผ่นเปลือกโลกเคลื่อนตัวใต้ดิน',
      summary: `รอยเลื่อนแตกหักที่ความลึก ${depth.toFixed(0)} กม. (ขนาด M${mag.toFixed(1)}) ปลดปล่อยพลังงานออกมาเป็นคลื่นแผ่นดินไหว 2 ชุดพร้อมกัน`,
      actionPose: 'monitor',
      actionLabel: 'ระบบตรวจจับคลื่นทันที',
      accent: 'text-[#D92D20]',
    },
    {
      id: 'pwave',
      timeTag: 'ไม่กี่วินาทีแรก · หน้าต่างเตือนภัย',
      title: '2. คลื่นแรก (P-Wave) วิ่งมาถึงก่อน',
      summary: `คลื่น P เดินทางเร็วกว่า (~6 กม./วิ) มาถึง ${locationLabel} ใน ${pWaveText} แรงสั่นยังไม่มาก แต่เป็นช่วงเวลาทองให้ระบบส่งไซเรนเตือนก่อนคลื่นแรงถึง`,
      actionPose: 'stay-away',
      actionLabel: 'ตั้งสติ ห่างกระจก/ของหนัก',
      accent: 'text-[#0066CC]',
    },
    {
      id: 'swave',
      timeTag: 'ตามมาติด ๆ · ช่วงอันตรายสุด',
      title: '3. คลื่นแรง (S-Wave) เขย่าอาคาร',
      summary: `คลื่น S เดินทางตามมาถึงใน ${sWaveText} ทำให้พื้นและตึกสูงโยกแรง ของบนชั้นอาจหล่น ช่วงนี้ห้ามวิ่งออกประตูหรือเข้าลิฟต์`,
      actionPose: 'drop',
      actionLabel: 'หมอบใต้โต๊ะ บังศีรษะทันที',
      accent: 'text-[#D92D20]',
    },
    {
      id: 'evacuate',
      timeTag: 'หลังหยุดสั่น · อพยพปลอดภัย',
      title: '4. หยุดสั่นแล้วรีบลงบันไดไปที่โล่ง',
      summary: 'เมื่อแรงสั่นสงบ ให้ปิดแก๊ส/ไฟ ใช้บันไดหนีไฟเท่านั้น (ห้ามใช้ลิฟต์) ออกไปรวมตัวที่ลานโล่งห่างเสาไฟฟ้าและผนังร้าว',
      actionPose: 'evacuate',
      actionLabel: 'ลงบันได → จุดรวมพลที่โล่ง',
      accent: 'text-[#008A4B]',
    },
    {
      id: 'aftershock',
      timeTag: 'ชั่วโมงถึงหลายวันถัดมา',
      title: '5. อาฟเตอร์ช็อกตามมาแล้วค่อย ๆ ซาลง',
      summary: `เปลือกโลกจะขยับปรับสมดุลต่ออีกหลายวัน (48 ชม. แรกเสี่ยงสูงสุด ~${probPct}%) ความถี่จะค่อย ๆ ลดลง ให้เช็กประกาศจริงและเตรียมไฟฉาย-น้ำดื่มไว้ใกล้มือ`,
      actionPose: 'assembly',
      actionLabel: 'เฝ้าระวัง 48 ชม. แรก',
      accent: 'text-[#D97706]',
    },
  ];

  // Reset to scene 1 whenever modal opens
  useEffect(() => {
    if (open) {
      setStep(0);
      setAutoPlay(true);
    }
  }, [open]);

  // Auto-advance storyboard
  useEffect(() => {
    if (!open || !autoPlay) return;
    const timer = window.setInterval(() => {
      setStep((s) => (s + 1) % scenes.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [open, autoPlay, scenes.length]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') {
        setAutoPlay(false);
        setStep((s) => Math.min(scenes.length - 1, s + 1));
      }
      if (e.key === 'ArrowLeft') {
        setAutoPlay(false);
        setStep((s) => Math.max(0, s - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, scenes.length]);

  if (!open) return null;

  const current = scenes[step];

  return (
    <div
      className="ios-backdrop-enter fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[5px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="eq-story-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ios-sheet-enter obs-float w-full sm:max-w-[500px] rounded-t-[28px] sm:rounded-[28px] overflow-hidden bg-base-100">
        {/* Top Segmented Apple Stories Progress Bar */}
        <div className="px-4 pt-3.5 pb-2 flex items-center gap-1.5">
          {scenes.map((sc, i) => {
            const done = i < step;
            const active = i === step;
            return (
              <button
                key={sc.id}
                type="button"
                aria-label={sc.title}
                onClick={() => {
                  setStep(i);
                  setAutoPlay(false);
                }}
                className="flex-1 h-1.5 rounded-full bg-base-300/80 overflow-hidden cursor-pointer"
              >
                <div
                  key={`${step}-${autoPlay ? 'play' : 'pause'}`}
                  className={`h-full rounded-full bg-[#FF2D20] ${
                    done ? 'w-full' : active ? (autoPlay ? 'story-bar-fill' : 'w-full') : 'w-0'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* Header Row */}
        <div className="px-5 pb-2.5 flex items-center justify-between gap-2">
          <div>
            <div className={`text-[11px] font-bold uppercase tracking-wide ${current.accent}`}>
              {current.timeTag}
            </div>
            <h2 id="eq-story-title" className="text-base sm:text-lg font-bold text-base-content leading-snug">
              เกิดแผ่นดินไหวแล้ว จะเกิดอะไรต่อ?
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setAutoPlay((v) => !v)}
              aria-label={autoPlay ? 'หยุดเล่นอัตโนมัติ' : 'เล่นอัตโนมัติ'}
              className="ios-press h-8 px-2.5 rounded-full bg-base-200/85 hover:bg-base-200 text-xs font-bold text-base-content inline-flex items-center gap-1 cursor-pointer"
            >
              {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{autoPlay ? 'หยุด' : 'เล่น'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่าง"
              className="w-8 h-8 rounded-full bg-base-200/85 hover:bg-base-200 flex items-center justify-center text-base-content cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Animated SVG Stage */}
        <div key={current.id} className="ios-view-enter w-full aspect-[380/185] border-y border-base-300/60 overflow-hidden">
          <StoryStageSvg
            step={step}
            mag={mag}
            depth={depth}
            pWaveText={pWaveText}
            sWaveText={sWaveText}
            probPct={probPct}
          />
        </div>

        {/* Story Narration + ISO Action Sign (Flat, zero nested cards) */}
        <div className="p-5 space-y-4">
          <div key={`txt-${current.id}`} className="ios-view-enter space-y-2">
            <h3 className="text-base font-bold text-base-content">{current.title}</h3>
            <p className="text-[13px] text-secondary-ink leading-relaxed">{current.summary}</p>
          </div>

          <div className="border-t border-base-300/60 pt-3 flex items-center gap-3">
            <SafetyPictogram pose={current.actionPose} className="w-12 h-12" />
            <div className="min-w-0">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-secondary-ink">
                สิ่งที่ควรทำในช่วงนี้
              </div>
              <div className="text-sm font-bold text-base-content">{current.actionLabel}</div>
            </div>
          </div>

          {/* Page Navigation Footer */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => {
                setAutoPlay(false);
                setStep((s) => Math.max(0, s - 1));
              }}
              className="ios-press h-10 px-3.5 rounded-2xl bg-base-200/85 hover:bg-base-200 disabled:opacity-35 text-xs font-bold text-base-content inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              ก่อนหน้า
            </button>

            <span className="font-data text-xs font-bold text-secondary-ink tabular-nums">
              {step + 1} / {scenes.length}
            </span>

            {step < scenes.length - 1 ? (
              <button
                type="button"
                onClick={() => {
                  setAutoPlay(false);
                  setStep((s) => Math.min(scenes.length - 1, s + 1));
                }}
                className="ios-press h-10 px-4 rounded-2xl bg-[#FF2D20] hover:bg-[#d92318] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                ขั้นต่อไป
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="ios-press h-10 px-4 rounded-2xl bg-[#008A4B] hover:bg-[#00703C] text-white text-xs font-bold cursor-pointer"
              >
                เข้าใจแล้ว
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
