import { Component, type ReactNode } from 'react';
import { useI18n } from '../lib/i18n';

export function PageSkeleton() {
  const { pick } = useI18n();
  return (
    <div className="obs-panel p-6 space-y-3" role="status" aria-label={pick('กำลังโหลด', 'Loading', '正在加载')}>
      <div className="h-6 w-48 rounded skeleton-shimmer" />
      <div className="h-24 rounded-xl skeleton-shimmer" />
      <div className="h-44 rounded-xl skeleton-shimmer" />
    </div>
  );
}

function LoadFailed() {
  const { pick } = useI18n();
  return (
    <div role="alert" className="obs-panel p-6 flex flex-wrap items-center justify-between gap-3 text-sm">
      <span>{pick('เปิดส่วนนี้ไม่สำเร็จ', 'This section could not open.', '无法打开此部分。')}</span>
      <button type="button" onClick={() => window.location.reload()} className="btn btn-primary rounded-full min-h-11">
        {pick('โหลดหน้าใหม่', 'Reload page', '重新加载页面')}
      </button>
    </div>
  );
}

/** A page file can fail to load on a weak connection or right after a deploy; the rest of the app stays usable. */
export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <LoadFailed /> : this.props.children;
  }
}
