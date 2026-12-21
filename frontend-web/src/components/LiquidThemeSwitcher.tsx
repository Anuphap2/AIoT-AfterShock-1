import { useRef, useState } from 'react';

export type AppThemeMode = 'observatory-light' | 'observatory-dark' | 'observatory-dim';

interface LiquidThemeSwitcherProps {
  theme: AppThemeMode;
  onChange: (theme: AppThemeMode) => void;
}

const OPTION_MAP: Record<AppThemeMode, { val: 'light' | 'dark' | 'dim'; idx: '1' | '2' | '3' }> = {
  'observatory-light': { val: 'light', idx: '1' },
  'observatory-dark': { val: 'dark', idx: '2' },
  'observatory-dim': { val: 'dim', idx: '3' },
};

const REVERSE_MAP: Record<'light' | 'dark' | 'dim', AppThemeMode> = {
  light: 'observatory-light',
  dark: 'observatory-dark',
  dim: 'observatory-dim',
};

export function LiquidThemeSwitcher({ theme, onChange }: LiquidThemeSwitcherProps) {
  const current = OPTION_MAP[theme];
  const prevRef = useRef<'1' | '2' | '3'>(current.idx);
  const [previousIdx, setPreviousIdx] = useState<'1' | '2' | '3'>(current.idx);

  const handleSelect = (val: 'light' | 'dark' | 'dim', nextIdx: '1' | '2' | '3') => {
    setPreviousIdx(prevRef.current);
    prevRef.current = nextIdx;
    onChange(REVERSE_MAP[val]);
  };

  return (
    <fieldset
      className="switcher"
      data-previous={previousIdx}
      aria-label="เลือกธีม กลางวัน กลางคืน หรือสลัว"
    >
      <legend className="switcher__legend">Choose theme</legend>

      <label className="switcher__option" title="กลางวัน (Light)">
        <input
          className="switcher__input"
          type="radio"
          name="ios-liquid-theme"
          value="light"
          data-option="1"
          checked={current.val === 'light'}
          onChange={() => handleSelect('light', '1')}
        />
        <svg className="switcher__icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 36 36">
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
      </label>

      <label className="switcher__option" title="กลางคืน (Dark)">
        <input
          className="switcher__input"
          type="radio"
          name="ios-liquid-theme"
          value="dark"
          data-option="2"
          checked={current.val === 'dark'}
          onChange={() => handleSelect('dark', '2')}
        />
        <svg className="switcher__icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 36 36">
          <path
            fill="currentColor"
            d="M12.5 8.473a10.968 10.968 0 0 1 8.785-.97 7.435 7.435 0 0 0-3.737 4.672l-.09.373A7.454 7.454 0 0 0 28.732 20.4a10.97 10.97 0 0 1-5.232 7.125l-.497.27c-5.014 2.566-11.175.916-14.234-3.813l-.295-.483C5.53 18.403 7.13 11.93 12.017 8.77l.483-.297Zm4.234.616a8.946 8.946 0 0 0-2.805.883l-.429.234A9 9 0 0 0 10.206 22.5l.241.395A9 9 0 0 0 22.5 25.794l.416-.255a8.94 8.94 0 0 0 2.167-1.99 9.433 9.433 0 0 1-2.782-.313c-5.043-1.352-8.036-6.535-6.686-11.578l.147-.491c.242-.745.573-1.44.972-2.078Z"
          />
        </svg>
      </label>

      <label className="switcher__option" title="สลัว (Dim)">
        <input
          className="switcher__input"
          type="radio"
          name="ios-liquid-theme"
          value="dim"
          data-option="3"
          checked={current.val === 'dim'}
          onChange={() => handleSelect('dim', '3')}
        />
        <svg className="switcher__icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 36 36">
          <path
            fill="currentColor"
            d="M5 21a1 1 0 0 1 1-1h24a1 1 0 1 1 0 2H6a1 1 0 0 1-1-1ZM12 25a1 1 0 0 1 1-1h10a1 1 0 1 1 0 2H13a1 1 0 0 1-1-1ZM15 29a1 1 0 0 1 1-1h4a1 1 0 1 1 0 2h-4a1 1 0 0 1-1-1ZM18 13a6 6 0 0 1 5.915 7h-2.041A4.005 4.005 0 0 0 18 15a4 4 0 0 0-3.874 5h-2.041A6 6 0 0 1 18 13ZM17 7.038a1 1 0 1 1 2 0v3a1 1 0 0 1-2 0v-3ZM24.244 8.742a1 1 0 1 1 1.618 1.176L24.1 12.345a1 1 0 1 1-1.618-1.176l1.763-2.427ZM29.104 14.379a1 1 0 0 1 .618 1.902l-2.854.927a1 1 0 1 1-.618-1.902l2.854-.927ZM6.278 16.28a1 1 0 1 1 .618-1.901l2.853.927a1 1 0 1 1-.618 1.902l-2.853-.927ZM10.137 9.918a1 1 0 0 1 1.618-1.176l1.764 2.427a1 1 0 0 1-1.618 1.176l-1.764-2.427Z"
          />
        </svg>
      </label>

      {/* SVG Liquid Refraction Displacement Filter */}
      <div className="switcher__filter" aria-hidden="true">
        <svg>
          <filter id="liquid-switcher-filter" primitiveUnits="objectBoundingBox">
            <feTurbulence type="fractalNoise" baseFrequency="0.02 0.04" numOctaves="2" result="noise" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="0.02" result="blur" />
            <feDisplacementMap in="blur" in2="noise" scale="0.04" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      </div>
    </fieldset>
  );
}
