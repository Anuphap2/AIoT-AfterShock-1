import type { PredictionResult } from '../types';
import type { UiLang } from './i18n';

export interface ShakingAdvice {
  level: 0 | 1 | 2 | 3;
  shortLabel: string;
  headline: string;
  action: string;
  tone: 'safe' | 'watch' | 'alert' | 'critical';
}

/**
 * Shaking level at the user's location, the only scale the screens use:
 * 0 not felt, 1 light (2.5+), 2 noticeable (4+), 3 strong (5+).
 * Levels 2 and 3 match the shaking alerts in backend-api/src/services/alertEngine.ts.
 */
export function shakeLevel(mmi: number): 0 | 1 | 2 | 3 {
  return mmi >= 5 ? 3 : mmi >= 4 ? 2 : mmi >= 2.5 ? 1 : 0;
}

/** Translate estimated MMI into calm, actionable text in TH / EN / ZH. */
export function describeShaking(mmi: number, lang: UiLang = 'th'): ShakingAdvice {
  const level = shakeLevel(mmi);
  if (level === 3) {
    if (lang === 'en') {
      return {
        level: 3,
        shortLabel: 'Strong shaking',
        headline: 'Strong shaking possible in your area',
        action: 'Drop under a sturdy table, cover your head, and stay away from glass or tall shelves.',
        tone: 'critical',
      };
    }
    if (lang === 'zh') {
      return {
        level: 3,
        shortLabel: '强震感',
        headline: '您所在区域可能出现强烈震感',
        action: '立即趴下并躲在坚固桌下护住头部，远离玻璃和高大柜体直至震动停止。',
        tone: 'critical',
      };
    }
    return {
      level: 3,
      shortLabel: 'สั่นแรง',
      headline: 'พื้นที่ของคุณอาจสั่นแรง',
      action: 'หมอบลง หาที่กำบังใต้โต๊ะแข็งแรง และอยู่ห่างกระจกหรือตู้สูงจนกว่าแรงสั่นจะหยุด',
      tone: 'critical',
    };
  }
  if (level === 2) {
    if (lang === 'en') {
      return {
        level: 2,
        shortLabel: 'Noticeable',
        headline: 'Noticeable shaking likely in your area',
        action: 'Step away from windows and hanging objects; prepare to evacuate high-rise buildings once shaking stops.',
        tone: 'alert',
      };
    }
    if (lang === 'zh') {
      return {
        level: 2,
        shortLabel: '明显震感',
        headline: '您所在区域可能有明显震感',
        action: '远离窗户和悬挂物品；高层建筑住户待震动停止后准备有序撤离。',
        tone: 'alert',
      };
    }
    return {
      level: 2,
      shortLabel: 'สั่นชัดเจน',
      headline: 'พื้นที่ของคุณอาจรู้สึกสั่นชัดเจน',
      action: 'อยู่ห่างกระจกและของที่อาจตกหล่น หากอยู่บนอาคารสูงให้เตรียมพร้อมอพยพหลังแรงสั่นสงบ',
      tone: 'alert',
    };
  }
  if (level === 1) {
    if (lang === 'en') {
      return {
        level: 1,
        shortLabel: 'Light sway',
        headline: 'Light sway possible, especially on upper floors',
        action: 'Stay calm, observe surroundings, and monitor official updates.',
        tone: 'watch',
      };
    }
    if (lang === 'zh') {
      return {
        level: 1,
        shortLabel: '轻微震感',
        headline: '高层建筑可能感到轻微晃动',
        action: '请保持冷静，注意周围情况并关注官方地震速报。',
        tone: 'watch',
      };
    }
    return {
      level: 1,
      shortLabel: 'สั่นเบา ๆ',
      headline: 'อาจรู้สึกสั่นเบา ๆ โดยเฉพาะบนตึกสูง',
      action: 'ยังไม่ต้องตื่นตระหนก สังเกตอาการสั่นและติดตามข่าวจากกรมอุตุนิยมวิทยา',
      tone: 'watch',
    };
  }
  if (lang === 'en') {
    return {
      level: 0,
      shortLabel: 'Not felt',
      headline: 'No felt shaking expected in your area',
      action: 'Epicenter is far from your selected location. Normal activities can continue.',
      tone: 'safe',
    };
  }
  if (lang === 'zh') {
    return {
      level: 0,
      shortLabel: '无震感',
      headline: '您所在区域几乎无震感',
      action: '震中距离您所选位置较远，可正常生活与工作。',
      tone: 'safe',
    };
  }
  return {
    level: 0,
    shortLabel: 'ไม่รู้สึกสั่น',
    headline: 'พื้นที่ของคุณแทบไม่รู้สึกถึงแรงสั่น',
    action: 'เหตุการณ์อยู่ไกลจากตำแหน่งที่คุณเลือก สามารถดำเนินชีวิตได้ตามปกติ',
    tone: 'safe',
  };
}

