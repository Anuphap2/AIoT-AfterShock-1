import {
  Activity,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  FlaskConical,
  Home,
  List,
  MapPin,
  Menu,
  Radio,
  RefreshCw,
  Settings,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

export type PageId =
  | 'overview'
  | 'live'
  | 'events'
  | 'detail'
  | 'simulation'
  | 'aftershock'
  | 'model-lab'
  | 'evaluation'
  | 'iot'
  | 'history'
  | 'alerts'
  | 'settings';

export interface NavItem {
  id: PageId;
  labelTh: string;
  labelEn: string;
  Icon: typeof Home;
  hideInSidebar?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', labelTh: 'ภาพรวม', labelEn: 'Overview', Icon: Home },
  { id: 'live', labelTh: 'สถานการณ์จริง', labelEn: 'Live Monitor', Icon: Radio },
  { id: 'events', labelTh: 'เหตุการณ์แผ่นดินไหว', labelEn: 'Earthquake Events', Icon: List },
  { id: 'detail', labelTh: 'รายละเอียดเหตุการณ์', labelEn: 'Event Detail', Icon: Activity, hideInSidebar: true },
  { id: 'simulation', labelTh: 'จำลองเหตุการณ์', labelEn: 'Simulation Lab', Icon: FlaskConical },
  { id: 'aftershock', labelTh: 'คาดการณ์อาฟเตอร์ช็อก', labelEn: 'Aftershock Forecast', Icon: TrendingUp },
  { id: 'model-lab', labelTh: 'แบบจำลอง AI', labelEn: 'AI Model Lab', Icon: Sparkles },
  { id: 'evaluation', labelTh: 'ประเมินโมเดล', labelEn: 'Model Evaluation', Icon: BarChart3 },
  { id: 'iot', labelTh: 'IoT (ESP32)', labelEn: 'IoT Control Center', Icon: Cpu },
  { id: 'history', labelTh: 'ข้อมูลย้อนหลัง', labelEn: 'Historical Data', Icon: Database },
  { id: 'alerts', labelTh: 'การแจ้งเตือน', labelEn: 'Alert Center', Icon: Bell },
  { id: 'settings', labelTh: 'ตั้งค่าระบบ', labelEn: 'Settings', Icon: Settings },
];

export const PAGE_TITLES: Record<PageId, { title: string; subtitle: string }> = {
  overview: { title: 'ภาพรวมสถานการณ์แผ่นดินไหว', subtitle: 'Overview · Real-time Monitoring & Model Summary' },
  live: { title: 'สถานการณ์จริง (Live Monitor)', subtitle: 'Real-time Seismic Map & ASEAN Event Feed' },
  events: { title: 'เหตุการณ์แผ่นดินไหว (Events)', subtitle: 'Searchable Catalog & Filters (USGS / EMSC / TMD)' },
  detail: { title: 'รายละเอียดเหตุการณ์ (Event Detail)', subtitle: 'Magnitude, Depth, Wave Travel & Raw Data' },
  simulation: { title: 'จำลองเหตุการณ์แผ่นดินไหว (Simulation Lab)', subtitle: 'Synthetic Scenario & Wave Propagation' },
  aftershock: { title: 'คาดการณ์อาฟเตอร์ช็อก (Aftershock Forecast)', subtitle: 'Bayesian RJ89 + ML Probability & Uncertainty' },
  'model-lab': { title: 'แบบจำลอง AI (AI Model Lab)', subtitle: 'Compare Statistical, Bayesian & ML Models' },
  evaluation: { title: 'ประเมินประสิทธิภาพโมเดล (Model Evaluation)', subtitle: 'Precision, Recall, F1, ROC-AUC, Brier & Calibration' },
  iot: { title: 'ศูนย์ควบคุมอุปกรณ์ IoT (ESP32)', subtitle: 'Virtual Hardware Prototype & Live Alert Status' },
  history: { title: 'ข้อมูลย้อนหลัง (Historical Data)', subtitle: 'Catalog Analytics & CSV Export' },
  alerts: { title: 'การแจ้งเตือน (Alert Center)', subtitle: 'Active Alerts, History & Notification Thresholds' },
  settings: { title: 'ตั้งค่าระบบ (Settings)', subtitle: 'Location, API Health & Display Preferences' },
};

function BrandEmblem({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="w-9 h-9 rounded-full bg-[#8f1d22] text-white flex items-center justify-center shrink-0 shadow-sm">
        <Activity className="w-5 h-5" />
      </div>
      {!compact && (
        <div className="min-w-0 leading-tight">
          <div className="font-display font-bold text-[15px] text-[#8f1d22] truncate">
            Earthquake Monitor
          </div>
          <div className="text-[10.5px] text-[#6b5e58] truncate">
            ระบบติดตามแผ่นดินไหว
          </div>
        </div>
      )}
    </div>
  );
}

export function AppShell({
  activePage,
  onNavigate,
  collapsed,
  onToggleCollapse,
  locationLabel,
  onOpenLocation,
  apiOnline,
  stale,
  syncing,
  onSync,
  activeAlertsCount,
  children,
}: {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  locationLabel: string;
  onOpenLocation: () => void;
  apiOnline: boolean | null;
  stale: boolean;
  syncing: boolean;
  onSync: () => void;
  activeAlertsCount: number;
  children: ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sidebarItems = NAV_ITEMS.filter((i) => !i.hideInSidebar);
  const meta = PAGE_TITLES[activePage];

  const isSelected = (id: PageId) =>
    activePage === id || (activePage === 'detail' && id === 'events');

  const mobileTabs: PageId[] = ['overview', 'live', 'events', 'aftershock'];

  return (
    <div className="min-h-screen flex bg-[#f8f5ef] text-[#2b2828]">
      {/* Desktop Sidebar (Expanded / Collapsed) */}
      <aside
        aria-label="เมนูหลัก"
        className={`hidden lg:flex flex-col sticky top-0 h-screen bg-[#ffffff] border-r border-[#e6ddd6] shrink-0 transition-[width] duration-200 z-30 ${
          collapsed ? 'w-[74px]' : 'w-[244px]'
        }`}
      >
        {/* Brand */}
        <div
          className={`h-16 px-4 border-b border-[#e6ddd6] flex items-center ${
            collapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <BrandEmblem compact={collapsed} />
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden thin-scroll p-3 space-y-1">
          {sidebarItems.map(({ id, labelTh, labelEn, Icon }) => {
            const active = isSelected(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onNavigate(id)}
                title={collapsed ? `${labelTh} (${labelEn})` : undefined}
                aria-current={active ? 'page' : undefined}
                className={`group relative w-full flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-[13.5px] font-medium transition-colors cursor-pointer ${
                  collapsed ? 'justify-center px-0' : ''
                } ${
                  active
                    ? 'bg-[#8f1d22] text-white shadow-sm'
                    : 'text-[#4a423e] hover:bg-[#fdeae9] hover:text-[#8f1d22]'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {!collapsed && (
                  <span className="truncate flex-1 text-left">{labelTh}</span>
                )}
                {!collapsed && id === 'alerts' && activeAlertsCount > 0 && (
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                      active ? 'bg-white text-[#8f1d22]' : 'bg-[#8f1d22] text-white'
                    }`}
                  >
                    {activeAlertsCount}
                  </span>
                )}
                {collapsed && (
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-[68px] top-1/2 -translate-y-1/2 z-50 whitespace-nowrap rounded-lg bg-[#2b2828] text-white px-2.5 py-1.5 text-xs shadow-lg">
                    <span className="font-semibold block leading-tight">{labelTh}</span>
                    <span className="text-[10px] opacity-75">{labelEn}</span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Collapse Toggle Footer */}
        <div className="p-3 border-t border-[#e6ddd6]">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'ขยายแถบเมนู' : 'ย่อแถบเมนู'}
            className="w-full flex items-center justify-center gap-2 rounded-[10px] border border-[#e6ddd6] bg-[#f8f5ef] hover:bg-[#fdeae9] hover:border-[#e7b5b7] hover:text-[#8f1d22] py-2 text-xs font-medium text-[#6b5e58] transition-colors cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4" />
                <span>ย่อแถบเมนู</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Editorial Header */}
        <header className="sticky top-0 z-20 h-16 bg-[#f8f5ef]/95 backdrop-blur border-b border-[#e6ddd6] px-4 lg:px-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="เปิดเมนูทั้งหมด"
              className="lg:hidden btn btn-sm btn-ghost btn-square"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-[17px] sm:text-[20px] text-[#2b2828] truncate leading-tight">
                {meta.title}
              </h1>
              <p className="text-[11px] text-[#6b5e58] truncate hidden sm:block">
                {meta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Live status chip */}
            <div
              className={`hidden md:inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium border ${
                apiOnline === true && !stale
                  ? 'bg-[#e8f5e9] border-[#c8e6c9] text-[#166534]'
                  : stale || apiOnline === false
                    ? 'bg-[#fef3c7] border-[#fde68a] text-[#92400e]'
                    : 'bg-white border-[#e6ddd6] text-[#6b5e58]'
              }`}
            >
              <span className="relative flex h-2 w-2">
                {apiOnline === true && !stale && (
                  <span className="seismic-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#166534] opacity-70" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    apiOnline === true && !stale
                      ? 'bg-[#166534]'
                      : stale || apiOnline === false
                        ? 'bg-[#b45309]'
                        : 'bg-[#6b5e58]'
                  }`}
                />
              </span>
              <span>
                {apiOnline === true && !stale
                  ? 'เชื่อมต่อสด'
                  : stale
                    ? 'ข้อมูลแคช'
                    : apiOnline === false
                      ? 'ออฟไลน์'
                      : 'กำลังเชื่อมต่อ'}
              </span>
            </div>

            {/* Location Picker Button */}
            <button
              type="button"
              onClick={onOpenLocation}
              className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#fdeae9] border border-[#e6ddd6] px-3 py-1.5 text-xs font-medium text-[#2b2828] transition-colors cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-[#8f1d22] shrink-0" />
              <span className="max-w-[96px] sm:max-w-[140px] truncate">{locationLabel}</span>
            </button>

            {/* Sync Button */}
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              title="ซิงค์ข้อมูลล่าสุดจาก USGS / EMSC / TMD"
              className="btn btn-sm btn-circle bg-white hover:bg-[#fdeae9] border-[#e6ddd6] text-[#8f1d22]"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            </button>

            {/* Alerts Button */}
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              aria-label="ศูนย์การแจ้งเตือน"
              className="relative btn btn-sm btn-circle bg-white hover:bg-[#fdeae9] border-[#e6ddd6] text-[#2b2828]"
            >
              <Bell className="w-4 h-4" />
              {activeAlertsCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#8f1d22] text-white text-[9px] font-bold flex items-center justify-center">
                  {activeAlertsCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-7 py-5 pb-24 lg:pb-10 space-y-5">
          {children}
        </main>

        {/* Honest Scientific Footer */}
        <footer className="border-t border-[#e6ddd6] bg-white/70 px-4 lg:px-7 py-3.5 pb-24 lg:pb-4 text-[11px] text-[#6b5e58] flex flex-wrap items-center justify-between gap-2">
          <span>ข้อมูลเปิดจาก USGS, EMSC, กรมอุตุนิยมวิทยา (TMD) และแนวรอยเลื่อน GEM / DMR</span>
          <span>ใช้ติดตามและประเมินความเสี่ยงหลังเหตุเท่านั้น · ไม่ใช่คำเตือนแผ่นดินไหวอย่างเป็นทางการ</span>
        </footer>
      </div>

      {/* Mobile Drawer (All 12 Pages) */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-black/40 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] bg-white h-full shadow-2xl flex flex-col">
            <div className="h-16 px-4 border-b border-[#e6ddd6] flex items-center justify-between">
              <BrandEmblem />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="ปิดเมนู"
                className="btn btn-sm btn-circle btn-ghost"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {sidebarItems.map(({ id, labelTh, labelEn, Icon }) => {
                const active = isSelected(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onNavigate(id);
                      setDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#8f1d22] text-white'
                        : 'text-[#2b2828] hover:bg-[#fdeae9]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <div className="min-w-0 text-left leading-tight">
                      <div className="truncate">{labelTh}</div>
                      <div className={`text-[10px] truncate ${active ? 'text-white/75' : 'text-[#6b5e58]'}`}>
                        {labelEn}
                      </div>
                    </div>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-[#e6ddd6] px-1.5 pt-1.5 pb-safe"
      >
        <div className="grid grid-cols-5 gap-1">
          {mobileTabs.map((tabId) => {
            const item = NAV_ITEMS.find((i) => i.id === tabId)!;
            const active = isSelected(tabId);
            return (
              <button
                key={tabId}
                type="button"
                onClick={() => onNavigate(tabId)}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-medium cursor-pointer ${
                  active ? 'text-[#8f1d22] bg-[#fdeae9] font-bold' : 'text-[#6b5e58]'
                }`}
              >
                <item.Icon className="w-[18px] h-[18px]" />
                <span className="truncate max-w-full px-0.5">
                  {tabId === 'aftershock' ? 'อาฟเตอร์ช็อก' : tabId === 'events' ? 'เหตุการณ์' : item.labelTh}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-medium text-[#6b5e58] cursor-pointer"
          >
            <Menu className="w-[18px] h-[18px]" />
            <span>เพิ่มเติม</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
