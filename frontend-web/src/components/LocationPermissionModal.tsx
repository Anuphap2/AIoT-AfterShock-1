import { LocateFixed, MapPin, Navigation, X } from 'lucide-react';
import { CountryFlag } from '../lib/flags';
import { useI18n } from '../lib/i18n';
import { useDialog } from '../lib/useDialog';

interface LocationPermissionModalProps {
  open: boolean;
  locating: boolean;
  errorMsg: string | null;
  onAllowGps: () => void;
  onChooseManually: () => void;
  onDismiss: () => void;
}

export function LocationPermissionModal({
  open,
  locating,
  errorMsg,
  onAllowGps,
  onChooseManually,
  onDismiss,
}: LocationPermissionModalProps) {
  const { pick } = useI18n();
  const dialogRef = useDialog(open, onDismiss);
  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      className="ios-backdrop-enter fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/35 backdrop-blur-[4px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="loc-perm-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="ios-sheet-enter obs-float w-full sm:max-w-[360px] rounded-t-[28px] sm:rounded-[28px] max-h-[96dvh] overflow-y-auto thin-scroll p-6 text-center space-y-4">
        <div className="flex justify-end -mt-2 -mr-2">
          <button
            type="button"
            onClick={onDismiss}
            aria-label={pick('ปิดหน้าต่างขอสิทธิ์ตำแหน่ง', 'Close location request', '关闭位置请求')}
            className="btn btn-circle btn-ghost w-11 h-11"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Apple-style pulsing Location Icon */}
        <div className="relative mx-auto w-16 h-16 flex items-center justify-center -mt-3">
          <span className="seismic-pulse-ring absolute inset-0 rounded-full bg-[#007AFF]/20" />
          <span className="relative w-14 h-14 rounded-2xl bg-gradient-to-br from-[#0A84FF] to-[#0055D4] text-white flex items-center justify-center shadow-[0_10px_24px_-6px_rgba(0,122,255,0.55)]">
            <Navigation className="w-7 h-7 fill-current" />
          </span>
        </div>

        <div className="space-y-1.5">
          <h2 id="loc-perm-title" className="text-lg font-bold tracking-[-0.02em] text-base-content">
            {pick('อนุญาตเปิดตำแหน่งของคุณไหม?', 'Allow Location Access?', '允许获取您的位置吗？')}
          </h2>
          <p className="text-xs text-secondary-ink leading-relaxed">
            {pick(
              'เพื่อปักหมุดจุดของคุณบนแผนที่อัตโนมัติ และคำนวณระยะห่าง แรงสั่นสะเทือน (MMI) กับเวลาคลื่นถึงพื้นที่จริงของคุณ',
              'Automatically pin your location to calculate real distance, estimated shaking (MMI), and wave arrival time.',
              '自动在地图上标记您的位置，精准计算震中距、预估烈度 (MMI) 与地震波到达时间。'
            )}
          </p>
          <p className="text-xs text-secondary-ink leading-relaxed">
            {pick(
              'ตำแหน่งละเอียดอยู่ในเครื่องของคุณ ระบบรับเฉพาะพิกัดปัดเศษราว 1 กม. เพื่อคำนวณ ไม่บันทึกลงฐานข้อมูล',
              'Your exact position stays on this device. We receive it rounded to about 1 km for the calculation and do not save it to our database.',
              '精确位置仅保留在您的设备上。系统只接收约 1 公里精度的坐标用于计算，不会存入数据库。'
            )}{' '}
            <a href="/privacy.html" target="_blank" rel="noreferrer" className="underline underline-offset-2 text-base-content">
              {pick('นโยบายความเป็นส่วนตัว', 'Privacy policy', '隐私政策')}
            </a>
          </p>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-2xl bg-error/12 border border-error/25 px-3 py-2 text-xs text-error text-left"
          >
            {errorMsg}
          </div>
        )}

        <div className="space-y-2 pt-1">
          <button
            type="button"
            disabled={locating}
            onClick={onAllowGps}
            className="ios-press w-full py-3 px-4 rounded-2xl bg-[#0066D6] hover:bg-[#0055B3] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_8px_20px_-6px_rgba(0,122,255,0.55)] cursor-pointer disabled:opacity-60"
          >
            <LocateFixed className={`w-4 h-4 ${locating ? 'animate-spin' : ''}`} />
            <span>{locating ? pick('กำลังค้นหาตำแหน่ง GPS...', 'Locating GPS...', '正在获取 GPS...') : pick('อนุญาตขณะใช้งาน (GPS)', 'Allow While Using (GPS)', '使用时允许 (GPS)')}</span>
          </button>

          <button
            type="button"
            onClick={onChooseManually}
            className="ios-press w-full min-h-11 py-2.5 px-4 rounded-2xl bg-base-200/90 hover:bg-base-200 text-base-content text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5 text-primary" />
            <span>{pick('เลือกจังหวัดหรือกรอกพิกัดเอง', 'Search City or Enter Coordinates', '手动搜索城市或输入坐标')}</span>
          </button>

          <button
            type="button"
            onClick={onDismiss}
            className="ios-press w-full min-h-11 py-2 px-4 rounded-2xl text-xs font-medium text-secondary-ink hover:text-base-content flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <CountryFlag code="TH" className="w-4 h-3" />
            <span>{pick('ใช้กรุงเทพฯ ไปก่อน', 'Use Bangkok for now', '暂用曼谷作为默认位置')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
