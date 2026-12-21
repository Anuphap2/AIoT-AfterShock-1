import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CountryFlag, detectRegion } from '../lib/flags';
import { describeShaking, primaryAftershockProb } from '../lib/humanize';
import { formatThaiDuration } from '../lib/timeFormat';
import type { PredictionResult } from '../types';

interface SeismicAlertPopupProps {
  open: boolean;
  prediction: PredictionResult | null;
  locationLabel: string;
  onClose: () => void;
  onOpenForecast: () => void;
}

function getActionSteps(mmi: number): Array<{ step: string; title: string; detail: string }> {
  if (mmi >= 5.0) {
    return [
      { step: '1', title: 'หมอบใต้โต๊ะแข็งแรง (Drop)', detail: 'ลดตัวลงต่ำทันที ป้องกันการล้มจากแรงสั่นสะเทือน' },
      { step: '2', title: 'ป้องกันศีรษะและคอ (Cover)', detail: 'ออกห่างกระจก หน้าต่าง ตู้สูง และสิ่งของที่อาจหล่นใส่' },
      { step: '3', title: 'เกาะให้มั่นจนหยุดสั่น (Hold On)', detail: 'ห้ามใช้ลิฟต์ หลังหยุดสั่นให้อพยพออกพื้นที่โล่งและระวังอาฟเตอร์ช็อก' },
    ];
  }
  if (mmi >= 3.0) {
    return [
      { step: '1', title: 'ตั้งสติและออกห่างจุดเสี่ยง', detail: 'โดยเฉพาะผู้ที่อยู่บนอาคารสูง ควรออกห่างกระจกและของแขวนเหนือศีรษะ' },
      { step: '2', title: 'หลีกเลี่ยงการใช้ลิฟต์ชั่วคราว', detail: 'รอจนแรงสั่นสงบและตรวจสอบความปลอดภัยของอาคารก่อนเคลื่อนย้าย' },
      { step: '3', title: 'เฝ้าระวังอาฟเตอร์ช็อกต่อเนื่อง', detail: 'ติดตามอัปเดตจากกรมอุตุนิยมวิทยา (TMD) และเตรียมทางออกฉุกเฉิน' },
    ];
  }
  return [
    { step: '1', title: 'ไม่ต้องตื่นตระหนก', detail: 'พื้นที่ของคุณอยู่ไกลจากจุดเกิดเหตุ แทบไม่รู้สึกถึงแรงสั่นสะเทือน' },
    { step: '2', title: 'ติดตามข้อมูลจากแหล่งทางการ', detail: 'ตรวจสอบประกาศเพิ่มเติมจากกรมอุตุนิยมวิทยา (TMD) และ USGS/EMSC' },
    { step: '3', title: 'ดูแนวโน้มอาฟเตอร์ช็อก', detail: 'สามารถตรวจสอบโอกาสเกิดอาฟเตอร์ช็อกบริเวณจุดเกิดเหตุได้ในหน้าพยากรณ์' },
  ];
}

