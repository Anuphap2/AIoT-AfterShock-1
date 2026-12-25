import { SiteAlertResults } from './SiteAlertResults';
import { WatchResults } from './WatchResults';
import type { BacktestMetrics } from '../types';

interface BacktestViewProps {
  metrics: BacktestMetrics | null;
}

export function BacktestView({ metrics }: BacktestViewProps) {
  if (!metrics) {
    return (
      <div className="obs-panel p-6 space-y-3" aria-busy="true">
        <div className="h-6 w-48 rounded skeleton-shimmer" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="h-24 rounded-xl skeleton-shimmer" />
          <div className="h-24 rounded-xl skeleton-shimmer" />
          <div className="h-24 rounded-xl skeleton-shimmer" />
        </div>
        <div className="h-44 rounded-xl skeleton-shimmer" />
      </div>
    );
  }

  if (metrics.primaryReport) {
    return (
      <div className="space-y-4">
        <WatchResults report={metrics.primaryReport} legacyMetrics={metrics} />
        {metrics.siteAlertReport && <SiteAlertResults report={metrics.siteAlertReport} />}
      </div>
    );
  }

  return (
    <section className="obs-panel p-6 text-sm text-secondary-ink">
      ยังไม่มีรายงานผลทดสอบหลัก (primaryReport) จาก Python ML Pipeline
    </section>
  );
}
