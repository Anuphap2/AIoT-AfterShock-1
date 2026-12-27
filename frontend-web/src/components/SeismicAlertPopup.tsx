import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Vibrate,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CountryFlag, detectRegion } from '../lib/flags';
import { describeShaking, primaryAftershockProb, shakeLevel } from '../lib/humanize';
import { useI18n, type UiLang } from '../lib/i18n';
import { placeName } from '../lib/places';
import { formatThaiDuration } from '../lib/timeFormat';
import { useDialog } from '../lib/useDialog';
import type { PredictionResult } from '../types';
import { SafetyPictogram, type SafetyPose } from './SafetyPictogram';

interface SeismicAlertPopupProps {
  open: boolean;
  prediction: PredictionResult | null;
  locationLabel: string;
  preview?: boolean;
  onClose: () => void;
  onOpenForecast: () => void;
}

function getActionSteps(mmi: number, lang: UiLang): Array<{ step: string; pose: SafetyPose; title: string; detail: string }> {
  const p = <T,>(th: T, en: T, zh: T) => (lang === 'en' ? en : lang === 'zh' ? zh : th);
  const level = shakeLevel(mmi);
  if (level === 3) {
    return [
      { step: '1', pose: 'drop', title: p('หมอบใต้โต๊ะ (Drop)', 'Drop Under Table', '趴下躲桌下'), detail: p('ลดตัวลงต่ำทันที', 'Get low immediately', '立即压低重心') },
      { step: '2', pose: 'no-elevator', title: p('ห้ามใช้ลิฟต์ (No Lift)', 'Do Not Use Elevators', '禁止乘坐电梯'), detail: p('ออกห่างกระจกและของตกหล่น', 'Stay clear of glass and falling items', '远离玻璃与坠落物') },
      { step: '3', pose: 'evacuate', title: p('หยุดสั่นแล้วออกทางหนีไฟ', 'Evacuate via Stairs', '震后走安全出口撤离'), detail: p('ไปยังจุดรวมพลที่โล่ง', 'Move to an open assembly point', '前往开阔安全集合点') },
    ];
  }
  if (level >= 1) {
    return [
      { step: '1', pose: 'stay-away', title: p('ถอยห่างกระจก/ของแขวน', 'Step Away From Glass', '远离玻璃与悬挂物'), detail: level === 2 ? p('ตึกสูงอาจรู้สึกโยกชัด', 'Upper floors may sway noticeably', '高层建筑可能有明显晃动') : p('ตึกสูงอาจโยกเบา ๆ', 'Upper floors may sway lightly', '高层建筑可能轻微晃动') },
      { step: '2', pose: 'no-elevator', title: p('งดใช้ลิฟต์ชั่วคราว', 'Avoid Elevators', '暂停使用电梯'), detail: p('ใช้บันไดเมื่อต้องเคลื่อนย้าย', 'Use stairs if moving floors', '如需上下楼请走楼梯') },
      { step: '3', pose: 'monitor', title: p('ระวังอาฟเตอร์ช็อก', 'Watch for Aftershocks', '留意后续余震'), detail: p('ติดตามประกาศจากกรมอุตุฯ', 'Monitor official agency updates', '关注官方地震通告') },
    ];
  }
  return [
    { step: '1', pose: 'calm', title: p('ไม่รู้สึกสั่น', 'Not Felt', '无震感'), detail: p('ไกลจุดเกิดเหตุ แทบไม่รู้สึก', 'Far from epicenter, minimal risk', '距震中较远，几乎无震感') },
    { step: '2', pose: 'stay-away', title: p('ตึกสูงอาจโยกเบา ๆ', 'Light High-Rise Sway', '高层或轻微晃动'), detail: p('ตั้งสติ ไม่ต้องตกใจ', 'Stay calm, no need to panic', '保持冷静，无需恐慌') },
    { step: '3', pose: 'monitor', title: p('ติดตามอัปเดตสด', 'Follow Live Updates', '关注实时更新'), detail: p('เช็กโอกาสสั่นซ้ำในหน้าพยากรณ์', 'Check forecast tab for aftershocks', '在预测页面查看余震概率') },
  ];
}

function triggerVibration(urgent: boolean) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const userActivation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (userActivation && !userActivation.hasBeenActive) return;
    try {
      // Strong continuous wake-up pattern for urgent alerts, rhythmic double-pulse for watch/test
      navigator.vibrate(urgent ? [480, 110, 480, 110, 680, 160] : [280, 140, 280, 260]);
    } catch {
      // Ignore unsupported environments
    }
  }
}

