import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import type { BacktestMetrics } from '../types';

const MODEL_NOTES: Record<string, string> = {
  RJ89_Baseline: 'สมการสถิติพื้นฐาน Reasenberg–Jones (1989) ใช้ค่าเฉลี่ยภูมิภาค',
  Bayesian_RJ89: 'อัปเดตค่า a แบบ Bayesian หลังเห็นลูกหลงช่วงต้น',
  RandomForest: 'โมเดล Random Forest เรียนรู้คุณลักษณะเชิงกายภาพและประวัติพื้นที่',
  XGBoost: 'Gradient Boosted Trees เน้นการจำแนกเหตุที่มีความเสี่ยงสูง',
  Hybrid: 'ผสานผลจาก Bayesian RJ89 กับโมเดล Machine Learning เพื่อสมดุลความแม่นยำ',
};

export function AiModelLabPage({ backtest }: { backtest: BacktestMetrics | null }) {
  const modelKeys = backtest ? Object.keys(backtest.models) : [];
  const [selectedKey, setSelectedKey] = useState<string>('Hybrid');

  if (!backtest) {
    return (
      <div className="ed-card p-12 text-center text-sm text-[#6b5e58]">
        กำลังโหลดข้อมูลโมเดลจาก /api/metrics/backtest...
      </div>
    );
  }

  const activeKey = backtest.models[selectedKey] ? selectedKey : modelKeys[0];
  const m = backtest.models[activeKey];

  return (
    <div className="space-y-5">
      {/* Model Selector Tabs matching Mockup Page 6 */}
      <div className="ed-card p-3 flex flex-wrap gap-2">
        {modelKeys.map((k) => {
          const active = k === activeKey;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setSelectedKey(k)}
              className={`px-4 py-2 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#8f1d22] text-white'
                  : 'bg-[#f8f5ef] text-[#2b2828] hover:bg-[#fdeae9]'
              }`}
            >
              {k}
              {k === backtest.selectedModel ? ' ★' : ''}
            </button>
          );
        })}
      </div>

      {/* Active Model Summary + Comparison Table */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-5">
        <section className="ed-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-xl text-[#2b2828]">
                สรุปผล ({activeKey})
              </h2>
              <p className="text-xs text-[#6b5e58] mt-1">
                {MODEL_NOTES[activeKey] ?? 'แบบจำลองประเมินความเสี่ยงอาฟเตอร์ช็อก'}
              </p>
            </div>
            {activeKey === backtest.selectedModel && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#166534] bg-[#e8f5e9] px-2.5 py-1 rounded-full shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" /> โมเดลหลัก
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#e6ddd6]">
            <div>
              <div className="text-[11px] text-[#6b5e58]">Precision</div>
              <div className="font-data text-xl font-bold text-[#2b2828]">
                {(m.precision * 100).toFixed(2)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#6b5e58]">Recall</div>
              <div className="font-data text-xl font-bold text-[#2b2828]">
                {(m.recall * 100).toFixed(2)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#6b5e58]">F1-Score</div>
              <div className="font-data text-xl font-bold text-[#8f1d22]">
                {(m.f1 * 100).toFixed(2)}%
              </div>
            </div>
          </div>

          <dl className="text-xs space-y-1.5 pt-2 border-t border-[#e6ddd6]">
            <div className="flex justify-between"><dt className="text-[#6b5e58]">ROC-AUC</dt><dd className="font-data font-semibold">{m.roc_auc.toFixed(4)}</dd></div>
            <div className="flex justify-between"><dt className="text-[#6b5e58]">Brier Score</dt><dd className="font-data font-semibold">{m.brier_score.toFixed(4)}</dd></div>
            <div className="flex justify-between"><dt className="text-[#6b5e58]">Log Loss</dt><dd className="font-data font-semibold">{m.log_loss.toFixed(4)}</dd></div>
            <div className="flex justify-between"><dt className="text-[#6b5e58]">False Alarm Rate</dt><dd className="font-data font-semibold">{(m.false_alarm_rate * 100).toFixed(2)}%</dd></div>
            <div className="flex justify-between"><dt className="text-[#6b5e58]">Decision Threshold</dt><dd className="font-data font-semibold">{m.threshold.toFixed(2)}</dd></div>
          </dl>
        </section>

        <section className="ed-card p-5 overflow-hidden">
          <h2 className="font-display font-bold text-lg text-[#2b2828] mb-3">
            เปรียบเทียบโมเดลทั้งหมด (Out-of-Time Test)
          </h2>
          <div className="overflow-x-auto">
            <table className="table table-sm w-full">
              <thead className="bg-[#f8f5ef] text-[11px] uppercase text-[#6b5e58]">
                <tr>
                  <th>Model</th>
                  <th className="text-right">Precision</th>
                  <th className="text-right">Recall</th>
                  <th className="text-right">F1</th>
                  <th className="text-right">ROC-AUC</th>
                  <th className="text-right">Brier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efe9e2] text-xs font-data">
                {modelKeys.map((k) => {
                  const row = backtest.models[k];
                  const sel = k === activeKey;
                  return (
                    <tr
                      key={k}
                      onClick={() => setSelectedKey(k)}
                      className={`cursor-pointer ${sel ? 'bg-[#fdeae9] font-bold text-[#8f1d22]' : 'hover:bg-[#f8f5ef]'}`}
                    >
                      <td className="font-sans">{k}</td>
                      <td className="text-right">{(row.precision * 100).toFixed(2)}%</td>
                      <td className="text-right">{(row.recall * 100).toFixed(2)}%</td>
                      <td className="text-right">{(row.f1 * 100).toFixed(2)}%</td>
                      <td className="text-right">{row.roc_auc.toFixed(4)}</td>
                      <td className="text-right">{row.brier_score.toFixed(4)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] text-[#6b5e58]">
            ข้อมูลชุดทดสอบ: {backtest.dataset.testCount.toLocaleString()} ลำดับเหตุการณ์ ({backtest.dataset.testDateRange[0]} ถึง {backtest.dataset.testDateRange[1]})
          </p>
        </section>
      </div>
    </div>
  );
}
