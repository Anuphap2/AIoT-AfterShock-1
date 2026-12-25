import { useI18n } from '../lib/i18n';

export type AppThemeMode = 'observatory-light' | 'observatory-dark';

interface LiquidThemeSwitcherProps {
  theme: AppThemeMode;
  onChange: (theme: AppThemeMode) => void;
}

export function LiquidThemeSwitcher({ theme, onChange }: LiquidThemeSwitcherProps) {
  const { t, pick } = useI18n();
  const isDark = theme === 'observatory-dark';

  return (
    <div
      role="radiogroup"
      aria-label={pick('เลือกธีมกลางวันหรือกลางคืน', 'Choose day or night theme', '选择日间或夜间主题')}
      className="relative grid grid-cols-2 items-center w-full h-11 p-1 rounded-full overflow-hidden bg-base-content/[0.08] border border-base-content/10"
    >
      {/* Pixel-perfect sliding thumb */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-base-100 shadow-[0_2px_8px_rgba(0,0,0,0.16)] transition-transform duration-300"
        style={{
          transitionTimingFunction: 'cubic-bezier(0.34, 1.38, 0.64, 1)',
          transform: isDark ? 'translateX(100%)' : 'translateX(0%)',
        }}
      />

      <button
        type="button"
        role="radio"
        aria-checked={!isDark}
        onClick={() => onChange('observatory-light')}
        className={`relative z-10 flex items-center justify-center gap-1.5 h-full rounded-full text-xs font-semibold transition-colors cursor-pointer ${
          !isDark ? 'text-base-content' : 'text-secondary-ink hover:text-base-content'
        }`}
      >
        <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 36 36">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M18 12a6 6 0 1 1 0 12 6 6 0 0 1 0-12Zm0 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"
            clipRule="evenodd"
          />
          <path
            fill="currentColor"
            d="M17 6.038a1 1 0 1 1 2 0v3a1 1 0 0 1-2 0v-3ZM24.244 7.742a1 1 0 1 1 1.618 1.176L24.1 11.345a1 1 0 1 1-1.618-1.176l1.763-2.427ZM29.104 13.379a1 1 0 0 1 .618 1.902l-2.854.927a1 1 0 1 1-.618-1.902l2.854-.927ZM29.722 20.795a1 1 0 0 1-.619 1.902l-2.853-.927a1 1 0 1 1 .618-1.902l2.854.927ZM25.862 27.159a1 1 0 0 1-1.618 1.175l-1.763-2.427a1 1 0 1 1 1.618-1.175l1.763 2.427ZM19 30.038a1 1 0 0 1-2 0v-3a1 1 0 1 1 2 0v3ZM11.755 28.334a1 1 0 0 1-1.618-1.175l1.764-2.427a1 1 0 1 1 1.618 1.175l-1.764 2.427ZM6.896 22.697a1 1 0 1 1-.618-1.902l2.853-.927a1 1 0 1 1 .618 1.902l-2.853.927ZM6.278 15.28a1 1 0 1 1 .618-1.901l2.853.927a1 1 0 1 1-.618 1.902l-2.853-.927ZM10.137 8.918a1 1 0 0 1 1.618-1.176l1.764 2.427a1 1 0 0 1-1.618 1.176l-1.764-2.427Z"
          />
        </svg>
        <span>{t('day')}</span>
      </button>

      <button
        type="button"
        role="radio"
        aria-checked={isDark}
        onClick={() => onChange('observatory-dark')}
        className={`relative z-10 flex items-center justify-center gap-1.5 h-full rounded-full text-xs font-semibold transition-colors cursor-pointer ${
          isDark ? 'text-base-content' : 'text-secondary-ink hover:text-base-content'
        }`}
      >
        <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 36 36">
          <path
            fill="currentColor"
            d="M12.5 8.473a10.968 10.968 0 0 1 8.785-.97 7.435 7.435 0 0 0-3.737 4.672l-.09.373A7.454 7.454 0 0 0 28.732 20.4a10.97 10.97 0 0 1-5.232 7.125l-.497.27c-5.014 2.566-11.175.916-14.234-3.813l-.295-.483C5.53 18.403 7.13 11.93 12.017 8.77l.483-.297Zm4.234.616a8.946 8.946 0 0 0-2.805.883l-.429.234A9 9 0 0 0 10.206 22.5l.241.395A9 9 0 0 0 22.5 25.794l.416-.255a8.94 8.94 0 0 0 2.167-1.99 9.433 9.433 0 0 1-2.782-.313c-5.043-1.352-8.036-6.535-6.686-11.578l.147-.491c.242-.745.573-1.44.972-2.078Z"
          />
        </svg>
        <span>{t('night')}</span>
      </button>
    </div>
  );
}