export function describeMagnitude(mag: number, lang: UiLang = 'th'): string {
  if (lang === 'en') {
    if (mag >= 7.0) return 'Major';
    if (mag >= 6.0) return 'Strong';
    if (mag >= 5.0) return 'Moderate';
    if (mag >= 4.0) return 'Light';
    return 'Minor';
  }
  if (lang === 'zh') {
    if (mag >= 7.0) return '强震';
    if (mag >= 6.0) return '中强震';
    if (mag >= 5.0) return '中等';
    if (mag >= 4.0) return '有感';
    return '微震';
  }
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

export function describeAftershockChance(
  prob: number,
  watchLevel: 'MONITOR' | 'WATCH' | 'ELEVATED' | null,
  lang: UiLang = 'th'
): AftershockSummary {
  if (watchLevel === 'ELEVATED' || prob >= 0.45) {
    if (lang === 'en') {
      return {
        label: 'High Risk',
        detail: 'Elevated chance of M4+ aftershocks within 48h near the epicenter. Avoid damaged structures and follow official alerts.',
        tone: 'alert',
      };
    }
    if (lang === 'zh') {
      return {
        label: '高风险',
        detail: '震后48小时内震中附近发生M4+余震的概率较高，请远离受损建筑并密切关注官方通告。',
        tone: 'alert',
      };
    }
    return {
      label: 'เสี่ยงสูง',
      detail: 'มีโอกาสเกิดแรงสั่นตามมา (ขนาด 4.0+) ภายใน 2 วัน ควรเลี่ยงจุดที่มีรอยร้าวและติดตามข่าวใกล้ชิด',
      tone: 'alert',
    };
  }
  if (watchLevel === 'WATCH' || prob >= 0.15) {
    if (lang === 'en') {
      return {
        label: 'Watch',
        detail: 'Moderate chance of follow-up aftershocks within 48h. Keep checking periodic updates.',
        tone: 'watch',
      };
    }
    if (lang === 'zh') {
      return {
        label: '需持续关注',
        detail: '震后48小时内仍有发生余震的可能，建议定期查看最新动态。',
        tone: 'watch',
      };
    }
    return {
      label: 'จับตาดู',
      detail: 'ยังมีโอกาสเกิดแรงสั่นตามมาได้ภายใน 2 วัน แนะนำเช็กอัปเดตเป็นระยะ',
      tone: 'watch',
    };
  }
  if (lang === 'en') {
    return {
      label: 'Low Risk',
      detail: 'Low probability of M4+ aftershocks during the 48h watch window.',
      tone: 'safe',
    };
  }
  if (lang === 'zh') {
    return {
      label: '低风险',
      detail: '震后48小时内发生M4+余震的概率较低。',
      tone: 'safe',
    };
  }
  return {
    label: 'โอกาสต่ำ',
    detail: 'โอกาสเกิดแรงสั่นตามมาค่อนข้างน้อย ใช้ชีวิตได้ตามปกติ',
    tone: 'safe',
  };
}

export function formatRelativeThaiTime(timeMs: number, nowMs = Date.now(), lang: UiLang = 'th'): string {
  const diffSec = Math.max(0, Math.round((nowMs - timeMs) / 1000));
  if (diffSec < 60) return lang === 'en' ? 'Just now' : lang === 'zh' ? '刚刚' : 'เมื่อสักครู่';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return lang === 'en' ? `${mins}m ago` : lang === 'zh' ? `${mins}分钟前` : `${mins} นาทีที่แล้ว`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return lang === 'en' ? `${hrs}h ago` : lang === 'zh' ? `${hrs}小时前` : `${hrs} ชม. ที่แล้ว`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return lang === 'en' ? `${days}d ago` : lang === 'zh' ? `${days}天前` : `${days} วันที่แล้ว`;
  const locale = lang === 'en' ? 'en-US' : lang === 'zh' ? 'zh-CN' : 'th-TH';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timeMs));
}

export function formatShortThaiDateTime(timeMs: number, lang: UiLang = 'th'): string {
  const locale = lang === 'en' ? 'en-US' : lang === 'zh' ? 'zh-CN' : 'th-TH';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(timeMs));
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
