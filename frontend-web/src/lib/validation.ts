import { hours } from './checkpoints';
import type { LocalizedText } from './errors';
import type { SimulationFormValues } from '../types';

export interface ValidationResult {
  valid: boolean;
  errors: LocalizedText[];
}

/** Null when blank, not a number or out of range. Number('') is 0, which would land in the Gulf of Guinea. */
export function parseCoordinate(raw: string, limit: 90 | 180): number | null {
  const value = Number(raw);
  return raw.trim() !== '' && Number.isFinite(value) && Math.abs(value) <= limit ? value : null;
}

export function validateSimulationInputs(
  sim: SimulationFormValues,
  userLat: number,
  userLon: number
): ValidationResult {
  const errors: LocalizedText[] = [];

  if (!Number.isFinite(sim.mag) || sim.mag < 2.0 || sim.mag > 9.5) {
    errors.push(['ขนาดแผ่นดินไหวต้องอยู่ระหว่าง 2.0 ถึง 9.5', 'Magnitude must be between 2.0 and 9.5', '震级须在 2.0 至 9.5 之间']);
  }
  if (!Number.isFinite(sim.lat) || sim.lat < -90 || sim.lat > 90) {
    errors.push(['ละติจูดศูนย์กลางต้องอยู่ระหว่าง -90 ถึง 90', 'Epicenter latitude must be between -90 and 90', '震中纬度须在 -90 至 90 之间']);
  }
  if (!Number.isFinite(sim.lon) || sim.lon < -180 || sim.lon > 180) {
    errors.push(['ลองจิจูดศูนย์กลางต้องอยู่ระหว่าง -180 ถึง 180', 'Epicenter longitude must be between -180 and 180', '震中经度须在 -180 至 180 之间']);
  }
  if (!Number.isFinite(sim.depth) || sim.depth < 0 || sim.depth > 700) {
    errors.push(['ความลึกต้องไม่ติดลบ (0–700 กม.)', 'Depth must be 0–700 km', '深度须为 0–700 km']);
  }
  if (!Number.isFinite(userLat) || userLat < -90 || userLat > 90) {
    errors.push(['ละติจูดผู้ใช้งานต้องอยู่ระหว่าง -90 ถึง 90', 'Your latitude must be between -90 and 90', '您的纬度须在 -90 至 90 之间']);
  }
  if (!Number.isFinite(userLon) || userLon < -180 || userLon > 180) {
    errors.push(['ลองจิจูดผู้ใช้งานต้องอยู่ระหว่าง -180 ถึง 180', 'Your longitude must be between -180 and 180', '您的经度须在 -180 至 180 之间']);
  }
  if (!Number.isFinite(sim.vpKmPerSec) || !Number.isFinite(sim.vsKmPerSec) || sim.vsKmPerSec <= 0) {
    errors.push(['ความเร็วคลื่น P และ S ต้องมากกว่า 0 กม./วินาที', 'P and S wave speeds must be above 0 km/s', 'P 波和 S 波速度须大于 0 km/s']);
  } else if (sim.vpKmPerSec <= sim.vsKmPerSec) {
    errors.push(['ความเร็วคลื่น P (Vp) ต้องมากกว่าความเร็วคลื่น S (Vs)', 'P-wave speed (Vp) must be higher than S-wave speed (Vs)', 'P 波速度 (Vp) 须大于 S 波速度 (Vs)']);
  }
  if (!Number.isFinite(sim.systemLatencySec) || sim.systemLatencySec < 0) {
    errors.push(['ความล่าช้าของระบบต้องไม่ติดลบ', 'System delay cannot be negative', '系统延迟不能为负']);
  }
  if (!Number.isFinite(sim.elapsedSec) || sim.elapsedSec < 0) {
    errors.push(['เวลาที่ผ่านไปหลังเกิดเหตุต้องไม่ติดลบ', 'Elapsed time cannot be negative', '已过时间不能为负']);
  }

  if (!hours.includes(sim.observationHours)) {
    errors.push(['กรุณาเลือกรอบประเมินที่รองรับ', 'Choose one of the listed checkpoints', '请选择支持的评估时间点']);
  }
  return { valid: errors.length === 0, errors };
}

