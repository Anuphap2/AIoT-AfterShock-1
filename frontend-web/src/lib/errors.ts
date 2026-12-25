/** Thai, English, Chinese: matches the argument order of pick(). */
export type LocalizedText = [th: string, en: string, zh: string];

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** The API answers in English for developers, so people get our own wording by kind of failure. */
export function friendlyError(err: unknown, fallback: LocalizedText): LocalizedText {
  if (!(err instanceof ApiError)) {
    return [
      'เชื่อมต่อระบบไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่',
      'Cannot reach the service. Check your connection and try again.',
      '无法连接服务，请检查网络后重试。',
    ];
  }
  if (err.status === 404) {
    return [
      'ไม่พบเหตุนี้ในระบบแล้ว ลองเลือกเหตุอื่นจากรายการ',
      'This event is no longer available. Pick another one from the list.',
      '该地震已不在系统中，请从列表选择其他地震。',
    ];
  }
  if (err.status === 429) {
    return [
      'ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่',
      'Too many requests. Wait a moment and try again.',
      '请求过于频繁，请稍后重试。',
    ];
  }
  if (err.status >= 500) {
    return [
      'ระบบขัดข้องชั่วคราว ลองใหม่อีกครั้ง',
      'The service has a temporary problem. Please try again.',
      '服务暂时出现故障，请重试。',
    ];
  }
  return fallback;
}
