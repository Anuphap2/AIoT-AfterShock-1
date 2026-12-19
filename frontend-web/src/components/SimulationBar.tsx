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
import { useMemo, useState } from 'react';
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

const SHORT_PRESET_LABELS: Record<string, string> = {
  'mae-lao-2014': 'แม่ลาว M6.3',
  'mae-tha-fault': 'แม่ทา เชียงใหม่ M6.2',
  'sagaing-myanmar': 'สะกาย เมียนมา M7.7',
  'andaman-subduction': 'อันดามัน M7.0',
};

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
  const [tuningOpen, setTuningOpen] = useState(false);

  // Detect active preset so the selected button stands out clearly
  const activePresetKey = useMemo(() => {
    const match = SIMULATION_PRESETS.find(
      (p) =>
        Math.abs(p.values.lat - values.lat) < 0.005 &&
        Math.abs(p.values.lon - values.lon) < 0.005 &&
        Math.abs(p.values.mag - values.mag) < 0.05 &&
        Math.abs(p.values.depth - values.depth) < 0.1
    );
    return match?.key ?? null;
  }, [values.lat, values.lon, values.mag, values.depth]);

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
    <section className="surface-card border-accent/45 p-3 sm:p-3.5 space-y-2.5">
      {/* Row 1: Compact Scenario Strip + Active Preset Highlight + Fine-Tune Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto no-scrollbar max-w-full pb-0.5 sm:pb-0">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent shrink-0 pr-1">
            <FlaskConical className="w-3.5 h-3.5" />
            เหตุจำลอง
          </span>
          {SIMULATION_PRESETS.map((preset) => {
            const isActive = preset.key === activePresetKey;
            return (
              <button
                key={preset.key}
                type="button"
                title={preset.summary}
                aria-pressed={isActive}
                onClick={() => {
                  onClearAftershocks();
                  onChange(preset.values);
                  onRun(preset.values);
                }}
                className={`btn btn-xs sm:btn-sm min-h-[34px] shrink-0 transition-all ${
                  isActive
                    ? 'btn-accent shadow-sm'
                    : 'btn-ghost bg-base-200/70 border border-base-300 hover:border-accent/50'
                }`}
              >
                <span className="sm:hidden">{SHORT_PRESET_LABELS[preset.key] ?? preset.label}</span>
                <span className="hidden sm:inline">{preset.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={onStartPickEpicenter}
            className={`btn btn-xs sm:btn-sm min-h-[34px] shrink-0 ${
              activePresetKey === null
                ? 'btn-outline btn-error'
                : 'btn-ghost border border-base-300 hover:border-error/50'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5 text-error" />
            <span>ปักจุดเอง</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setTuningOpen((v) => !v)}
          aria-expanded={tuningOpen}
          className={`btn btn-xs sm:btn-sm min-h-[34px] shrink-0 ${
            tuningOpen ? 'btn-neutral btn-outline' : 'btn-ghost border border-base-300'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">ปรับค่า</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${tuningOpen ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {/* Row 2: Compact 48h Aftershock Controls + Horizontal Time Scrubber */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pt-2 border-t border-base-300/70">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 md:pb-0">
          <span className="text-[11px] font-medium text-base-content/65 shrink-0 pr-0.5">
            หลังเหตุ:
          </span>
          <div className="inline-flex items-center gap-1 bg-base-200/75 p-0.5 rounded-lg border border-base-300/70 shrink-0">
            {hours.map((hour) => {
              const selected = hour === values.observationHours;
              return (
                <button
                  key={hour}
                  type="button"
                  disabled={busy}
                  aria-pressed={selected}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap min-h-[28px] cursor-pointer ${
                    selected
                      ? 'bg-primary text-primary-content shadow-sm'
                      : 'text-base-content/75 hover:bg-base-100 hover:text-base-content'
                  }`}
                  onClick={() => {
                    const next = { ...values, observationHours: hour };
                    onChange(next);
                    onRun(next);
                  }}
                >
                  {timeLabel(hour)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={busy || validationErrors.length > 0}
            onClick={onGenerateAftershocks}
            className="btn btn-xs sm:btn-sm btn-primary min-h-[34px]"
          >
            <Shuffle className="w-3.5 h-3.5" />
            {simulatedAftershocks.length > 0 ? 'สุ่มชุดใหม่' : 'จำลองอาฟเตอร์ช็อก'}
          </button>

          {simulatedAftershocks.length > 0 && (
            <button
              type="button"
              onClick={onToggleTimeline}
              className={`btn btn-xs sm:btn-sm min-h-[34px] ${
                timelinePlaying ? 'btn-warning' : 'btn-outline'
              }`}
            >
              {timelinePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {timelinePlaying ? 'หยุด' : 'เล่น'}
            </button>
          )}

          {(simulatedAftershocks.length > 0 || values.injectedAftershocks.length > 0) && (
            <button
              type="button"
              onClick={onClearAftershocks}
              className="btn btn-xs sm:btn-sm btn-ghost min-h-[34px]"
              title="ล้างอาฟเตอร์ช็อกจำลอง"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">ล้าง</span>
            </button>
          )}
        </div>
      </div>

      {/* Generated Aftershock Chips (only when active) */}
      {simulatedAftershocks.length > 0 && (
        <div className="pt-1.5 border-t border-base-300/60 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {visibleSimEvents.length === 0 ? (
            <span className="text-xs text-base-content/65">
              ยังไม่มีอาฟเตอร์ช็อกก่อนครบ {timeLabel(values.observationHours)} — กด “เล่น” หรือเลือกเวลาถัดไป
            </span>
          ) : (
            visibleSimEvents.map((item) => {
              const active = item.id === activeSimAftershockId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSimAftershock(item)}
                  className={`btn btn-xs font-data min-h-[28px] shrink-0 ${
                    active ? 'btn-accent' : 'btn-ghost bg-base-200/70 border border-base-300'
                  }`}
                  title="คลิกเพื่อปล่อยคลื่นจากลูกนี้บนแผนที่"
                >
                  #{item.index} M{item.mag.toFixed(1)} (+{item.hoursAfterMainshock.toFixed(1)}h)
                </button>
              );
            })
          )}
        </div>
      )}

      {/* Collapsible Fine-Tuning Panel */}
      {tuningOpen && (
        <div className="pt-3 border-t border-base-300 space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end">
            <label className="form-control">
              <span className="label-text text-[11px] mb-1 text-base-content/75">ขนาด (M)</span>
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
              <span className="label-text text-[11px] mb-1 text-base-content/75">ความลึก (กม.)</span>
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
              <span className="label-text text-[11px] mb-1 text-base-content/75">ลักษณะรอยเลื่อน</span>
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
              <span className="label-text text-[11px] mb-1 text-base-content/75">ละติจูดศูนย์กลาง</span>
              <input
                type="number"
                step="0.01"
                value={values.lat}
                onChange={(e) => updateNum('lat', e.target.value)}
                className="input input-sm input-bordered font-data w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-[11px] mb-1 text-base-content/75">ลองจิจูดศูนย์กลาง</span>
              <input
                type="number"
                step="0.01"
                value={values.lon}
                onChange={(e) => updateNum('lon', e.target.value)}
                className="input input-sm input-bordered font-data w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-[11px] mb-1 text-base-content/75">ความเร็วคลื่น P (กม./วิ)</span>
              <input
                type="number"
                step="0.1"
                value={values.vpKmPerSec}
                onChange={(e) => updateNum('vpKmPerSec', e.target.value)}
                className="input input-sm input-bordered font-data w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-[11px] mb-1 text-base-content/75">ความเร็วคลื่น S (กม./วิ)</span>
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
              ลูกใหญ่กว่า (+0.6 M)
            </button>
          </div>
        </div>
      )}

      {validationErrors.length > 0 && (
        <div className="alert alert-error py-2 text-xs rounded-lg">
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
