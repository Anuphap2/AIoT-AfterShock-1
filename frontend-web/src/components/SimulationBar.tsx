import {
  AlertCircle,
  ChevronDown,
  FlaskConical,
  Pause,
  Play,
  PlusCircle,
  RotateCcw,
  Shuffle,
  Waves,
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

  const visibleCount = values.injectedHours.filter((t) => t <= values.observationHours).length;
  const visibleSimEvents = simulatedAftershocks.filter(
    (item) => item.hoursAfterMainshock <= values.observationHours
  );

  return (
    <section className="bg-base-100 border-2 border-accent/60 rounded-box p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-base-300">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-accent" />
          <h2 className="font-semibold text-sm sm:text-base">
            โหมดจำลองเหตุการณ์และอาฟเตอร์ช็อก (ไม่ใช่แผ่นดินไหวจริง)
          </h2>
        </div>
        <span className="badge badge-accent badge-sm font-semibold">โหมดจำลอง</span>
      </div>

      {/* Step 1: Quick Scenario Presets */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-base-content/75 font-medium">เลือกเหตุการณ์ตัวอย่าง:</span>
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
              className="btn btn-xs sm:btn-sm btn-outline min-h-[36px]"
            >
              {preset.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-base-content/70">
          หรือกดปุ่ม <strong>“ปักจุดแผ่นดินไหว”</strong> บนแผนที่ด้านล่างเพื่อเลือกจุดเกิดเหตุจำลองตรงไหนก็ได้
        </p>
      </div>

      {/* Step 2: Essential Mainshock Controls */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs items-end">
        <label className="form-control">
          <span className="label-text text-xs mb-1">ขนาดแผ่นดินไหว (M)</span>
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
          <span className="label-text text-xs mb-1">ความลึก (กม.)</span>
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
          <span className="label-text text-xs mb-1">ลักษณะรอยเลื่อน</span>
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
          className="btn btn-sm btn-primary w-full min-h-[38px]"
        >
          <Play className="w-3.5 h-3.5" />
          คำนวณเหตุจำลอง
        </button>
      </div>

      {/* Advanced Direct Numeric Inputs (Collapsible so everyday users aren't overwhelmed) */}
      <details className="group border border-base-300 rounded-box bg-base-200/35">
        <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium flex items-center justify-between list-none">
          <span>ปรับพิกัดศูนย์กลางและความเร็วคลื่น (Vp / Vs) แบบละเอียด</span>
          <ChevronDown className="w-4 h-4 text-base-content/70 transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-3 pb-3 pt-2 border-t border-base-300/70 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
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
      </details>

      {/* Step 3: Dedicated Aftershock Sequence Simulator */}
      <div className="rounded-box border border-primary/35 bg-primary/5 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Waves className="w-4 h-4 text-primary" />
            <h3 className="font-semibold text-sm">จำลองชุดอาฟเตอร์ช็อก 48 ชั่วโมง (Aftershock Simulator)</h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy || validationErrors.length > 0}
              onClick={onGenerateAftershocks}
              className="btn btn-sm btn-primary min-h-[36px]"
            >
              <Shuffle className="w-3.5 h-3.5" />
              {simulatedAftershocks.length > 0 ? 'สุ่มชุดอาฟเตอร์ช็อกใหม่' : 'จำลองชุดอาฟเตอร์ช็อก 48 ชม.'}
            </button>

            {simulatedAftershocks.length > 0 && (
              <button
                type="button"
                onClick={onToggleTimeline}
                className={`btn btn-sm min-h-[36px] ${timelinePlaying ? 'btn-warning' : 'btn-outline'}`}
              >
                {timelinePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {timelinePlaying ? 'หยุดไทม์ไลน์' : 'เล่นไทม์ไลน์ 1 น. → 24 ชม.'}
              </button>
            )}

            {(simulatedAftershocks.length > 0 || values.injectedAftershocks.length > 0) && (
              <button
                type="button"
                onClick={onClearAftershocks}
                className="btn btn-sm btn-ghost min-h-[36px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                ล้าง
              </button>
            )}
          </div>
        </div>

        {/* Time Checkpoint Scrubber (1m -> 24h) */}
        <div className="space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="font-medium">เลือกดูสถานการณ์ ณ เวลาหลังเหตุหลัก:</span>
            <span className="text-base-content/75">
              เกิดลูกจำลองถึงเวลานี้แล้ว <strong className="font-data text-primary">{visibleCount}</strong> จาก{' '}
              <strong className="font-data">{values.injectedAftershocks.length}</strong> ลูก
            </span>
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="รอบประเมินอาฟเตอร์ช็อก">
            {hours.map((hour) => (
              <button
                key={hour}
                type="button"
                disabled={busy}
                aria-pressed={hour === values.observationHours}
                className={`btn btn-xs sm:btn-sm min-h-[34px] ${
                  hour === values.observationHours ? 'btn-primary' : 'btn-outline bg-base-100'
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
        </div>

        {/* Simulated Aftershock Event Chips (click any to pulse wave from its exact spot on map!) */}
        {simulatedAftershocks.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs text-base-content/75">
              ลูกอาฟเตอร์ช็อกจำลองที่เกิดขึ้นถึงรอบนี้ ({visibleSimEvents.length} ลูก) — คลิกแต่ละลูกเพื่อปล่อยคลื่นจากจุดนั้นบนแผนที่:
            </div>
            {visibleSimEvents.length === 0 ? (
              <p className="text-xs text-base-content/65 bg-base-100 border border-base-300 rounded px-3 py-2">
                ยังไม่มีลูกอาฟเตอร์ช็อกจำลองเกิดขึ้นก่อนครบ {timeLabel(values.observationHours)} — ลองขยับเวลาไปที่รอบถัดไปหรือกด “เล่นไทม์ไลน์”
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {visibleSimEvents.map((item) => {
                  const active = item.id === activeSimAftershockId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectSimAftershock(item)}
                      className={`btn btn-xs font-data min-h-[32px] ${
                        active ? 'btn-accent' : 'btn-outline bg-base-100 border-base-300'
                      }`}
                    >
                      #{item.index} M{item.mag.toFixed(1)} (+{item.hoursAfterMainshock.toFixed(1)} ชม. · {item.distToUserKm} กม.)
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Manual Single Injection + Escalation */}
        <div className="pt-2 border-t border-base-300/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base-content/75">หรือเพิ่มลูกเองที่รอบปัจจุบัน:</span>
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
              เพิ่มอาฟเตอร์ช็อก (+1)
            </button>
            <button
              type="button"
              onClick={() => handleInject(Number((values.mag + 0.6).toFixed(1)))}
              className="btn btn-xs btn-warning btn-outline min-h-8"
            >
              จำลองลูกใหญ่กว่า (+0.6 M)
            </button>
          </div>
          <span className="text-[11px] text-base-content/65">
            สุ่มจำลองตามกฎ Omori-Utsu และ Gutenberg-Richter เพื่อการศึกษาเท่านั้น ไม่ใช่การทำนายเหตุจริง
          </span>
        </div>
      </div>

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
