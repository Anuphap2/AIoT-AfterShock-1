import { WatchResults } from './WatchResults';
import type { BacktestMetrics } from '../types';

interface BacktestViewProps {
  metrics: BacktestMetrics | null;
}

export function BacktestView({ metrics }: BacktestViewProps) {
  if (!metrics || !metrics.primaryReport) {
    return (
      <div className="bg-base-100 border border-base-300 rounded-box p-6 text-sm text-base-content/70">
        กำลังโหลดข้อมูลผลการทดสอบความแม่นยำ...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <WatchResults report={metrics.primaryReport} />
    </div>
  );
}