function stopVibration() {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const userActivation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (userActivation && !userActivation.hasBeenActive) return;
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore
    }
  }
}

export function SeismicAlertPopup({
  open,
  prediction,
  locationLabel,
  preview = false,
  onClose,
  onOpenForecast,
}: SeismicAlertPopupProps) {
  const { lang, pick } = useI18n();
  const [soundEnabled, setSoundEnabled] = useState(!preview);
  const [wakeUpBoost, setWakeUpBoost] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const loopTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  const acquireWakeLock = useCallback(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock?.request) {
      void nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          wakeLockRef.current = sentinel;
        })
        .catch(() => {});
    }
  }, []);

  const stopAlarm = useCallback(() => {
    if (loopTimerRef.current !== null) {
      window.clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    stopVibration();
    releaseWakeLock();
    setIsPlaying(false);
    setAudioBlocked(false);
  }, [releaseWakeLock]);

  /**
   * Plays one cycle of the continuous Earthquake Early Warning (EEW) alarm:
   * - Urgent / Wake-Up mode: piercing dual-harmonic siren (960Hz / 720Hz + 1440Hz alert chime)
   *   engineered to cut through ambient noise and wake sleeping users.
   * - Standard mode: clear attention double-tone pulse that repeats until dismissed.
   */
  const playAlarmCycle = useCallback((ctx: AudioContext, urgent: boolean) => {
    const now = ctx.currentTime;

    if (urgent) {
      // High-urgency EEW / Wake-Up Siren: 4 alternating dual-harmonic bursts (1.36s total)
      const tones = [960, 720, 960, 1440];
      const step = 0.28;

      tones.forEach((freq, i) => {
        const start = now + i * step;
        const end = start + step - 0.03;

        // Primary penetrating sawtooth + secondary square harmonic
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc1.type = 'sawtooth';
        osc2.type = 'square';
        osc1.frequency.setValueAtTime(freq, start);
        osc2.frequency.setValueAtTime(freq * 1.005, start);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2800, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.36, start + 0.025);
        gain.gain.setValueAtTime(0.32, end - 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, end);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);

        osc1.start(start);
        osc2.start(start);
        osc1.stop(end + 0.01);
        osc2.stop(end + 0.01);
      });
    } else {
      // Clear continuous attention chime (repeats every 1.9s)
      const tones = [880, 660, 880];
      const step = 0.22;

      tones.forEach((freq, i) => {
        const start = now + i * step;
        const end = start + step - 0.02;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.24, start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, end);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(end + 0.01);
      });
    }
  }, []);

  const startContinuousAlarm = useCallback(
    (mmi: number, forceWakeUp: boolean) => {
      stopAlarm();
      const urgent = forceWakeUp || shakeLevel(mmi) >= 2;
      const cycleMs = urgent ? 1450 : 1950;

      acquireWakeLock();
      triggerVibration(urgent);

      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;

        const runCycle = () => {
          if (!audioCtxRef.current) return;
          if (audioCtxRef.current.state === 'suspended') {
            void audioCtxRef.current
              .resume()
              .then(() => {
                setAudioBlocked(false);
                if (audioCtxRef.current) playAlarmCycle(audioCtxRef.current, urgent);
              })
              .catch(() => setAudioBlocked(true));
          } else {
            setAudioBlocked(false);
            playAlarmCycle(audioCtxRef.current, urgent);
          }
          triggerVibration(urgent);
        };

        if (ctx.state === 'suspended') {
          void ctx
            .resume()
            .then(() => {
              setAudioBlocked(false);
              playAlarmCycle(ctx, urgent);
            })
            .catch(() => {
              setAudioBlocked(true);
            });
        } else {
          playAlarmCycle(ctx, urgent);
        }

        loopTimerRef.current = window.setInterval(runCycle, cycleMs);
        setIsPlaying(true);
      } catch {
        // Still keep vibration looping even if Web Audio fails
        loopTimerRef.current = window.setInterval(() => triggerVibration(urgent), cycleMs);
        setIsPlaying(true);
      }
    },
    [stopAlarm, acquireWakeLock, playAlarmCycle]
  );

  useEffect(() => {
    if (open) {
      stopAlarm();
      setSoundEnabled(!preview);
    }
  }, [open, preview, stopAlarm]);

  useEffect(() => {
    if (open && prediction && soundEnabled && !preview) {
      startContinuousAlarm(prediction.siteImpact.estimatedMmi, wakeUpBoost);
    } else {
      stopAlarm();
    }
    return () => {
      stopAlarm();
    };
  }, [
    open,
    preview,
    prediction?.event.id,
    prediction?.mode,
    prediction?.siteImpact.estimatedMmi,
    soundEnabled,
    wakeUpBoost,
    startContinuousAlarm,
    stopAlarm,
  ]);

  const handleClose = () => {
    stopAlarm();
    onClose();
  };
  const dialogRef = useDialog(open && !!prediction, handleClose);

  if (!open || !prediction) return null;

  const isSim = prediction.mode === 'simulation';
  const eventAgeHours = Math.max(0, (Date.now() - prediction.event.timeMs) / 3_600_000);
  const isPreviewMode = preview || isSim || (eventAgeHours > 6 && shakeLevel(prediction.siteImpact.estimatedMmi) === 0);
  const mmi = prediction.siteImpact.estimatedMmi;
  const shaking = describeShaking(mmi, lang);
  const region = detectRegion(prediction.event.place, prediction.event.lat, prediction.event.lon);
  const probPct = Math.round(primaryAftershockProb(prediction) * 100);
  const steps = getActionSteps(mmi, lang);
  const isCritical = shaking.level === 3 || wakeUpBoost;
  const isModerate = !isCritical && shaking.level >= 1;
  const isUrgentSound = wakeUpBoost || shaking.level >= 2;

  const accentBg = isCritical
    ? 'bg-brand'
    : isModerate
      ? 'bg-watch-fill'
      : 'bg-safe-fill';

  return (
    <div
      ref={dialogRef}
      className="ios-backdrop-enter fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[5px] p-0 sm:p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="seismic-alert-popup-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className={`ios-sheet-enter obs-float w-full sm:max-w-[460px] rounded-t-box sm:rounded-box max-h-[96dvh] overflow-y-auto thin-scroll ${
          isPlaying && isUrgentSound ? 'alarm-urgent-shake ring-4 ring-brand/55' : ''
        }`}
      >
        {/* Top Animated Alert Header */}
        <div className={`relative ${accentBg} text-white p-5 space-y-3`}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/25 backdrop-blur-sm px-3 py-1 text-xs font-bold tracking-wide">
              {isSim ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-yellow-200" />
                  {pick('โหมดลองจำลอง (ไม่ใช่เหตุจริง)', 'Simulation Mode (Not Real)', '模拟模式（非真实事件）')}
                </>
              ) : isPreviewMode ? (
                <>
                  <BellRing className="w-3.5 h-3.5" />
                  {pick('ตัวอย่างเสียงเตือน (ไม่ใช่เหตุจริงตอนนี้)', 'Alert Preview (Not Active Now)', '警报预览（非当前真实警报）')}
                </>
              ) : (
                <>
                  <BellRing className="w-3.5 h-3.5 animate-pulse" />
                  {pick('แจ้งเตือนสถานการณ์จริง', 'Live Seismic Alert', '实时地震警报')}
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (isPlaying) {
                    stopAlarm();
                    setSoundEnabled(false);
                  } else {
                    setSoundEnabled(true);
                    startContinuousAlarm(mmi, wakeUpBoost);
                  }
                }}
                className="px-3.5 h-11 rounded-full bg-white/20 hover:bg-white/30 flex items-center gap-1 text-xs font-bold cursor-pointer"
              >
                {isPlaying ? <Volume2 className="w-3.5 h-3.5 animate-pulse" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>{isPlaying ? pick('หยุดเสียง', 'Mute', '静音') : pick('เปิดเสียง', 'Sound', '开启警报')}</span>
              </button>
              <button
                type="button"
                onClick={handleClose}
                aria-label={pick('ปิดหน้าต่างแจ้งเตือน', 'Close alert', '关闭警报窗口')}
                className="w-11 h-11 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Live Continuous Siren + Vibration Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-black/25 px-3 py-2 text-xs">
            <div className="flex items-center gap-2 font-semibold">
              <span
                className={`w-2 h-2 rounded-full ${
                  isPlaying ? 'bg-yellow-300 animate-ping' : 'bg-white/40'
                }`}
              />
              <Vibrate className={`w-3.5 h-3.5 ${isPlaying ? 'animate-pulse' : 'opacity-60'}`} />
              <span>
                {audioBlocked
                  ? pick('เบราว์เซอร์ปิดเสียงไว้ แตะ "เปิดเสียง" เพื่อฟัง', 'Audio blocked. Tap Sound to enable.', '浏览器已静音，请点击“开启警报”。')
                  : isPlaying
                    ? isUrgentSound
                      ? pick('เสียงเตือนฉุกเฉิน + สั่นต่อเนื่อง', 'Urgent Alarm + Continuous Vibration', '紧急警报 + 持续震动')
                      : pick('เสียงเตือน + สั่นเครื่องต่อเนื่อง', 'Continuous Alert + Vibration', '持续警报音 + 设备震动')
                    : pick('ปิดเสียงเตือนชั่วคราว', 'Alert muted', '已暂停警报音')}
              </span>
            </div>

            {shaking.level < 2 && (
              <button
                type="button"
                onClick={() => {
                  const next = !wakeUpBoost;
                  setWakeUpBoost(next);
                  setSoundEnabled(true);
                }}
                className={`px-3 min-h-11 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                  wakeUpBoost
                    ? 'bg-white text-brand'
                    : 'bg-white/20 hover:bg-white/30 text-white'
                }`}
              >
                {wakeUpBoost ? pick('เปิดเสียงดังสุด', 'Loudest ON', '最大音量已开') : pick('ทดลองเสียงฉุกเฉิน', 'Test Urgent Sound', '测试紧急警报')}
              </button>
            )}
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
              <div className="flex items-center gap-1.5 text-xs text-white font-medium">
                <CountryFlag code={region.code} className="w-5 h-3.5" />
                <span className="truncate">
                  M{prediction.event.mag.toFixed(1)} · {placeName(prediction.event.place, lang)}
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

          {/* Key Metric Strip (Flat hairline-divided) */}
          <div className="grid grid-cols-3 divide-x divide-white/20 border-t border-white/20 pt-2.5 text-center">
            <div className="px-2">
              <div className="text-xs text-white/80">{pick(`แรงสั่นที่ ${locationLabel}`, `Shaking at ${locationLabel}`, `${locationLabel} 震感`)}</div>
              <div className="font-data text-sm font-bold">MMI {mmi.toFixed(1)}</div>
            </div>
            <div className="px-2">
              <div className="text-xs text-white/80">{pick('คลื่น S เดินทาง', 'S-Wave ETA', 'S波到达时间')}</div>
              <div className="font-data text-sm font-bold tabular-nums">
                {formatThaiDuration(prediction.siteImpact.sWaveSec, lang)}
              </div>
            </div>
            <div className="px-2">
              <div className="text-xs text-white/80">{prediction.mlComparison.watch
                ? pick('โอกาส M≥4 (48 ชม.)', 'M≥4 Prob (48h)', '48h M≥4 概率')
                : pick('โอกาส M≥4 (24 ชม.)', 'M≥4 Prob (24h)', '24h M≥4 概率')}</div>
              <div className="font-data text-sm font-bold tabular-nums">~{probPct}%</div>
            </div>
          </div>
        </div>

        {/* Actionable Guidance Body ("สิ่งที่คุณควรทำตอนนี้") */}
        <div className="p-5 space-y-4 bg-base-100">
          <div className="space-y-1">
            <h3 className="text-xs font-bold text-secondary-ink pb-1">
              {pick('ตอนนี้คุณควรทำยังไงต่อ?', 'What should you do right now?', '现在您应该怎么做？')}
            </h3>
            <div className="divide-y divide-base-300/60">
              {steps.map((item) => (
                <div
                  key={item.step}
                  className="flex items-center gap-3 py-2.5 first:pt-1 last:pb-1"
                >
                  <SafetyPictogram pose={item.pose} className="w-13 h-13" />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-[13px] font-bold text-base-content">
                      {item.step}. {item.title}
                    </div>
                    <p className="text-xs text-secondary-ink mt-0.5 leading-snug">{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="ios-press flex-1 py-2.5 px-4 min-h-11 rounded-full bg-brand text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {pick('รับทราบ · หยุดเสียงเตือน', 'Acknowledge · Stop Alarm', '知道了 · 停止警报')}
            </button>
            <button
              type="button"
              onClick={() => {
                handleClose();
                onOpenForecast();
              }}
              className="ios-press py-2.5 px-4 min-h-11 rounded-full bg-base-200 hover:bg-base-300/70 text-base-content text-sm font-semibold cursor-pointer"
            >
              {pick('ดูแผนรับมือ', 'Safety Plan', '应对方案')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
