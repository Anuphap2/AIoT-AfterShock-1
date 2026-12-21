import { Activity, ArrowRight, BarChart3, Clock, Layers, ShieldAlert } from 'lucide-react';
import { CountryBadge } from '../components/CountryBadge';
import { SeismicMap, type MapClickMode } from '../components/SeismicMap';
import { formatThaiShortTime } from '../lib/timeFormat';
import type { BacktestMetrics, PredictionResult, QuakesResponse, StoredQuake } from '../types';
import type { PageId } from '../components/AppShell';

function magBadgeClass(mag: number): string {
  if (mag >= 5.5) return 'bg-[#8f1d22] text-white';
  if (mag >= 4.5) return 'bg-[#b73032] text-white';
  if (mag >= 3.5) return 'bg-[#f59e0b] text-[#2b2828]';
  return 'bg-[#e6ddd6] text-[#2b2828]';
}

export function OverviewPage({
  quakesData,
  selectedQuake,
  prediction,
  backtest,
  userLat,
  userLon,
  locationLabel,
  mapClickMode,
  onChangeClickMode,
  onSelectQuake,
  onOpenEventDetail,
  onChangeUserLocation,
  onNavigate,
}: {
  quakesData: QuakesResponse | null;
  selectedQuake: StoredQuake | null;
  prediction: PredictionResult | null;
  backtest: BacktestMetrics | null;
  userLat: number;
  userLon: number;
  locationLabel: string;
  mapClickMode: MapClickMode;
  onChangeClickMode: (m: MapClickMode) => void;
  onSelectQuake: (q: StoredQuake) => void;
  onOpenEventDetail: (q: StoredQuake) => void;
  onChangeUserLocation: (lat: number, lon: number, label?: string) => void;
  onNavigate: (page: PageId) => void;
}) {
  const events = quakesData?.events ?? [];
  const largest = events.length > 0 ? [...events].sort((a, b) => b.mag - a.mag)[0] : null;
  const recentTop = events.slice(0, 6);
  const hybrid = backtest?.models?.Hybrid ?? backtest?.models?.RandomForest ?? null;
  const accuracyPct = hybrid ? (hybrid.accuracy * 100).toFixed(2) : null;
  const brierVal = hybrid ? hybrid.brier_score.toFixed(4) : null;

  return (
    <div className="space-y-5">
      {/* Top 4 Editorial KPI Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="ed-card p-4 bg-[#8f1d22] text-white border-[#8f1d22]">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-white/80">
            <span>ขนาดสูงสุดใน 7 วัน</span>
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="mt-1.5 font-display font-bold text-3xl leading-none tabular-nums">
            {largest ? `M ${largest.mag.toFixed(1)}` : '—'}
          </div>
          <div className="mt-1.5 text-[11px] text-white/85 truncate">
            {largest ? largest.place : 'กำลังโหลดข้อมูล...'}
          </div>
        </div>

        <div className="ed-card p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#6b5e58]">
            <span>เหตุการณ์ 24 ชม. (M2+)</span>
            <Clock className="w-4 h-4 text-[#8f1d22]" />
          </div>
          <div className="mt-1.5 font-display font-bold text-3xl text-[#2b2828] leading-none tabular-nums">
            {quakesData ? quakesData.cumulativeCounts24h.m2Plus : '—'}
          </div>
          <div className="mt-1.5 text-[11px] text-[#6b5e58]">
            M4+: {quakesData?.cumulativeCounts24h.m4Plus ?? '—'} · รวม 7 วัน: {events.length}
          </div>
        </div>

        <div className="ed-card p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#6b5e58]">
            <span>Accuracy ({backtest?.selectedModel ?? 'Model'})</span>
            <Activity className="w-4 h-4 text-[#166534]" />
          </div>
          <div className="mt-1.5 font-display font-bold text-3xl text-[#2b2828] leading-none tabular-nums">
            {accuracyPct ? `${accuracyPct}%` : '—'}
          </div>
          <div className="mt-1.5 text-[11px] text-[#6b5e58]">
            ผลประเมิน Backtest (Out-of-time)
          </div>
        </div>

        <div className="ed-card p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#6b5e58]">
            <span>Brier Score (Hybrid)</span>
            <BarChart3 className="w-4 h-4 text-[#8f1d22]" />
          </div>
          <div className="mt-1.5 font-display font-bold text-3xl text-[#2b2828] leading-none tabular-nums">
            {brierVal ?? '—'}
          </div>
          <div className="mt-1.5 text-[11px] text-[#6b5e58]">
            ยิ่งต่ำยิ่งแม่นยำ (0 = สมบูรณ์)
          </div>
        </div>
      </div>

      {/* Main Split: Interactive Map (Left ~63%) + Recent Events with Country Flags (Right ~37%) */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] gap-5 items-stretch">
        <div className="min-w-0">
          <SeismicMap
            quakes={events}
            selectedQuakeId={selectedQuake?.id ?? null}
            prediction={prediction}
            userLat={userLat}
            userLon={userLon}
            locationLabel={locationLabel}
            clickMode={mapClickMode}
            onChangeClickMode={onChangeClickMode}
            onSelectQuake={onSelectQuake}
            onChangeUserLocation={onChangeUserLocation}
          />
        </div>

        <aside className="ed-card p-4 flex flex-col min-w-0">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#e6ddd6]">
            <div>
              <h2 className="font-display font-bold text-lg text-[#2b2828] leading-tight">
                เหตุการณ์ล่าสุด
              </h2>
              <p className="text-[11px] text-[#6b5e58]">
                ข้อมูลจริงจาก USGS / EMSC / TMD ({events.length} เหตุ)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('events')}
              className="text-xs font-semibold text-[#8f1d22] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              ดูทั้งหมด
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 divide-y divide-[#efe9e2] overflow-y-auto thin-scroll mt-1">
            {recentTop.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#6b5e58]">
                กำลังโหลดรายการแผ่นดินไหว...
              </div>
            ) : (
              recentTop.map((q) => {
                const isSelected = selectedQuake?.id === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => onOpenEventDetail(q)}
                    className={`w-full text-left py-2.5 px-2.5 -mx-1 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#fdeae9]' : 'hover:bg-[#f8f5ef]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`font-data text-xs font-bold px-2 py-1 rounded-lg shrink-0 ${magBadgeClass(q.mag)}`}
                      >
                        M {q.mag.toFixed(1)}
                      </span>
                      <div className="min-w-0">
                        <CountryBadge
                          place={q.place}
                          lat={q.lat}
                          lon={q.lon}
                          size={18}
                          className="text-[13px] font-semibold text-[#2b2828]"
                        />
                        <div className="text-[11px] text-[#6b5e58] truncate">
                          {q.place} · ลึก {Math.round(q.depth)} กม.
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[11px] font-data font-medium text-[#2b2828]">
                        {formatThaiShortTime(q.timeMs)}
                      </div>
                      <div className="text-[10px] text-[#6b5e58]">{q.source}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('live')}
            className="mt-3 w-full btn btn-sm bg-[#8f1d22] hover:bg-[#74161a] text-white border-none rounded-[10px]"
          >
            เปิดแผนที่ Live Monitor เต็มรูปแบบ
          </button>
        </aside>
      </div>

      {/* Bottom Hybrid Model Performance Strip */}
      <section className="ed-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#e6ddd6]">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#8f1d22]" />
            <h2 className="font-display font-bold text-base sm:text-lg text-[#2b2828]">
              ประสิทธิภาพแบบจำลอง (Backtest · {hybrid ? 'Hybrid' : '—'})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('evaluation')}
            className="text-xs font-semibold text-[#8f1d22] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            ดูหน้า Model Evaluation
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 pt-3.5">
          {[
            { label: 'Precision', value: hybrid ? `${(hybrid.precision * 100).toFixed(2)}%` : '—' },
            { label: 'Recall', value: hybrid ? `${(hybrid.recall * 100).toFixed(2)}%` : '—' },
            { label: 'F1-Score', value: hybrid ? `${(hybrid.f1 * 100).toFixed(2)}%` : '—' },
            { label: 'ROC-AUC', value: hybrid ? hybrid.roc_auc.toFixed(4) : '—' },
            { label: 'Brier Score', value: hybrid ? hybrid.brier_score.toFixed(4) : '—' },
          ].map((item) => (
            <div key={item.label} className="space-y-0.5">
              <div className="text-[11px] uppercase tracking-wider text-[#6b5e58] font-medium">
                {item.label}
              </div>
              <div className="font-data text-2xl font-bold text-[#2b2828] tabular-nums">
                {item.value}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
