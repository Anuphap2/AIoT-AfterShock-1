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
          className="inline-flex items-center gap-1.5 text-xs font-medium text-secondary-ink hover:text-primary bg-base-100 border border-base-300 rounded-full px-3 py-1.5 min-h-[34px] transition-colors cursor-pointer"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          คู่มือ 3 ขั้น
        </button>
      </div>
    );
  }

  const isSim = mode === 'simulation';

  return (
    <section
      aria-label="ขั้นตอนการใช้งาน"
      className="obs-panel px-3 py-2 sm:px-4 sm:py-2 flex flex-col sm:flex-row sm:items-center gap-2"
    >
      <div className="flex items-center justify-between gap-2 shrink-0">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-base-content">
          <HelpCircle className="w-3.5 h-3.5 text-primary shrink-0" />
          {isSim ? 'ขั้นตอนจำลอง' : '3 ขั้นตอน'}
        </span>
        <button
          type="button"
          onClick={() => onToggleCollapsed(true)}
          aria-label="ซ่อนคู่มือ"
          className="btn btn-xs btn-ghost btn-circle sm:hidden"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <ol className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-1 flex-1 min-w-0">
        {steps.map((step, idx) => (
          <li key={step.num} className="flex items-center gap-1 min-w-0 flex-1">
            <button
              type="button"
              onClick={step.onClick}
              className={`w-full flex items-center gap-2 text-left rounded-lg px-2.5 py-1.5 min-h-[38px] border transition-colors cursor-pointer ${
                step.active
                  ? 'bg-primary/[0.08] border-primary/40 text-base-content'
                  : 'bg-base-200/45 border-transparent text-secondary-ink hover:bg-base-200'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold font-data shrink-0 ${
                  step.done
                    ? 'bg-success text-success-content'
                    : step.active
                      ? 'bg-primary text-primary-content'
                      : 'bg-base-100 text-secondary-ink border border-base-300'
                }`}
              >
                {step.done ? <Check className="w-3 h-3 stroke-[2.5]" /> : step.num}
              </span>
              <span className="text-xs truncate">
                <strong className="font-semibold text-base-content">{step.title}</strong>
                <span className="hidden xl:inline text-secondary-ink"> · {step.hint}</span>
              </span>
            </button>
            {idx < steps.length - 1 && (
              <ChevronRight className="w-3.5 h-3.5 text-base-300 shrink-0 hidden sm:block" aria-hidden="true" />
            )}
          </li>
        ))}
      </ol>

      <button
        type="button"
        onClick={() => onToggleCollapsed(true)}
        aria-label="ซ่อนคู่มือ"
        className="btn btn-xs btn-ghost btn-circle hidden sm:inline-flex shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </section>
  );
}
