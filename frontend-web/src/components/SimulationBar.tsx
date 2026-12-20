import {
  AlertCircle,
  ChevronDown,
  Crosshair,
  FlaskConical,
  Pause,
  Play,
  PlusCircle,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-react';
import { useState } from 'react';
import type { SimulatedAftershock } from '../lib/aftershockSim';
import { hours, timeLabel } from '../lib/checkpoints';
import { SIMULATION_PRESETS } from '../lib/validation';
import type { SimulationFormValues, TectonicRegime } from '../types';

interface SimulationBarProps {
  values: SimulationFormValues;
  validationErrors: string[];
  busy: boolean;
  simulatedAftershocks: SimulatedAftershock[];
  activeSimAftershockId: string | null;
  timelinePlaying: boolean;
  onChange: (next: SimulationFormValues) => void;
  onRun: (next?: SimulationFormValues) => void;
  onGenerateAftershocks: () => void;
  onToggleTimeline: () => void;
  onSelectSimAftershock: (item: SimulatedAftershock) => void;
  onClearAftershocks: () => void;
  onStartPickEpicenter: () => void;
}

export function SimulationBar({
  values,
  validationErrors,
  busy,
  simulatedAftershocks,
  activeSimAftershockId,
  timelinePlaying,
  onChange,
  onRun,
  onGenerateAftershocks,
  onToggleTimeline,
  onSelectSimAftershock,
  onClearAftershocks,
  onStartPickEpicenter,
}: SimulationBarProps) {
  const [injectMag, setInjectMag] = useState('4.5');

  const updateNum = (field: keyof SimulationFormValues, raw: string) => {
    const parsed = Number(raw);
    onChange({ ...values, [field]: Number.isNaN(parsed) ? 0 : parsed });
  };

  const handleInject = (magVal: number) => {
    if (!Number.isFinite(magVal) || magVal < 1.0 || magVal > 9.5) return;
    const next: SimulationFormValues = {
      ...values,
      injectedHours: [...values.injectedHours, values.observationHours],
      injectedAftershocks: [...values.injectedAftershocks, Number(magVal.toFixed(1))],
    };
    onChange(next);
    onRun(next);
  };

  const visibleSimEvents = simulatedAftershocks.filter(
    (item) => item.hoursAfterMainshock <= values.observationHours
  );

  return (
    <section className="bg-base-100 border-2 border-accent/55 rounded-box p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-accent" />
          <h2 className="font-semibold text-sm sm:text-base">ทดลองจำลองเหตุแผ่นดินไหว</h2>
        </div>
        <span className="badge badge-accent badge-sm font-medium">โหมดจำลอง (ไม่ใช่เหตุจริง)</span>
      </div>

      {/* Step 1: Simple 1-click scenarios */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-base-content/70 font-medium">1. เลือกเหตุการณ์:</span>
        {SIMULATION_PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            title={preset.summary}
            onClick={() => {
              onClearAftershocks();
              onChange(preset.values);
              onRun(preset.values);
            }}
            className="btn btn-sm btn-outline min-h-[38px]"
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          onClick={onStartPickEpicenter}
          className="btn btn-sm btn-ghost border border-base-300 min-h-[38px]"
        >
          <Crosshair className="w-4 h-4 text-error" />
          เลือกจุดเองบนแผนที่
        </button>
      </div>

      {/* Step 2: 1-click Aftershock 48h Simulation & Timeline */}
      <div className="rounded-box bg-primary/[0.05] border border-primary/25 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs sm:text-sm font-semibold text-base-content">
            2. ดูตัวอย่างแรงสั่นตามมาในช่วง 2 วันข้างหน้า
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || validationErrors.length > 0}
              onClick={onGenerateAftershocks}
              className="btn btn-sm btn-primary min-h-[38px]"
            >
              <Shuffle className="w-4 h-4" />
              {simulatedAftershocks.length > 0 ? 'สุ่มตัวอย่างใหม่' : 'จำลองแรงสั่นตามมา'}
            </button>

            {simulatedAftershocks.length > 0 && (
              <button
                type="button"
                onClick={onToggleTimeline}
                className={`btn btn-sm min-h-[38px] ${timelinePlaying ? 'btn-warning' : 'btn-outline'}`}
              >
                {timelinePlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {timelinePlaying ? 'หยุด' : 'เล่นไทม์ไลน์'}
              </button>
            )}

            {(simulatedAftershocks.length > 0 || values.injectedAftershocks.length > 0) && (
              <button
                type="button"
                onClick={onClearAftershocks}
                className="btn btn-sm btn-ghost min-h-[38px]"
              >
                <RotateCcw className="w-4 h-4" />
                ล้าง
              </button>
            )}
          </div>
        </div>

        {/* Clean Time Scrubber when aftershocks exist (or always accessible) */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-base-content/70 mr-1">เวลาหลังเกิดเหตุ:</span>
          {hours.map((hour) => (
            <button
              key={hour}
              type="button"
              disabled={busy}
              aria-pressed={hour === values.observationHours}
              className={`btn btn-xs min-h-[32px] ${
                hour === values.observationHours ? 'btn-primary' : 'btn-ghost bg-base-100 border border-base-300'
              }`}
              onClick={() => {
                const next = { ...values, observationHours: hour };
                onChange(next);
                onRun(next);
              }}
            >
              {timeLabel(hour)}
            </button>
          ))}
        </div>

        {simulatedAftershocks.length > 0 && (
          <div className="space-y-1.5">
            {visibleSimEvents.length === 0 ? (
              <p className="text-xs text-base-content/70">
                ยังไม่มีลูกอาฟเตอร์ช็อกจำลองก่อนครบ {timeLabel(values.observationHours)} — ลองกด “เล่นไทม์ไลน์” หรือเลือกเวลาถัดไป
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {visibleSimEvents.map((item) => {
                  const active = item.id === activeSimAftershockId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectSimAftershock(item)}
                      className={`btn btn-xs font-data min-h-[30px] ${
                        active ? 'btn-accent' : 'btn-outline bg-base-100 border-base-300'
                      }`}
                      title="คลิกเพื่อดูแรงสั่นของลูกนี้บนแผนที่"
                    >
                      ครั้งที่ {item.index} · ขนาด {item.mag.toFixed(1)} (+{item.hoursAfterMainshock.toFixed(1)} ชม.)
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Step 3: Collapsible Fine-Tuning (Magnitude, Depth, Coords, Vp/Vs, Manual Injection) */}
      <details className="group border border-base-300 rounded-box bg-base-200/30">
        <summary className="cursor-pointer select-none px-3.5 py-2.5 text-xs font-medium flex items-center justify-between list-none">
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-base-content/70" />
            ปรับแต่งขนาด ความลึก พิกัด หรือเพิ่มอาฟเตอร์ช็อกเอง
          </span>
          <ChevronDown className="w-4 h-4 text-base-content/70 transition-transform group-open:rotate-180" />
        </summary>

        <div className="px-3.5 pb-4 pt-2 border-t border-base-300/70 space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end">
            <label className="form-control">
              <span className="label-text text-[11px] mb-1">ขนาด (M)</span>
              <input
                type="number"
                step="0.1"
                min="2"
                max="9.5"
                value={values.mag}
                onChange={(e) => updateNum('mag', e.target.value)}
                className="input input-sm input-bordered font-data w-full"
              />
            </label>

            <label className="form-control">
              <span className="label-text text-[11px] mb-1">ความลึก (กม.)</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="700"
                value={values.depth}
                onChange={(e) => updateNum('depth', e.target.value)}
                className="input input-sm input-bordered font-data w-full"
              />
            </label>

            <label className="form-control">
              <span className="label-text text-[11px] mb-1">ลักษณะรอยเลื่อน</span>
              <select
                value={values.regime}
                onChange={(e) => onChange({ ...values, regime: e.target.value as TectonicRegime })}
                className="select select-sm select-bordered w-full"
              >
                <option value="crustal">รอยเลื่อนบนบก</option>
                <option value="subduction">เขตมุดตัวในทะเล</option>
              </select>
            </label>

            <button
              type="button"
              disabled={busy || validationErrors.length > 0}
              onClick={() => onRun()}
              className="btn btn-sm btn-primary w-full min-h-[36px]"
            >
              คำนวณใหม่
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="form-control">
              <span className="label-text text-[11px] mb-1">ละติจูดศูนย์กลาง</span>
              <input
                type="number"
                step="0.01"
                value={values.lat}
                onChange={(e) => updateNum('lat', e.target.value)}
                className="input input-sm input-bordered font-data w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-[11px] mb-1">ลองจิจูดศูนย์กลาง</span>
              <input
                type="number"
                step="0.01"
                value={values.lon}
                onChange={(e) => updateNum('lon', e.target.value)}
                className="input input-sm input-bordered font-data w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-[11px] mb-1">ความเร็วคลื่น P (กม./วิ)</span>
              <input
                type="number"
                step="0.1"
                value={values.vpKmPerSec}
                onChange={(e) => updateNum('vpKmPerSec', e.target.value)}
                className="input input-sm input-bordered font-data w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-[11px] mb-1">ความเร็วคลื่น S (กม./วิ)</span>
              <input
                type="number"
                step="0.1"
                value={values.vsKmPerSec}
                onChange={(e) => updateNum('vsKmPerSec', e.target.value)}
                className="input input-sm input-bordered font-data w-full"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-base-300/70 flex flex-wrap items-center gap-2">
            <span className="text-base-content/75">เพิ่มอาฟเตอร์ช็อกเอง:</span>
            <input
              type="number"
              step="0.1"
              min="2.0"
              max="9.0"
              aria-label="ขนาดอาฟเตอร์ช็อกจำลอง"
              value={injectMag}
              onChange={(e) => setInjectMag(e.target.value)}
              className="input input-xs input-bordered font-data w-20 min-h-8 bg-base-100"
            />
            <button
              type="button"
              onClick={() => handleInject(Number(injectMag))}
              className="btn btn-xs btn-secondary min-h-8"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              เพิ่ม (+1)
            </button>
            <button
              type="button"
              onClick={() => handleInject(Number((values.mag + 0.6).toFixed(1)))}
              className="btn btn-xs btn-warning btn-outline min-h-8"
            >
              จำลองลูกใหญ่กว่า (+0.6 M)
            </button>
          </div>
        </div>
      </details>

      {validationErrors.length > 0 && (
        <div className="alert alert-error py-2 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <ul className="list-disc list-inside">
            {validationErrors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
