export const hours = [1 / 60, 3 / 60, 5 / 60, 15 / 60, .5, 1, 6, 12, 24];

export function timeLabel(hour: number) {
  const minutes = Math.round(hour * 60);
  if (minutes < 60) return minutes + ' นาที';
  const remainder = minutes % 60;
  return Math.floor(minutes / 60) + ' ชม.' + (remainder ? ' ' + remainder + ' นาที' : '');
}

export const watchLabels = {
  MONITOR: 'ติดตามข้อมูล',
  WATCH: 'เฝ้าระวังแบบเงียบ',
  ELEVATED: 'เฝ้าระวังระดับสูง',
};
