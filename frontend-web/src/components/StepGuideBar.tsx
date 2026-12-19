import { Check, ChevronRight, HelpCircle, X } from 'lucide-react';

export interface StepGuideItem {
  num: number;
  title: string;
  hint: string;
  done?: boolean;
  active?: boolean;
  onClick?: () => void;
}

interface StepGuideBarProps {
  mode: 'live' | 'simulation';
  steps: StepGuideItem[];
  collapsed: boolean;
  onToggleCollapsed: (next: boolean) => void;
}

export function StepGuideBar({
  mode,
  steps,
  collapsed,
  onToggleCollapsed,
}: StepGuideBarProps) {
  if (collapsed) {
    return (
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onToggleCollapsed(false)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-base-content/70 hover:text-primary bg-base-100 border border-base-300 rounded-full px-3 py-1.5 transition-colors cursor-pointer shadow-xs"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          ดูขั้นตอนการใช้งาน (1 → 2 → 3)
        </button>
      </div>
    );
  }

  const isSim = mode === 'simulation';

  return (
    <section
      aria-label="ขั้นตอนการใช้งาน"
      className={`surface-card px-3 py-2.5 sm:px-4 sm:py-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5 ${
        isSim ? 'border-accent/35 bg-accent/[0.03]' : 'border-primary/25 bg-primary/[0.025]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 shrink-0">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
            isSim ? 'text-accent' : 'text-primary'
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5 shrink-0" />
          {isSim ? 'วิธีลองจำลอง:' : 'วิธีเช็กง่าย ๆ:'}
        </span>

        <button
          type="button"
          onClick={() => onToggleCollapsed(true)}
          aria-label="ซ่อนแถบขั้นตอน"
          title="ซ่อนคู่มือ"
          className="btn btn-xs btn-ghost btn-circle sm:hidden"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <ol className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-1 flex-1 min-w-0">
        {steps.map((step, idx) => {
          const badgeTone = step.done
            ? 'bg-success text-success-content'
            : step.active
              ? isSim
                ? 'bg-accent text-accent-content shadow-xs'
                : 'bg-primary text-primary-content shadow-xs'
              : 'bg-base-200 text-base-content/75 border border-base-300';

          const chipTone = step.active
            ? isSim
              ? 'bg-accent/10 border-accent/35 text-base-content'
              : 'bg-primary/10 border-primary/30 text-base-content'
            : step.done
              ? 'bg-base-100/80 border-success/25 text-base-content/85 hover:bg-base-100'
              : 'bg-base-100/60 border-base-300/80 text-base-content/75 hover:bg-base-100';

          return (
            <li key={step.num} className="flex items-center gap-1 min-w-0 flex-1">
              <button
                type="button"
                onClick={step.onClick}
                className={`w-full flex items-center gap-2 text-left rounded-lg border px-2.5 py-1.5 transition-all cursor-pointer min-h-[38px] ${chipTone}`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold font-data shrink-0 ${badgeTone}`}
                >
                  {step.done ? <Check className="w-3 h-3 stroke-[2.8]" /> : step.num}
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block text-xs font-semibold truncate">{step.title}</span>
                  <span className="block text-[11px] text-base-content/60 truncate">
                    {step.hint}
                  </span>
                </span>
              </button>
              {idx < steps.length - 1 && (
                <ChevronRight
                  className="w-3.5 h-3.5 text-base-content/35 shrink-0 hidden sm:block"
                  aria-hidden="true"
                />
              )}
            </li>
          );
        })}
      </ol>

      <button
        type="button"
        onClick={() => onToggleCollapsed(true)}
        aria-label="ซ่อนแถบขั้นตอน"
        title="ซ่อนคู่มือ"
        className="btn btn-xs btn-ghost btn-circle hidden sm:inline-flex shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </section>
  );
}
