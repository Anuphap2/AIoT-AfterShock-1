import { ResearchSources } from './ResearchSources';
import { SiteAlertResults } from './SiteAlertResults';
import { WatchResults } from './WatchResults';
import { useI18n } from '../lib/i18n';
import type { BacktestMetrics } from '../types';

interface BacktestViewProps {
  metrics: BacktestMetrics | null;
  failed: boolean;
  onRetry: () => void;
}

export function BacktestView({ metrics, failed, onRetry }: BacktestViewProps) {
  const { pick } = useI18n();
  if (!metrics && failed) {
    return (
      <section role="alert" className="obs-panel p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">{pick('โหลดผลทดสอบไม่สำเร็จ', 'Could not load the test results', '无法加载测试结果')}</h1>
          <p className="text-sm text-secondary-ink">
            {pick('ตรวจอินเทอร์เน็ตแล้วลองใหม่', 'Check your connection and try again.', '请检查网络后重试。')}
          </p>
        </div>
        <button type="button" onClick={onRetry} className="btn btn-primary rounded-full min-h-11">
          {pick('ลองใหม่', 'Try again', '重试')}
        </button>
      </section>
    );
  }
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
        <ResearchSources />
      </div>
    );
  }

  return (
    <section className="obs-panel p-6 text-sm text-secondary-ink">
      {pick('ยังไม่มีรายงานผลทดสอบหลัก', 'The main test report is not available yet.', '主要测试报告尚未生成。')}
    </section>
  );
}
