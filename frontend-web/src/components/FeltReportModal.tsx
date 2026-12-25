import { CheckCircle2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';

export type FeltLevel = 'very_low' | 'low' | 'medium';

export interface FeltReportEntry {
  id: string;
  level: FeltLevel;
  locationLabel: string;
  lat: number;
  lon: number;
  createdAtMs: number;
}

const STORAGE_KEY = 'aiot_aftershock_felt_reports_v1';

const OPTIONS: Array<{
  level: FeltLevel;
  title: string;
  subtitle: string;
  magHint: string;
  tiltDeg: number;
  waveCount: number;
}> = [
  {
    level: 'very_low',
    title: 'Very Low',
    subtitle: 'รู้สึกสั่นเบาบางมาก เหมือนรถบรรทุกวิ่งผ่าน',
    magHint: '≈ 3.0–3.5 RS',
    tiltDeg: 0,
    waveCount: 1,
  },
  {
    level: 'low',
    title: 'Low',
    subtitle: 'ของแขวนแกว่งเล็กน้อย รู้สึกได้ชัดเจนในอาคาร',
    magHint: '≈ 4.0–4.5 RS',
    tiltDeg: -1.5,
    waveCount: 2,
  },
  {
    level: 'medium',
    title: 'Medium',
    subtitle: 'อาคารสั่นชัดเจน สิ่งของขยับหรือมีเสียงดัง',
    magHint: '≈ 5.0–5.5 RS',
    tiltDeg: -3,
    waveCount: 3,
  },
];

function BuildingIllustration({ tiltDeg, waveCount, selected }: { tiltDeg: number; waveCount: number; selected: boolean }) {
  return (
    <svg
      viewBox="0 0 120 96"
      className="w-24 h-20 shrink-0 select-none"
      aria-hidden="true"
    >
      {/* Ground base */}
      <ellipse cx="60" cy="80" rx="44" ry="10" fill={selected ? '#FFE5E7' : '#F1F3F5'} />
      {/* Seismic wave arcs */}
      {Array.from({ length: waveCount }).map((_, idx) => (
        <ellipse
          key={idx}
          cx="60"
          cy="80"
          rx={30 + idx * 10}
          ry={5 + idx * 2.5}
          fill="none"
          stroke={selected ? '#E63946' : '#CBD5E1'}
          strokeWidth={selected ? 1.8 : 1.3}
          strokeDasharray="4 4"
          opacity={0.9 - idx * 0.22}
        />
      ))}
      {/* Minimal 3D isometric house/building */}
      <g transform={`rotate(${tiltDeg} 60 76)`}>
        {/* Left wall */}
        <polygon points="30,44 60,56 60,80 30,68" fill="#F8F9FA" stroke="#D1D5DB" strokeWidth="1.2" />
        {/* Right wall */}
        <polygon points="60,56 90,44 90,68 60,80" fill="#E5E7EB" stroke="#D1D5DB" strokeWidth="1.2" />
        {/* Roof left */}
        <polygon points="26,44 60,26 60,56" fill={selected ? '#FF4D5A' : '#E63946'} />
        {/* Roof right */}
        <polygon points="60,26 94,44 60,56" fill={selected ? '#E63946' : '#C92A37'} />
        {/* Windows left */}
        <rect x="37" y="52" width="7" height="7" rx="1.2" fill="#374151" transform="skewY(21) translate(0 -15)" />
        <rect x="48" y="52" width="7" height="7" rx="1.2" fill="#374151" transform="skewY(21) translate(0 -19.2)" />
        {/* Door right */}
        <polygon points="71,61 80,57.5 80,72 71,75.5" fill="#1D1D1F" opacity="0.85" />
      </g>
    </svg>
  );
}

function loadSavedReports(): FeltReportEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function FeltReportModal({
  open,
  locationLabel,
  userLat,
  userLon,
  onClose,
}: {
  open: boolean;
  locationLabel: string;
  userLat: number;
  userLon: number;
  onClose: () => void;
}) {
  const { pick } = useI18n();
  const [selectedLevel, setSelectedLevel] = useState<FeltLevel>('very_low');
  const [submitted, setSubmitted] = useState<FeltReportEntry | null>(null);
  const [reportCount, setReportCount] = useState(0);

  const options = [
    {
      level: 'very_low' as FeltLevel,
      title: pick('สั่นเบามาก', 'Very Low', '轻微震感'),
      subtitle: pick('รู้สึกสั่นเบาบางมาก เหมือนรถบรรทุกวิ่งผ่าน', 'Barely felt, like a passing heavy truck', '几乎察觉不到，类似卡车驶过'),
      magHint: pick('≈ ขนาด M 3.0–3.5', '≈ Mag 3.0–3.5', '≈ 震级 M 3.0–3.5'),
      tiltDeg: 0,
      waveCount: 1,
    },
    {
      level: 'low' as FeltLevel,
      title: pick('สั่นเบา', 'Low', '轻度震感'),
      subtitle: pick('ของแขวนแกว่งเล็กน้อย รู้สึกได้ชัดเจนในอาคาร', 'Hanging items sway slightly, clearly felt indoors', '悬挂物轻晃，室内有明显震感'),
      magHint: pick('≈ ขนาด M 4.0–4.5', '≈ Mag 4.0–4.5', '≈ 震级 M 4.0–4.5'),
      tiltDeg: -1.5,
      waveCount: 2,
    },
    {
      level: 'medium' as FeltLevel,
      title: pick('สั่นปานกลาง', 'Medium', '中等震感'),
      subtitle: pick('อาคารสั่นชัดเจน สิ่งของขยับหรือมีเสียงดัง', 'Building shakes clearly, items shift or rattle', '建筑明显摇晃，物品移位或作响'),
      magHint: pick('≈ ขนาด M 5.0–5.5', '≈ Mag 5.0–5.5', '≈ 震级 M 5.0–5.5'),
      tiltDeg: -3,
      waveCount: 3,
    },
  ];

  useEffect(() => {
    if (open) {
      setSubmitted(null);
      setReportCount(loadSavedReports().length);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (level: FeltLevel) => {
    const entry: FeltReportEntry = {
      id: `felt_${Date.now()}`,
      level,
      locationLabel,
      lat: userLat,
      lon: userLon,
      createdAtMs: Date.now(),
    };
    const next = [entry, ...loadSavedReports()].slice(0, 50);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    setSelectedLevel(level);
    setSubmitted(entry);
    setReportCount(next.length);
  };

  return (
    <div
      className="ios-backdrop-enter fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/35 backdrop-blur-[4px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="felt-report-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ios-sheet-enter obs-float w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] bg-base-100 p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto thin-scroll">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
              {pick('รายงานแรงสั่นสะเทือน', 'Felt Shaking Report', '震感上报')} · {pick('ขั้นตอน', 'Step', '步骤')} {submitted ? '2/2' : '1/2'}
            </p>
            <h2 id="felt-report-title" className="text-xl font-bold text-base-content mt-0.5">
              {submitted
                ? pick('ขอบคุณสำหรับการรายงาน', 'Thank you for reporting', '感谢您的上报')
                : pick('เลือกระดับความรุนแรงที่รู้สึก', 'How strong was the shaking?', '请选择您感受到的震动强度')}
            </h2>
            <p className="text-[11px] text-secondary-ink mt-1">
              {pick(
                'บันทึกไว้ดูย้อนหลังเฉพาะในเครื่องนี้เท่านั้น (ไม่ได้ส่งให้กรมอุตุฯ)',
                'Saved locally on this device only (not sent to official agencies).',
                '仅保存在本机供参考（不会发送至官方机构）。'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างรายงาน"
            className="btn btn-sm btn-circle btn-ghost shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submitted ? (
          <div className="rounded-[20px] bg-[#E8F5E9] border border-[#2E7D32]/20 p-5 text-center space-y-3">
            <CheckCircle2 className="w-11 h-11 text-[#2E7D32] mx-auto" />
            <div>
              <p className="font-bold text-[#1B5E20]">
                {pick(
                  `บันทึกระดับ ${options.find((o) => o.level === submitted.level)?.title} แล้ว`,
                  `Recorded: ${options.find((o) => o.level === submitted.level)?.title}`,
                  `已记录: ${options.find((o) => o.level === submitted.level)?.title}`
                )}
              </p>
              <p className="text-xs text-[#2E7D32]/90 mt-1">
                {pick(
                  'ข้อมูลนี้ถูกเก็บไว้ในอุปกรณ์ของคุณเพื่อช่วยบันทึกเหตุการณ์เบื้องต้น',
                  'Saved locally on your device for reference.',
                  '数据已保存在您的设备本地以供参考。'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-sm rounded-full bg-[#2E7D32] hover:bg-[#1B5E20] text-white border-none px-6"
            >
              {pick('กลับสู่หน้าหลัก', 'Done', '返回首页')}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {options.map((opt) => {
              const selected = selectedLevel === opt.level;
              return (
                <div
                  key={opt.level}
                  onClick={() => setSelectedLevel(opt.level)}
                  className={`ios-press-sm rounded-[20px] p-4 flex items-center justify-between gap-3 cursor-pointer border ${
                    selected
                      ? 'border-primary bg-primary/[0.04] shadow-[0_6px_20px_-8px_rgba(230,57,70,0.28)]'
                      : 'border-base-300 bg-base-100 hover:bg-base-200/70'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-base text-base-content">{opt.title}</span>
                      <span className="text-[11px] font-medium text-secondary-ink bg-base-200 px-2 py-0.5 rounded-full">
                        {opt.magHint}
                      </span>
                    </div>
                    <p className="text-xs text-secondary-ink leading-snug">{opt.subtitle}</p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSubmit(opt.level);
                      }}
                      className={`mt-1 inline-flex items-center justify-center rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'bg-primary text-white hover:bg-[#d62839]'
                          : 'bg-base-200 text-base-content hover:bg-primary hover:text-white'
                      }`}
                    >
                      {pick('บันทึกระดับนี้', 'Save this level', '记录此震感')}
                    </button>
                  </div>
                  <BuildingIllustration
                    tiltDeg={opt.tiltDeg}
                    waveCount={opt.waveCount}
                    selected={selected}
                  />
                </div>
              );
            })}
            <p className="text-[11px] text-secondary-ink text-center pt-1">
              {pick(
                'หากรู้สึกสั่นแรงกว่านี้ ให้รีบหมอบใต้โต๊ะแข็งแรงและอยู่ห่างกระจกทันที',
                'If shaking feels stronger than this, drop under a sturdy table away from glass immediately.',
                '若震感更强，请立即趴在坚固桌下并远离玻璃。'
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
