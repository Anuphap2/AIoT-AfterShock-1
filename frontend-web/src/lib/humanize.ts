import type { PredictionResult } from '../types';

export interface ShakingAdvice {
  level: 0 | 1 | 2 | 3;
  headline: string;
  action: string;
  tone: 'safe' | 'watch' | 'alert' | 'critical';
}

/** Translate estimated MMI into calm, actionable Thai for everyday users. */
export function describeShaking(mmi: number): ShakingAdvice {
  if (mmi >= 5.0) {
    return {
      level: 3,
      headline: 'พื้นที่ของคุณอาจสั่นแรง',
      action: 'หมอบลง หาที่กำบังใต้โต๊ะแข็งแรง และอยู่ห่างกระจกหรือตู้สูงจนกว่าแรงสั่นจะหยุด',
      tone: 'critical',
    };
  }
  if (mmi >= 4.0) {
    return {
      level: 2,
      headline: 'พื้นที่ของคุณอาจรู้สึกสั่นชัดเจน',
      action: 'อยู่ห่างกระจกและของที่อาจตกหล่น หากอยู่บนอาคารสูงให้เตรียมพร้อมอพยพหลังแรงสั่นสงบ',
      tone: 'alert',
    };
  }
  if (mmi >= 2.5) {
    return {
      level: 1,
      headline: 'อาจรู้สึกสั่นเบา ๆ โดยเฉพาะบนตึกสูง',
      action: 'ยังไม่ต้องตื่นตระหนก สังเกตอาการสั่นและติดตามข่าวจากกรมอุตุนิยมวิทยา',
      tone: 'watch',
    };
  }
  return {
    level: 0,
    headline: 'พื้นที่ของคุณแทบไม่รู้สึกถึงแรงสั่น',
    action: 'เหตุการณ์อยู่ไกลจากตำแหน่งที่คุณเลือก สามารถดำเนินชีวิตได้ตามปกติ',
    tone: 'safe',
  };
}

export function describeMagnitude(mag: number): string {
  if (mag >= 7.0) return 'รุนแรงมาก';
  if (mag >= 6.0) return 'รุนแรง';
  if (mag >= 5.0) return 'ปานกลาง';
  if (mag >= 4.0) return 'ค่อนข้างเบา';
  return 'ขนาดเล็ก';
}

export interface AftershockSummary {
  label: string;
  detail: string;
  tone: 'safe' | 'watch' | 'alert';
}

export function describeAftershockChance(prob: number, watchLevel: 'MONITOR' | 'WATCH' | 'ELEVATED' | null): AftershockSummary {
  if (watchLevel === 'ELEVATED' || prob >= 0.45) {
    return {
      label: 'ความเสี่ยงสูง',
      detail: 'มีแนวโน้มเกิดอาฟเตอร์ช็อกขนาด M4 ขึ้นไปในช่วงเฝ้าระวัง 48 ชม. หลังเหตุหลัก ควรหลีกเลี่ยงอาคารที่มีรอยร้าวและติดตามประกาศใกล้ชิด',
      tone: 'alert',
    };
  }
  if (watchLevel === 'WATCH' || prob >= 0.15) {
    return {
      label: 'ควรเฝ้าระวัง',
      detail: 'ยังมีโอกาสเกิดอาฟเตอร์ช็อกตามมาได้ในช่วงเฝ้าระวัง 48 ชม. หลังเหตุหลัก แนะนำให้ติดตามอัปเดตเป็นระยะ',
      tone: 'watch',
    };
  }
  return {
    label: 'โอกาสต่ำ',
    detail: 'แนวโน้มเกิดอาฟเตอร์ช็อกขนาด M4 ขึ้นไปค่อนข้างน้อยในช่วง 48 ชม. หลังเหตุหลัก',
    tone: 'safe',
  };
}

export function formatRelativeThaiTime(timeMs: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.round((nowMs - timeMs) / 1000));
  if (diffSec < 60) return 'เมื่อสักครู่';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} นาทีที่แล้ว`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} ชม. ที่แล้ว`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} วันที่แล้ว`;
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timeMs));
}

export function formatShortThaiDateTime(timeMs: number): string {
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(timeMs));
}

export function primaryAftershockProb(prediction: PredictionResult): number {
  return prediction.mlComparison.watch?.probability ?? prediction.mlComparison.bayesianProb24hM4;
}

export function haversineKmClient(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