export const SIMULATION_PRESETS: Array<{
  key: string;
  label: string;
  summary: string;
  values: SimulationFormValues;
}> = [
  {
    key: 'mae-lao-2014',
    label: 'แม่ลาว เชียงราย (M6.3)',
    summary: 'เหตุการณ์จริง พ.ค. 2557 รอยเลื่อนบนบกตื้น ลึก 7.4 กม.',
    values: {
      place: 'อ.แม่ลาว จ.เชียงราย (จำลองเหตุการณ์ปี 2557)',
      mag: 6.3,
      magType: 'Mw',
      lat: 19.75,
      lon: 99.72,
      depth: 7.4,
      regime: 'crustal',
      vpKmPerSec: 6.0,
      vsKmPerSec: 3.5,
      systemLatencySec: 5,
      elapsedSec: 12,
      observationHours: 6,
      injectedAftershocks: [4.8, 4.3, 4.1, 3.9],
      injectedHours: [0.2, 0.5, 2, 3],
    },
  },
  {
    key: 'mae-tha-fault',
    label: 'รอยเลื่อนแม่ทา เชียงใหม่ (M6.2)',
    summary: 'รอยเลื่อนใกล้ตัวเมืองเชียงใหม่-ลำพูน',
    values: {
      place: 'แนวรอยเลื่อนแม่ทา จ.เชียงใหม่ (จำลอง)',
      mag: 6.2,
      magType: 'Mw',
      lat: 18.82,
      lon: 99.22,
      depth: 10.0,
      regime: 'crustal',
      vpKmPerSec: 6.0,
      vsKmPerSec: 3.5,
      systemLatencySec: 5,
      elapsedSec: 6,
      observationHours: 6,
      injectedAftershocks: [4.4, 4.0],
      injectedHours: [0.5, 1],
    },
  },
  {
    key: 'sagaing-myanmar',
    label: 'เมียนมา รอยเลื่อนสะกาย (M7.7)',
    summary: 'แผ่นดินไหวใหญ่ระยะไกล ส่งแรงสั่นสะเทือนถึงแอ่งดินอ่อนกรุงเทพฯ',
    values: {
      place: 'แนวรอยเลื่อนสะกาย เมียนมา (จำลอง)',
      mag: 7.7,
      magType: 'Mw',
      lat: 21.95,
      lon: 95.95,
      depth: 10.0,
      regime: 'crustal',
      vpKmPerSec: 6.2,
      vsKmPerSec: 3.6,
      systemLatencySec: 8,
      elapsedSec: 180,
      observationHours: 6,
      injectedAftershocks: [6.4, 5.2, 4.9, 4.6, 4.5, 4.2],
      injectedHours: [11/60, 0.5, 2, 3, 4, 5],
    },
  },
  {
    key: 'andaman-subduction',
    label: 'เขตมุดตัวอันดามัน-สุมาตรา (M7.0)',
    summary: 'เขตมุดตัวทะเลอันดามัน ความลึก 35 กม.',
    values: {
      place: 'หมู่เกาะอันดามัน-สุมาตราตอนเหนือ (จำลอง)',
      mag: 7.0,
      magType: 'Mw',
      lat: 8.85,
      lon: 93.15,
      depth: 35.0,
      regime: 'subduction',
      vpKmPerSec: 6.5,
      vsKmPerSec: 3.7,
      systemLatencySec: 8,
      elapsedSec: 60,
      observationHours: 6,
      injectedAftershocks: [5.1, 4.7, 4.4],
      injectedHours: [0.5, 1, 2],
    },
  },
];

/**
 * Untouched preset velocities are placeholders. Leaving them out lets the API use its AK135
 * travel-time table; one constant speed puts Myanmar -> Bangkok S waves almost 50 s late.
 */
export function simulationPayload(sim: SimulationFormValues) {
  const { vpKmPerSec, vsKmPerSec, ...rest } = sim;
  const untouched = SIMULATION_PRESETS.some(
    ({ values: v }) => v.vpKmPerSec === vpKmPerSec && v.vsKmPerSec === vsKmPerSec
  );
  return untouched ? rest : sim;
}