export function SeismicAlertPopup({
  open,
  prediction,
  locationLabel,
  onClose,
  onOpenForecast,
}: SeismicAlertPopupProps) {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const stopSound = useCallback(() => {
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const playAlertChime = useCallback(
    (mmi: number) => {
      stopSound();
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const now = ctx.currentTime;
        const isUrgent = mmi >= 4.0;
        const freqs = isUrgent ? [880, 660, 880, 660] : [587.33, 783.99];
        const stepDur = isUrgent ? 0.18 : 0.22;

        freqs.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = isUrgent ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, now + i * stepDur);
          gain.gain.setValueAtTime(0.001, now + i * stepDur);
          gain.gain.exponentialRampToValueAtTime(0.11, now + i * stepDur + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.001, now + (i + 1) * stepDur - 0.01);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * stepDur);
          osc.stop(now + (i + 1) * stepDur);
          if (i === freqs.length - 1) {
            osc.onended = () => stopSound();
          }
        });
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    },
    [stopSound]
  );

  useEffect(() => {
    if (open && prediction && soundEnabled) {
      playAlertChime(prediction.siteImpact.estimatedMmi);
    }
    return () => {
      stopSound();
    };
  }, [open, prediction?.event.id, prediction?.mode, soundEnabled, playAlertChime, stopSound]);

  if (!open || !prediction) return null;

  const isSim = prediction.mode === 'simulation';
  const mmi = prediction.siteImpact.estimatedMmi;
  const shaking = describeShaking(mmi);
  const region = detectRegion(prediction.event.place, prediction.event.lat, prediction.event.lon);
  const probPct = Math.round(primaryAftershockProb(prediction) * 100);
  const steps = getActionSteps(mmi);
  const isCritical = mmi >= 5.0;
  const isModerate = mmi >= 3.0 && mmi < 5.0;

  const accentBg = isCritical
    ? 'from-[#FF3B30] to-[#C91D14]'
    : isModerate
      ? 'from-[#FF9500] to-[#D97706]'
      : 'from-[#34C759] to-[#1E7E34]';

  return (
    <div
      className="ios-backdrop-enter fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[5px] p-0 sm:p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="seismic-alert-popup-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ios-sheet-enter obs-float w-full sm:max-w-[460px] rounded-t-[28px] sm:rounded-[28px] overflow-hidden">
        {/* Top Animated Alert Header */}
        <div className={`relative bg-gradient-to-br ${accentBg} text-white p-5 space-y-3`}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/25 backdrop-blur-sm px-3 py-1 text-[11px] font-bold tracking-wide">
              {isSim ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-yellow-200" />
                  สถานการณ์จำลอง • ใช้เพื่อศึกษาเท่านั้น
                </>
              ) : (
                <>
                  <BellRing className="w-3.5 h-3.5 animate-pulse" />
                  แจ้งเตือนสถานการณ์จริง
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (isPlaying) {
                    stopSound();
                    setSoundEnabled(false);
                  } else {
                    setSoundEnabled(true);
                    playAlertChime(mmi);
                  }
                }}
                aria-label={isPlaying ? 'ปิดเสียงเตือน' : 'เล่นเสียงเตือน'}
                title={isPlaying ? 'ปิดเสียง' : 'เล่นเสียงเตือน'}
                className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer"
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="ปิดหน้าต่างแจ้งเตือน"
                className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3.5">
            <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
              <span className="seismic-pulse-ring absolute inset-0 rounded-full bg-white/35" />
              <span className="relative w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
                {isCritical ? (
                  <ShieldAlert className="w-7 h-7" />
                ) : isModerate ? (
                  <AlertTriangle className="w-7 h-7" />
                ) : (
                  <ShieldCheck className="w-7 h-7" />
                )}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs text-white/90 font-medium">
                <CountryFlag code={region.code} className="w-5 h-3.5" />
                <span className="truncate">
                  M{prediction.event.mag.toFixed(1)} · {prediction.event.place}
                </span>
              </div>
              <h2
                id="seismic-alert-popup-title"
                className="text-lg sm:text-xl font-bold leading-snug mt-0.5"
              >
                {shaking.headline}
              </h2>
            </div>
          </div>

          {/* Key Metric Strip */}
          <div className="grid grid-cols-3 gap-2 pt-1 text-center">
            <div className="rounded-2xl bg-black/20 px-2 py-1.5">
              <div className="text-[10px] text-white/80">แรงสั่นที่ {locationLabel}</div>
              <div className="font-data text-sm font-bold">{prediction.siteImpact.mmiRoman}</div>
            </div>
            <div className="rounded-2xl bg-black/20 px-2 py-1.5">
              <div className="text-[10px] text-white/80">คลื่น S เดินทาง</div>
              <div className="font-data text-sm font-bold tabular-nums">
                {formatThaiDuration(prediction.siteImpact.sWaveSec)}
              </div>
            </div>
            <div className="rounded-2xl bg-black/20 px-2 py-1.5">
              <div className="text-[10px] text-white/80">โอกาส M≥4 (48 ชม.)</div>
              <div className="font-data text-sm font-bold tabular-nums">~{probPct}%</div>
            </div>
          </div>
        </div>

        {/* Actionable Guidance Body ("สิ่งที่คุณควรทำตอนนี้") */}
        <div className="p-5 space-y-4 bg-base-100">
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-secondary-ink">
              สิ่งที่คุณควรทำตอนนี้
            </h3>
            {steps.map((item) => (
              <div
                key={item.step}
                className="flex items-start gap-3 rounded-2xl bg-base-200/75 p-3"
              >
                <span
                  className={`w-6 h-6 rounded-full text-xs font-bold text-white flex items-center justify-center shrink-0 mt-0.5 ${
                    isCritical ? 'bg-[#FF3B30]' : isModerate ? 'bg-[#FF9500]' : 'bg-[#34C759]'
                  }`}
                >
                  {item.step}
                </span>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-bold text-base-content">{item.title}</div>
                  <p className="text-[11.5px] text-secondary-ink mt-0.5 leading-snug">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="ios-press flex-1 py-2.5 px-4 rounded-2xl bg-primary text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              รับทราบและเข้าใจแล้ว
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenForecast();
              }}
              className="ios-press py-2.5 px-4 rounded-2xl bg-base-200 hover:bg-base-300/70 text-base-content text-xs font-semibold cursor-pointer shrink-0"
            >
              ดูพยากรณ์ละเอียด
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
