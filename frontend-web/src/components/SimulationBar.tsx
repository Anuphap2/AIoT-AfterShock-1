import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calculator,
  ChevronDown,
  Crosshair,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { SimulatedAftershock } from '../lib/aftershockSim';
import { hours, timeLabel } from '../lib/checkpoints';
import type { LocalizedText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { placeName } from '../lib/places';
import { SIMULATION_PRESETS } from '../lib/validation';
import type { SimulationFormValues, TectonicRegime } from '../types';

const SHORT_PRESET_LABELS: Record<string, string> = {
  'mae-lao-2014': 'แม่ลาว M6.3',
  'mae-tha-fault': 'แม่ทา M6.2',
  'sagaing-myanmar': 'สะกาย M7.7',
  'andaman-subduction': 'อันดามัน M7.0',
};

const shown = (n: number) => (Number.isNaN(n) ? '' : n);

export function SimulationBanner({ onExitSimulation }: { onExitSimulation: () => void }) {
  const { pick } = useI18n();
  return (
    <div
      role="status"
      className="sim-stripe-banner rounded-full px-2.5 py-1 inline-flex items-center gap-2 text-xs"
    >
      <span className="inline-flex items-center gap-1 font-bold whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0" />
        <span>{pick('โหมดจำลอง', 'Sim mode', '模拟模式')}</span>
      </span>
      <button
        type="button"
        onClick={onExitSimulation}
        className="inline-flex ios-press items-center gap-1 rounded-full bg-base-100/90 hover:bg-base-100 text-base-content px-3 min-h-11 -my-1 -mr-2.5 text-xs font-semibold border border-base-300/70 cursor-pointer whitespace-nowrap"
      >
        <ArrowLeft className="w-3 h-3" />
        <span>{pick('กลับข้อมูลจริง', 'Live data', '返回实时')}</span>
      </button>
    </div>
  );
}

interface SimulationScenarioStripProps {
  values: SimulationFormValues;
  onSelectPreset: (presetValues: SimulationFormValues) => void;
  onStartPickEpicenter: () => void;
}

export function SimulationScenarioStrip({
  values,
  onSelectPreset,
  onStartPickEpicenter,
}: SimulationScenarioStripProps) {
  const { lang, pick } = useI18n();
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

  return (
    <section className="obs-panel px-4 py-3 flex flex-col lg:flex-row lg:items-center gap-2.5 lg:gap-4">
      <span className="font-bold text-sm sm:text-base text-base-content shrink-0 lg:pr-4 lg:border-r lg:border-base-300">
        {pick('เลือกสถานการณ์จำลอง', 'Choose a scenario', '选择模拟场景')}
      </span>
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 lg:pb-0 flex-1">
        {SIMULATION_PRESETS.map((preset) => {
          const isActive = preset.key === activePresetKey;
          return (
            <button
              key={preset.key}
              type="button"
              
              aria-pressed={isActive}
              onClick={() => onSelectPreset(preset.values)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-sm font-medium whitespace-nowrap min-h-[40px] transition-colors cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-primary/10 border-primary text-base-content font-semibold'
                  : 'bg-base-100 border-base-300 text-secondary-ink hover:bg-base-200 hover:text-base-content'
              }`}
            >
              <span
                className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  isActive ? 'border-primary' : 'border-base-300'
                }`}
                aria-hidden="true"
              >
                {isActive && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
              </span>
              {placeName(SHORT_PRESET_LABELS[preset.key] ?? preset.label, lang)}
            </button>
          );
        })}

        <button
          type="button"
          onClick={onStartPickEpicenter}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-sm font-medium whitespace-nowrap min-h-[40px] transition-colors cursor-pointer shrink-0 ${
            activePresetKey === null
              ? 'bg-error/10 border-error text-base-content font-semibold'
              : 'bg-base-100 border-base-300 text-base-content hover:bg-base-200'
          }`}
        >
          <Crosshair className="w-4 h-4 text-error" />
          {pick('ปักจุดเอง', 'Pick on map', '在地图上选择')}
        </button>
      </div>
    </section>
  );
}

interface SimulationParamsPanelProps {
  values: SimulationFormValues;
  validationErrors: LocalizedText[];
  busy: boolean;
  onChange: (next: SimulationFormValues) => void;
  onRun: (next?: SimulationFormValues) => void;
  onSelectPreset?: (presetValues: SimulationFormValues) => void;
  onResetDefault?: () => void;
  edited?: boolean;
}

export function SimulationParamsPanel({
  values,
  validationErrors,
  busy,
  onChange,
  onRun,
  onSelectPreset,
  onResetDefault,
  edited = false,
}: SimulationParamsPanelProps) {
  const { lang, pick } = useI18n();
  const [injectMag, setInjectMag] = useState('4.5');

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
    // A blank box is missing, not zero; NaN keeps it blank and lets validation say so.
    onChange({ ...values, [field]: raw.trim() === '' ? NaN : Number(raw) });
  };

  const applyAndRun = (next: SimulationFormValues) => {
    onChange(next);
    onRun(next);
  };

  const stepNum = (
    field: 'mag' | 'depth',
    delta: number,
    min: number,
    max: number,
    decimals: number
  ) => {
    const from = Number.isFinite(values[field]) ? values[field] : min;
    const nextVal = Math.max(min, Math.min(max, Number((from + delta).toFixed(decimals))));
    onChange({ ...values, [field]: nextVal });
  };

  const handleInject = (magVal: number) => {
    if (!Number.isFinite(magVal) || magVal < 1.0 || magVal > 9.5) return;
    const next: SimulationFormValues = {
      ...values,
      injectedHours: [...values.injectedHours, values.observationHours],
      injectedAftershocks: [...values.injectedAftershocks, Number(magVal.toFixed(1))],
    };
    applyAndRun(next);
  };

  const vpInvalid = !Number.isFinite(values.vpKmPerSec) || !Number.isFinite(values.vsKmPerSec) || values.vsKmPerSec <= 0 || values.vpKmPerSec <= values.vsKmPerSec;
  const depthInvalid = !Number.isFinite(values.depth) || values.depth < 0 || values.depth > 700;
  const magInvalid = !Number.isFinite(values.mag) || values.mag < 2 || values.mag > 9.5;

  return (
    <aside aria-label={pick('ตั้งค่าเหตุการณ์จำลอง', 'Simulation settings', '模拟设置')} className="obs-panel p-4 flex flex-col gap-3.5">
      {validationErrors.length > 0 && (
        <div role="alert" className="rounded-xl bg-error/10 border border-error/35 px-3 py-2 text-xs tone-critical-text">
          <div className="font-semibold flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {pick(...validationErrors[0])}
          </div>
        </div>
      )}

      {/* Header + Quick Scenario Pills */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-base-content">
            {pick('ตั้งค่าเหตุการณ์จำลอง', 'Simulation Settings', '模拟参数设置')}
          </h2>
          {edited && onResetDefault ? (
            <button
              type="button"
              onClick={onResetDefault}
              className="inline-flex items-center gap-1 min-h-11 px-2 -my-2 text-xs font-semibold text-secondary-ink hover:text-base-content cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              {pick('ค่าเดิม', 'Reset', '重置')}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-base-200 text-secondary-ink text-xs font-semibold">
              {pick('ค่าเดิม', 'Default', '默认值')}
            </span>
          )}
        </div>

        {onSelectPreset && (
          <div className="grid grid-cols-2 gap-1.5">
            {SIMULATION_PRESETS.map((preset) => {
              const isActive = preset.key === activePresetKey;
              return (
                <button
                  key={preset.key}
                  type="button"
                  
                  aria-pressed={isActive}
                  onClick={() => onSelectPreset(preset.values)}
                  className={`ios-press px-2 min-h-11 rounded-xl border text-xs font-semibold text-center cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-primary/10 border-primary text-base-content'
                      : 'bg-base-100 border-base-300/80 text-secondary-ink hover:bg-base-200 hover:text-base-content'
                  }`}
                >
                  {placeName(SHORT_PRESET_LABELS[preset.key] ?? preset.label, lang)}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 1. MAGNITUDE (Single inline row + 1-tap presets) */}
      <div className="pt-2 border-t border-base-300/60 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="sim-mag-input" className="text-[13px] font-bold text-base-content">
            {pick('ความแรง (M)', 'Magnitude (M)', '震级 (M)')}
          </label>
          <div className="flex items-center border border-base-300 rounded-xl overflow-hidden bg-base-100 shadow-sm">
            <button
              type="button"
              aria-label={pick('ลดความแรง 0.1', 'Decrease magnitude by 0.1', '震级减 0.1')}
              onClick={() => stepNum('mag', -0.1, 2.0, 9.5, 1)}
              className="w-11 h-11 flex items-center justify-center hover:bg-base-200 border-r border-base-300 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <input
              id="sim-mag-input"
              type="number"
              inputMode="decimal"
              step="0.1"
              min="2.0"
              max="9.5"
              value={shown(values.mag)}
              aria-invalid={magInvalid}
              onChange={(e) => updateNum('mag', e.target.value)}
              className={`w-20 h-11 text-center font-data font-extrabold text-xl bg-transparent focus:outline-none tabular-nums ${
                magInvalid ? 'text-error' : 'text-primary'
              }`}
            />
            <button
              type="button"
              aria-label={pick('เพิ่มความแรง 0.1', 'Increase magnitude by 0.1', '震级加 0.1')}
              onClick={() => stepNum('mag', 0.1, 2.0, 9.5, 1)}
              className="w-11 h-11 flex items-center justify-center hover:bg-base-200 border-l border-base-300 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {[
            { mag: 4.5, label: pick('เบา 4.5', 'Light 4.5', '轻震 4.5') },
            { mag: 6.3, label: pick('แรง 6.3', 'Strong 6.3', '强震 6.3') },
            { mag: 7.5, label: pick('รุนแรง 7.5', 'Major 7.5', '大震 7.5') },
          ].map((preset) => {
            const active = Math.abs(values.mag - preset.mag) < 0.15;
            return (
              <button
                key={preset.mag}
                type="button"
                onClick={() => applyAndRun({ ...values, mag: preset.mag })}
                className={`ios-press min-h-11 rounded-xl text-xs font-semibold cursor-pointer ${
                  active
                    ? 'bg-brand text-white shadow-sm'
                    : 'bg-base-200/80 text-secondary-ink hover:text-base-content hover:bg-base-200'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. FOCAL DEPTH (Single inline row + 1-tap presets) */}
      <div className="pt-2 border-t border-base-300/60 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="sim-depth-input" className="text-[13px] font-bold text-base-content">
            {pick('ความลึก (กม.)', 'Depth (km)', '震源深度 (km)')}
          </label>
          <div className="flex items-center border border-base-300 rounded-xl overflow-hidden bg-base-100 shadow-sm">
            <button
              type="button"
              aria-label={pick('ลดความลึก', 'Decrease depth', '减小深度')}
              onClick={() => stepNum('depth', -2, 0, 700, 1)}
              className="w-11 h-11 flex items-center justify-center hover:bg-base-200 border-r border-base-300 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <input
              id="sim-depth-input"
              type="number"
              step="1"
              min="0"
              max="700"
              value={shown(values.depth)}
              aria-invalid={depthInvalid}
              onChange={(e) => updateNum('depth', e.target.value)}
              className={`w-20 h-11 text-center font-data font-extrabold text-xl bg-transparent focus:outline-none tabular-nums ${
                depthInvalid ? 'text-error' : 'text-base-content'
              }`}
            />
            <button
              type="button"
              aria-label={pick('เพิ่มความลึก', 'Increase depth', '增大深度')}
              onClick={() => stepNum('depth', 2, 0, 700, 1)}
              className="w-11 h-11 flex items-center justify-center hover:bg-base-200 border-l border-base-300 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {[
            { depth: 10, label: pick('ตื้น 10', 'Shallow 10', '浅源 10') },
            { depth: 50, label: pick('กลาง 50', 'Mid 50', '中源 50') },
            { depth: 150, label: pick('ลึก 150', 'Deep 150', '深源 150') },
          ].map((opt) => {
            const active =
              (opt.depth === 10 && values.depth <= 25) ||
              (opt.depth === 50 && values.depth > 25 && values.depth <= 100) ||
              (opt.depth === 150 && values.depth > 100);
            return (
              <button
                key={opt.depth}
                type="button"
                onClick={() => applyAndRun({ ...values, depth: opt.depth })}
                className={`ios-press min-h-11 rounded-xl text-xs font-semibold cursor-pointer ${
                  active
                    ? 'bg-brand text-white shadow-sm'
                    : 'bg-base-200/80 text-secondary-ink hover:text-base-content hover:bg-base-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. FAULT LOCATION (Clean 2-way toggle) */}
      <div className="pt-2 border-t border-base-300/60 space-y-1.5">
        <span className="text-[13px] font-bold text-base-content block">
          {pick('ตำแหน่งรอยเลื่อน', 'Fault Location', '断层位置')}
        </span>
        <div className="grid grid-cols-2 gap-2 w-full" role="group" aria-label={pick('ตำแหน่งรอยเลื่อน', 'Fault Location', '断层位置')}>
          <button
            type="button"
            data-active={values.regime === 'crustal'}
            onClick={() => applyAndRun({ ...values, regime: 'crustal' as TectonicRegime })}
            className={`ios-press rounded-xl border px-2.5 py-2 min-h-12 flex items-center gap-2 cursor-pointer transition-colors text-left ${
              values.regime === 'crustal'
                ? 'bg-primary/10 border-primary text-base-content'
                : 'bg-base-200/60 border-transparent text-secondary-ink hover:bg-base-200'
            }`}
          >
            <img
              src="/images/fault-on-land.webp"
              alt=""
              aria-hidden="true"
              className="w-7 h-7 rounded-lg object-cover shrink-0"
            />
            <span className="min-w-0 leading-tight">
              <span className="block text-[12px] font-bold truncate">
                {pick('บนบก', 'On Land', '陆地断层')}
              </span>
              <span className="block text-[11px] font-medium text-secondary-ink truncate">
                {pick('เปลือกโลก', 'Crustal', '浅层地壳')}
              </span>
            </span>
          </button>
          <button
            type="button"
            data-active={values.regime === 'subduction'}
            onClick={() => applyAndRun({ ...values, regime: 'subduction' as TectonicRegime })}
            className={`ios-press rounded-xl border px-2.5 py-2 min-h-12 flex items-center gap-2 cursor-pointer transition-colors text-left ${
              values.regime === 'subduction'
                ? 'bg-primary/10 border-primary text-base-content'
                : 'bg-base-200/60 border-transparent text-secondary-ink hover:bg-base-200'
            }`}
          >
            <img
              src="/images/fault-offshore.webp"
              alt=""
              aria-hidden="true"
              className="w-7 h-7 rounded-lg object-cover shrink-0"
            />
            <span className="min-w-0 leading-tight">
              <span className="block text-[12px] font-bold truncate">
                {pick('ในทะเล', 'Offshore', '海域俯冲')}
              </span>
              <span className="block text-[11px] font-medium text-secondary-ink truncate">
                {pick('มุดตัว', 'Subduction', '板块俯冲')}
              </span>
            </span>
          </button>
        </div>
      </div>

      {/* 4. ADVANCED SETTINGS (Always visible, ultra-compact 4-col row) */}
      <div className="pt-2 border-t border-base-300/60 space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-base-content">
            {pick('พิกัดจุดเกิดเหตุ & ความเร็วคลื่น', 'Epicenter & Wave Speeds', '震中坐标与波速')}
          </span>
          <span className="text-xs text-secondary-ink">
            {pick('Vp เร็วกว่า Vs', 'Vp > Vs', 'Vp > Vs')}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-0.5">
            <span className="text-xs font-semibold text-secondary-ink block truncate">{pick('ละติจูด', 'Lat (°N)', '纬度')}</span>
            <input
              type="number"
              step="0.01"
              title={pick('พิกัดเหนือ-ใต้ของจุดเกิดเหตุ (°N)', 'Epicenter latitude (°N)', '震中纬度 (°N)')}
              value={shown(values.lat)}
              onChange={(e) => updateNum('lat', e.target.value)}
              className="input input-bordered font-data w-full h-11 px-1.5 rounded-xl text-sm text-center tabular-nums"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-xs font-semibold text-secondary-ink block truncate">{pick('ลองจิจูด', 'Lon (°E)', '经度')}</span>
            <input
              type="number"
              step="0.01"
              title={pick('พิกัดตะวันออก-ตกของจุดเกิดเหตุ (°E)', 'Epicenter longitude (°E)', '震中经度 (°E)')}
              value={shown(values.lon)}
              onChange={(e) => updateNum('lon', e.target.value)}
              className="input input-bordered font-data w-full h-11 px-1.5 rounded-xl text-sm text-center tabular-nums"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-xs font-semibold text-secondary-ink block truncate">{pick('คลื่นนำ Vp', 'P-wave Vp', 'P波 Vp')}</span>
            <input
              type="number"
              step="0.1"
              title={pick('ความเร็วคลื่นปฐมภูมิ Vp (กม./วินาที)', 'Primary wave speed Vp (km/s)', 'P波速度 (km/s)')}
              value={shown(values.vpKmPerSec)}
              aria-invalid={vpInvalid}
              onChange={(e) => updateNum('vpKmPerSec', e.target.value)}
              className={`input input-bordered font-data w-full h-11 px-1.5 rounded-xl text-sm text-center tabular-nums ${
                vpInvalid ? 'input-error' : ''
              }`}
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-xs font-semibold text-secondary-ink block truncate">{pick('คลื่นแรง Vs', 'S-wave Vs', 'S波 Vs')}</span>
            <input
              type="number"
              step="0.1"
              title={pick('ความเร็วคลื่นทุติยภูมิ Vs (กม./วินาที)', 'Secondary wave speed Vs (km/s)', 'S波速度 (km/s)')}
              value={shown(values.vsKmPerSec)}
              aria-invalid={vpInvalid}
              onChange={(e) => updateNum('vsKmPerSec', e.target.value)}
              className={`input input-bordered font-data w-full h-11 px-1.5 rounded-xl text-sm text-center tabular-nums ${
                vpInvalid ? 'input-error' : ''
              }`}
            />
          </label>
        </div>

        {vpInvalid && (
          <p role="alert" className="text-xs font-semibold tone-critical-text">
            {pick('Vp ต้องมากกว่า Vs (และ Vs > 0)', 'Vp must be greater than Vs (and Vs > 0)', 'P波速 (Vp) 必须大于 S波速 (Vs > 0)')}
          </p>
        )}

        {/* Compact 1-line Inject Aftershock */}
        <div className="flex items-center gap-1.5">
          <label className="input input-bordered h-11 w-[78px] px-2 rounded-xl bg-base-100 flex items-center gap-1 shrink-0">
            <span className="font-data text-xs font-bold text-secondary-ink select-none" aria-hidden="true">M</span>
            <input
              type="number"
              step="0.1"
              min="2.0"
              max="9.0"
              aria-label={pick('ขนาดอาฟเตอร์ช็อกจำลอง', 'Simulated aftershock magnitude', '模拟余震震级')}
              value={injectMag}
              onChange={(e) => setInjectMag(e.target.value)}
              className="font-data w-full min-w-0 bg-transparent border-0 p-0 text-sm text-center tabular-nums focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => handleInject(Number(injectMag))}
            title={pick('เพิ่มลูกอาฟเตอร์ช็อกลงในไทม์ไลน์', 'Add a simulated aftershock to the timeline', '向时间轴添加一次模拟余震')}
            className="btn btn-secondary h-11 px-2 rounded-xl text-xs flex-1 font-bold whitespace-nowrap"
          >
            {pick('เพิ่มอาฟเตอร์ช็อก', 'Add Aftershock', '添加余震')}
          </button>
          <button
            type="button"
            onClick={() => handleInject(Number((values.mag + 0.6).toFixed(1)))}
            title={pick('ทดสอบกรณีลูกตามแรงกว่าเหตุหลัก +0.6M', 'Test a shock +0.6M larger than mainshock', '测试比主震大 0.6 级的后续地震')}
            className="btn btn-outline border-base-300 h-11 rounded-xl text-xs font-bold"
          >
            {pick('แรงกว่าเหตุหลัก', 'Stronger than main', '强于主震')}
          </button>
        </div>

        {values.injectedAftershocks.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-base-200/70 px-2.5 py-1.5 text-xs">
            <span className="font-semibold text-base-content tabular-nums">
              {pick(
                `เพิ่มลูกตามแล้ว ${values.injectedAftershocks.length} ลูก:`,
                `Injected (${values.injectedAftershocks.length}):`,
                `已添加余震 (${values.injectedAftershocks.length})：`
              )}{' '}
              <span className="font-data text-primary">
                {values.injectedAftershocks.map((m) => `M${m.toFixed(1)}`).join(', ')}
              </span>
            </span>
            <button
              type="button"
              onClick={() => applyAndRun({ ...values, injectedAftershocks: [], injectedHours: [] })}
              className="font-semibold text-secondary-ink hover:text-base-content underline underline-offset-2 cursor-pointer"
            >
              {pick('ล้าง', 'Clear', '清除')}
            </button>
          </div>
        )}
      </div>

      {/* Primary Action */}
      <button
        type="button"
        disabled={busy || validationErrors.length > 0}
        onClick={() => onRun()}
        className="ios-press btn btn-primary w-full min-h-11 rounded-2xl text-sm font-bold"
      >
        <Calculator className="w-4 h-4" />
        {busy ? pick('กำลังคำนวณ...', 'Calculating...', '计算中...') : pick('คำนวณผลใหม่', 'Recalculate', '重新计算')}
      </button>
    </aside>
  );
}

interface SimulationTimelineBarProps {
  values: SimulationFormValues;
  busy: boolean;
  validationErrors: LocalizedText[];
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

export function SimulationTimelineBar({
  values,
  busy,
  validationErrors,
  simulatedAftershocks,
  activeSimAftershockId,
  timelinePlaying,
  onChange,
  onRun,
  onGenerateAftershocks,
  onToggleTimeline,
  onSelectSimAftershock,
  onClearAftershocks,
}: SimulationTimelineBarProps) {
  const { lang, pick } = useI18n();
  const visibleSimEvents = simulatedAftershocks.filter(
    (item) => item.hoursAfterMainshock <= values.observationHours
  );

  return (
    <section className="obs-panel p-4 space-y-3">
      <div className="flex flex-col xl:flex-row xl:items-center gap-4">
        <div className="shrink-0 space-y-0.5">
          <h2 className="font-bold text-base text-base-content leading-tight">
            {pick('ไทม์ไลน์อาฟเตอร์ช็อก', 'Aftershock Timeline', '余震时间轴')}
          </h2>
          <p className="text-xs text-secondary-ink">
            {pick('แตะแต่ละชั่วโมงเพื่อดูโอกาสสั่นซ้ำที่เปลี่ยนไป', 'Tap any hour to see how risk changes', '点击各时间点查看余震风险变化')}
          </p>
        </div>

        {/* 9-point Connected Horizontal Timeline Track */}
        <div className="flex-1 overflow-x-auto no-scrollbar pb-1 xl:pb-0">
          <div className="relative flex items-center justify-between min-w-[540px] px-2 pt-5 pb-1">
            <div
              className="absolute left-5 right-5 bottom-[11px] h-[2px] bg-base-300"
              aria-hidden="true"
            />
            {hours.map((hour) => {
              const selected = hour === values.observationHours;
              return (
                <button
                  key={hour}
                  type="button"
                  disabled={busy}
                  aria-pressed={selected}
                  onClick={() => {
                    const next = { ...values, observationHours: hour };
                    onChange(next);
                    onRun(next);
                  }}
                  className="relative z-10 flex flex-col items-center gap-2 group cursor-pointer focus-visible:outline-primary"
                >
                  <span
                    className={`absolute -top-5 text-xs whitespace-nowrap font-medium ${
                      selected ? 'text-primary font-bold' : 'text-secondary-ink group-hover:text-base-content'
                    }`}
                  >
                    {timeLabel(hour, lang)}
                  </span>
                  <span
                    className={`w-4 h-4 rounded-full border-2 transition-colors ${
                      selected
                        ? 'bg-brand border-brand ring-4 ring-primary/20'
                        : 'bg-base-100 border-base-300 group-hover:border-primary'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {simulatedAftershocks.length > 0 ? (
            <button
              type="button"
              onClick={onToggleTimeline}
              className={`btn btn-sm min-h-[40px] ${
                timelinePlaying ? 'btn-warning' : 'btn-primary'
              }`}
            >
              {timelinePlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {timelinePlaying ? pick('หยุด', 'Pause', '暂停') : pick('เล่น', 'Play', '播放')}
            </button>
          ) : null}

          <button
            type="button"
            disabled={busy || validationErrors.length > 0}
            onClick={onGenerateAftershocks}
            className={`btn btn-sm min-h-[40px] ${
              simulatedAftershocks.length > 0 ? 'btn-outline border-base-300' : 'btn-primary'
            }`}
          >
            <Shuffle className="w-4 h-4" />
            {simulatedAftershocks.length > 0
              ? pick('สุ่มชุดใหม่', 'Regenerate', '重新生成')
              : pick('สุ่มชุด 48 ชม.', 'Generate 48h', '生成 48h 序列')}
          </button>

          {(simulatedAftershocks.length > 0 || values.injectedAftershocks.length > 0) && (
            <button
              type="button"
              onClick={onClearAftershocks}
              className="btn btn-sm btn-ghost border border-base-300 min-h-[40px]"
            >
              <Trash2 className="w-4 h-4" />
              {pick('ล้าง', 'Clear', '清空')}
            </button>
          )}
        </div>
      </div>

      {/* Generated Aftershock Chips */}
      {simulatedAftershocks.length > 0 && (
        <div className="pt-2.5 border-t border-base-300/75 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span className="text-xs text-secondary-ink shrink-0 pr-1">
            {pick(
              `อาฟเตอร์ช็อกถึง ${timeLabel(values.observationHours)}:`,
              `Aftershocks up to ${timeLabel(values.observationHours, lang)}:`,
              `${timeLabel(values.observationHours, lang)} 内余震:`
            )}
          </span>
          {visibleSimEvents.length === 0 ? (
            <span className="text-xs text-secondary-ink">
              {pick(
                `ยังไม่เกิดอาฟเตอร์ช็อกก่อนครบ ${timeLabel(values.observationHours)} กดเล่นหรือเลือกเวลาถัดไป`,
                `No aftershocks before ${timeLabel(values.observationHours, lang)}. Press Play or pick a later hour.`,
                `${timeLabel(values.observationHours, lang)} 前尚无余震，请点击播放或选择后续时间点。`
              )}
            </span>
          ) : (
            visibleSimEvents.map((item) => {
              const active = item.id === activeSimAftershockId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSimAftershock(item)}
                  className={`btn min-h-11 text-xs font-data shrink-0 ${
                    active ? 'btn-primary' : 'btn-outline border-base-300'
                  }`}
                  title={pick('คลิกเพื่อปล่อยคลื่นจากลูกนี้บนแผนที่', 'Click to animate waves from this aftershock', '点击在地图上释放此次余震波')}
                >
                  #{item.index} M{item.mag.toFixed(1)} (+{item.hoursAfterMainshock.toFixed(1)}{pick(' ชม.', 'h', 'h')})
                </button>
              );
            })
          )}
          <button
            type="button"
            onClick={() => onChange({ ...values, observationHours: hours[0] })}
            className="btn min-h-11 btn-ghost ml-auto shrink-0"
            title={pick('กลับไปรอบแรก', 'Back to the first checkpoint', '回到第一个时间点')}
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      )}
    </section>
  );
}
