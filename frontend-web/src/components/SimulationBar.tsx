import { hours, timeLabel } from '../lib/checkpoints';
import { AlertCircle, FlaskConical, Play, PlusCircle, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { SIMULATION_PRESETS } from '../lib/validation';
import type { SimulationFormValues, TectonicRegime } from '../types';

interface SimulationBarProps {
  values: SimulationFormValues;
  validationErrors: string[];
  busy: boolean;
  onChange: (next: SimulationFormValues) => void;
  onRun: (next?: SimulationFormValues) => void;
}

export function SimulationBar({
  values,
  validationErrors,
  busy,
  onChange,
  onRun,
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

  const handleClearInjected = () => {
    const next: SimulationFormValues = { ...values, injectedAftershocks: [], injectedHours: [] };
    onChange(next);
    onRun(next);
  };

  return (
    <section className="bg-base-100 border-2 border-accent/60 rounded-box p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-base-300">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-accent" />
          <h2 className="font-semibold text-sm sm:text-base">
            โหมดจำลองเหตุการณ์ (Simulation Mode) — ไม่ใช่เหตุการณ์แผ่นดินไหวจริง
          </h2>
        </div>
        <span className="badge badge-accent badge-sm font-semibold">SIMULATION</span>
      </div>

      {/* Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-base-content/75 font-medium">กรณีศึกษาแนะนำ:</span>
        {SIMULATION_PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            title={preset.summary}
            onClick={() => {
              onChange(preset.values);
              onRun(preset.values);
            }}
            className="btn btn-xs sm:btn-sm btn-outline min-h-[36px]"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Direct Numeric Inputs (no forced sliders per research spec) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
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
          <span className="label-text text-[11px] mb-1">โครงสร้างธรณี</span>
          <select
            value={values.regime}
            onChange={(e) => onChange({ ...values, regime: e.target.value as TectonicRegime })}
            className="select select-sm select-bordered w-full"
          >
            <option value="crustal">รอยเลื่อนบนบก</option>
            <option value="subduction">เขตมุดตัว</option>
          </select>
        </label>

        <label className="form-control">
          <span className="label-text text-[11px] mb-1">Vp (กม./วิ)</span>
          <input
            type="number"
            step="0.1"
            value={values.vpKmPerSec}
            onChange={(e) => updateNum('vpKmPerSec', e.target.value)}
            className="input input-sm input-bordered font-data w-full"
          />
        </label>

        <label className="form-control">
          <span className="label-text text-[11px] mb-1">Vs (กม./วิ)</span>
          <input
            type="number"
            step="0.1"
            value={values.vsKmPerSec}
            onChange={(e) => updateNum('vsKmPerSec', e.target.value)}
            className="input input-sm input-bordered font-data w-full"
          />
        </label>

        <div className="flex items-end">
          <button
            type="button"
            disabled={busy || validationErrors.length > 0}
            onClick={() => onRun()}
            className="btn btn-sm btn-primary w-full min-h-[36px]"
          >
            <Play className="w-3.5 h-3.5" />
            คำนวณจำลอง
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="font-semibold">เวลาหลังเหตุหลัก</span>
        <div className="flex flex-wrap gap-1" role="group" aria-label="รอบประเมินอาฟเตอร์ช็อก">
          {hours.map(hour => (
            <button key={hour} type="button" disabled={busy}
              aria-pressed={hour === values.observationHours}
              className={`btn btn-sm ${hour === values.observationHours ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => {
                const next = { ...values, observationHours: hour };
                onChange(next);
                onRun(next);
              }}>
              {timeLabel(hour)}
            </button>
          ))}
        </div>
        <span className="text-base-content/70">
          ใช้เหตุที่ป้อนถึงรอบนี้ {values.injectedHours.filter(t => t <= values.observationHours).length} ครั้ง
          · เวลาเดินทางคลื่นจำลองแยกจากรอบประเมิน
        </span>
      </div>

      {/* Bayesian & Escalation Live Injection Strip */}
      <div className="bg-base-200/70 border border-base-300 rounded-box p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">ทดสอบ Bayesian Updating สด:</span>
          <input
            type="number"
            step="0.1"
            min="2.0"
            max="9.0"
            aria-label="ขนาดอาฟเตอร์ช็อกจำลอง"
            value={injectMag}
            onChange={(e) => setInjectMag(e.target.value)}
            className="input input-xs input-bordered font-data w-20 min-h-8"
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
            จำลองลูกใหญ่กว่า (+0.6 M) ทดสอบ Escalation
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-data text-base-content/75">
            ป้อนแล้ว {values.injectedAftershocks.length} ครั้ง
            {values.injectedAftershocks.length > 0 &&
              ` [${values.injectedAftershocks.slice(-5).map((m) => `M${m}`).join(', ')}]`}
          </span>
          {values.injectedAftershocks.length > 0 && (
            <button
              type="button"
              onClick={handleClearInjected}
              className="btn btn-xs btn-ghost min-h-8"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              ล้าง
            </button>
          )}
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
