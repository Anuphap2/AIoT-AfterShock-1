export function formatThaiDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 วินาที';
  if (seconds < 60) {
    return `${seconds.toFixed(1)} วินาที`;
  }
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) {
    return secs > 0 ? `${mins} นาที ${secs} วินาที` : `${mins} นาที`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs} ชม. ${remMins} นาที` : `${hrs} ชม.`;
}

export function formatClockMMSS(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatWaitHoursThai(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) {
    return 'โอกาส < 50% ภายใน 30 วัน';
  }
  if (hours < 1) {
    return `~${Math.max(1, Math.round(hours * 60))} นาที`;
  }
  if (hours < 24) {
    return `~${hours.toFixed(1)} ชั่วโมง`;
  }
  return `~${(hours / 24).toFixed(1)} วัน`;
}

export function formatRangeThaiDuration(minSec: number, maxSec: number): string {
  if (Math.abs(maxSec - minSec) < 1) {
    return formatThaiDuration(maxSec);
  }
  return `${formatThaiDuration(minSec)} – ${formatThaiDuration(maxSec)}`;
}

export function formatThaiDateTime(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }) + ' น.';
}

export function formatThaiShortTime(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
