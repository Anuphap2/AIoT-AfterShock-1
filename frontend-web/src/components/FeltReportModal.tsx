import { CheckCircle2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { useDialog } from '../lib/useDialog';

export type FeltLevel = 'very_low' | 'low' | 'medium' | 'strong';

export interface FeltReportEntry {
  id: string;
  level: FeltLevel;
  locationLabel: string;
  lat: number;
  lon: number;
  createdAtMs: number;
}

const STORAGE_KEY = 'aiot_aftershock_felt_reports_v1';

function BuildingIllustration({ tiltDeg, waveCount }: { tiltDeg: number; waveCount: number }) {
  return (
    <svg
      viewBox="0 0 120 96"
      className="w-24 h-20 shrink-0 select-none"
      aria-hidden="true"
    >
      {/* Ground base */}
      <ellipse cx="60" cy="80" rx="44" ry="10" fill="#F1F3F5" />
      {/* Seismic wave arcs */}
      {Array.from({ length: waveCount }).map((_, idx) => (
        <ellipse
          key={idx}
          cx="60"
          cy="80"
          rx={30 + idx * 10}
          ry={5 + idx * 2.5}
          fill="none"
          stroke="#CBD5E1"
          strokeWidth={1.3}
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
        <polygon points="26,44 60,26 60,56" fill="#E63946" />
        {/* Roof right */}
        <polygon points="60,26 94,44 60,56" fill="#C92A37" />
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
  const dialogRef = useDialog(open, onClose);
  const [submitted, setSubmitted] = useState<FeltReportEntry | null>(null);

  const options = [
    {
      level: 'very_low' as FeltLevel,
      title: pick('สั่นเบามาก', 'Very Low', '轻微震感'),
      subtitle: pick('รู้สึกสั่นเบาบางมาก เหมือนรถบรรทุกวิ่งผ่าน', 'Barely felt, like a passing heavy truck', '几乎察觉不到，类似卡车驶过'),
      tiltDeg: 0,
      waveCount: 1,
    },
    {
      level: 'low' as FeltLevel,
      title: pick('สั่นเบา', 'Low', '轻度震感'),
      subtitle: pick('ของแขวนแกว่งเล็กน้อย รู้สึกได้ชัดเจนในอาคาร', 'Hanging items sway slightly, clearly felt indoors', '悬挂物轻晃，室内有明显震感'),
      tiltDeg: -1.5,
      waveCount: 2,
    },
    {
      level: 'medium' as FeltLevel,
      title: pick('สั่นปานกลาง', 'Medium', '中等震感'),
      subtitle: pick('อาคารสั่นชัดเจน สิ่งของขยับหรือมีเสียงดัง', 'Building shakes clearly, items shift or rattle', '建筑明显摇晃，物品移位或作响'),
      tiltDeg: -3,
      waveCount: 3,
    },
    {
      level: 'strong' as FeltLevel,
      title: pick('สั่นแรง', 'Strong', '强烈震感'),
      subtitle: pick('ยืนหรือเดินลำบาก ของหล่นหรือแตก', 'Hard to stand or walk, things fall or break', '难以站立或行走，物品掉落或破碎'),
      tiltDeg: -5,
      waveCount: 4,
    },
  ];

  useEffect(() => {
    if (open) {
      setSubmitted(null);
    }
  }, [open]);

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
    setSubmitted(entry);
  };

  return (
    <div
      ref={dialogRef}
      className="ios-backdrop-enter fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/35 backdrop-blur-[4px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="felt-report-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ios-sheet-enter obs-float w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] bg-base-100 p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto thin-scroll">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="felt-report-title" className="text-xl font-bold text-base-content mt-0.5">
              {submitted
                ? pick('บันทึกแล้ว', 'Saved', '已保存')
                : pick('จดไว้ว่ารู้สึกสั่นแค่ไหน', 'Note how strong it felt', '记录您感受到的震动')}
            </h2>
            <p className="text-xs text-secondary-ink mt-1">
              {pick(
                'เป็นบันทึกส่วนตัวในเครื่องนี้ ไม่ได้ส่งให้เราหรือหน่วยงานใด',
                'A private note on this device. It is not sent to us or any agency.',
                '仅作为本机的私人记录，不会发送给我们或任何机构。'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={pick('ปิดหน้าต่างบันทึก', 'Close note', '关闭记录')}
            className="btn btn-circle btn-ghost w-11 h-11 -mt-1 -mr-1 shrink-0"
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
            </div>
            <button
              type="button"
              onClick={onClose}
              className="btn min-h-11 rounded-full bg-[#2E7D32] hover:bg-[#1B5E20] text-white border-none px-6"
            >
              {pick('เสร็จสิ้น', 'Done', '完成')}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {options.map((opt) => (
              <button
                key={opt.level}
                type="button"
                onClick={() => handleSubmit(opt.level)}
                className="ios-press-sm w-full text-left rounded-[20px] px-4 py-2 flex items-center justify-between gap-3 cursor-pointer border border-base-300 bg-base-100 hover:border-primary hover:bg-primary/[0.04]"
              >
                <span className="min-w-0">
                  <span className="block font-bold text-base text-base-content">{opt.title}</span>
                  <span className="block text-sm text-secondary-ink leading-snug">{opt.subtitle}</span>
                </span>
                <BuildingIllustration tiltDeg={opt.tiltDeg} waveCount={opt.waveCount} />
              </button>
            ))}
            <p className="text-xs text-secondary-ink text-center pt-1">
              {pick(
                'ถ้ายังสั่นอยู่ หมอบใต้โต๊ะที่แข็งแรงและห่างจากกระจกก่อน แล้วค่อยกลับมาจด',
                'If it is still shaking, get under a sturdy table away from glass first. The note can wait.',
                '如果仍在摇晃，请先躲到坚固的桌下并远离玻璃，之后再记录。'
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
