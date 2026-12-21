export type SafetyPose =
  | 'drop'
  | 'cover'
  | 'hold'
  | 'stay-away'
  | 'no-elevator'
  | 'evacuate'
  | 'assembly'
  | 'calm'
  | 'monitor';

interface SafetyPictogramProps {
  pose: SafetyPose;
  className?: string;
}

/**
 * ISO 7010 / AIGA Universal Signage Safety Pictograms
 * High-contrast solid safety-color sign plates with crisp geometric white/dark
 * human silhouettes and purposeful micro-animations for split-second recognition.
 *
 * Color Standard (ISO 7010):
 * - Red    (#D92D20): Emergency action / Prohibition
 * - Green  (#008A4B): Safe condition / Emergency Exit / Assembly Point
 * - Amber  (#F59E0B): Warning / Caution (with high-contrast #111827 figure)
 * - Blue   (#0066CC): Mandatory information / Monitoring
 */
export function SafetyPictogram({ pose, className = 'w-14 h-14' }: SafetyPictogramProps) {
  switch (pose) {
    /* ISO RED — DROP UNDER STURDY TABLE */
    case 'drop':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0 drop-shadow-sm`} aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#D92D20" />
          <rect x="3" y="3" width="58" height="58" rx="11.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="1.5" />
          {/* Sturdy Table */}
          <g className="picto-table-shake" fill="#FFFFFF">
            <rect x="10" y="21" width="44" height="5" rx="2" />
            <rect x="13" y="25" width="4.5" height="27" rx="1.8" />
            <rect x="46.5" y="25" width="4.5" height="27" rx="1.8" />
          </g>
          {/* Crouched Person Under Table */}
          <g className="picto-drop-body" fill="#FFFFFF">
            <circle cx="36" cy="34.5" r="4.6" />
            <path d="M21.5 47 C21.5 40.5 27.5 39 34.5 41 L40.5 43.8 C42.8 45 42.4 49 39.5 49 H23.8 C22.2 49 21.5 48.2 21.5 47 Z" />
            <path d="M35.5 40 L41 33.5" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" />
            <rect x="21" y="48.5" width="16.5" height="4" rx="2" />
          </g>
          {/* Downward Action Chevron */}
          <path
            d="M32 9.5 V16.5 M28.5 13.5 L32 17 L35.5 13.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="picto-arrow-down"
          />
        </svg>
      );

    /* ISO RED — COVER HEAD & NECK */
    case 'cover':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0 drop-shadow-sm`} aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#D92D20" />
          <rect x="3" y="3" width="58" height="58" rx="11.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="1.5" />
          {/* Falling Debris */}
          <g className="picto-debris" fill="#FDE047">
            <rect x="14" y="11" width="6.5" height="6.5" rx="1.5" transform="rotate(20 17 14)" />
            <rect x="43.5" y="10.5" width="6.5" height="6.5" rx="1.5" transform="rotate(-18 47 14)" />
          </g>
          {/* Protective Shield Arc */}
          <path
            d="M15 29 C20 18.5 44 18.5 49 29"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeOpacity="0.65"
          />
          {/* Person Covering Head */}
          <g className="picto-crouch-pulse" fill="#FFFFFF">
            <circle cx="32" cy="34" r="5.2" />
            <path
              d="M21.5 43.5 C20.5 32 25.5 27.5 32 27.5 C38.5 27.5 43.5 32 42.5 43.5"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="4.4"
              strokeLinecap="round"
            />
            <rect x="23" y="41.5" width="18" height="11.5" rx="5.5" />
          </g>
        </svg>
      );

    /* ISO RED — HOLD ON TO TABLE LEG */
    case 'hold':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0 drop-shadow-sm`} aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#D92D20" />
          <rect x="3" y="3" width="58" height="58" rx="11.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="1.5" />
          <g className="picto-table-shake" fill="#FFFFFF">
            <rect x="10" y="16.5" width="44" height="5.2" rx="2" />
            <rect x="13.5" y="21" width="4.5" height="31.5" rx="1.8" />
            <rect x="46" y="21" width="4.5" height="31.5" rx="1.8" />
            <circle cx="32" cy="33.5" r="4.8" />
            <path d="M27.5 38 L17.5 34" stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" />
            <path d="M25 46 C26 40 34 39 39.5 43.5 L41.5 52 H24.5 Z" />
          </g>
        </svg>
      );

    /* ISO PROHIBITION — DO NOT USE ELEVATOR (WHITE PLATE + RED SLASH RING) */
    case 'no-elevator':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0 drop-shadow-sm`} aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#FFFFFF" />
          <rect x="1.5" y="1.5" width="61" height="61" rx="12.5" fill="none" stroke="#D92D20" strokeWidth="2.5" />
          {/* Dark Elevator Cabin + Silhouettes */}
          <rect x="20" y="20" width="24" height="25" rx="3" fill="none" stroke="#111827" strokeWidth="2.6" />
          <circle cx="28" cy="28" r="2.6" fill="#111827" />
          <rect x="25.2" y="31.5" width="5.6" height="9.5" rx="2" fill="#111827" />
          <circle cx="36" cy="28" r="2.6" fill="#111827" />
          <rect x="33.2" y="31.5" width="5.6" height="9.5" rx="2" fill="#111827" />
          {/* Up/Down Mini Arrows */}
          <path d="M27 15.5 L29 12.5 L31 15.5 Z M33 12.5 L35 15.5 L37 12.5 Z" fill="#111827" />
          {/* ISO 7010 Prohibition Red Ring + Diagonal Slash */}
          <circle cx="32" cy="32" r="23" fill="none" stroke="#D92D20" strokeWidth="5.2" />
          <line x1="16" y1="16" x2="48" y2="48" stroke="#D92D20" strokeWidth="5.2" strokeLinecap="round" />
        </svg>
      );

    /* ISO 7010 E001 GREEN — EMERGENCY EXIT / EVACUATE */
    case 'evacuate':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0 drop-shadow-sm`} aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#008A4B" />
          <rect x="3" y="3" width="58" height="58" rx="11.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.5" />
          {/* Open Exit Door Frame */}
          <rect x="38" y="13" width="14" height="38" rx="2" fill="#FFFFFF" />
          {/* Iconic ISO Running Person */}
          <g className="picto-step-away" fill="#FFFFFF">
            <circle cx="29" cy="18.5" r="4.4" />
            {/* Torso + Leading Arm */}
            <path d="M24 25 L33 25.5 L39 29.5 L37 32.5 L31.5 29.5 L28 36 L34.5 41.5 L32 49.5 L28 48.5 L30 42.5 L24 38.5 L19 46 L15.5 43.5 L21.5 34.5 L24 28.5 L19.5 28.5 L16 33 L13 30.8 L17.8 25 Z" />
          </g>
          {/* Directional Exit Arrow inside Door */}
          <path d="M41.5 32 H48.5 M46 29 L49 32 L46 35" fill="none" stroke="#008A4B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    /* ISO 7010 E007 GREEN — ASSEMBLY POINT (OPEN SAFE AREA) */
    case 'assembly':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0 drop-shadow-sm`} aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#008A4B" />
          <rect x="3" y="3" width="58" height="58" rx="11.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.5" />
          {/* 4 Inward Corner Arrows (ISO E007) */}
          <g stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path d="M11 11 L18 18 M13 18 H18 V13" />
            <path d="M53 11 L46 18 M51 18 H46 V13" />
            <path d="M11 53 L18 46 M13 46 H18 V51" />
            <path d="M53 53 L46 46 M51 46 H46 V51" />
          </g>
          {/* 3 Standing People in Center */}
          <g fill="#FFFFFF" className="picto-calm-breathe">
            <circle cx="32" cy="23" r="3.4" />
            <rect x="28.5" y="28" width="7" height="13" rx="3" />
            <circle cx="22.5" cy="26" r="2.8" />
            <rect x="19.8" y="30" width="5.4" height="10.5" rx="2.5" />
            <circle cx="41.5" cy="26" r="2.8" />
            <rect x="38.8" y="30" width="5.4" height="10.5" rx="2.5" />
          </g>
        </svg>
      );

    /* ISO WARNING AMBER — STAY AWAY FROM GLASS / HIGH-RISE */
    case 'stay-away':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0 drop-shadow-sm`} aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#F59E0B" />
          <rect x="3" y="3" width="58" height="58" rx="11.5" fill="none" stroke="#111827" strokeOpacity="0.22" strokeWidth="1.5" />
          {/* High-Contrast Dark Building */}
          <g className="picto-table-shake">
            <rect x="11" y="14" width="16" height="36" rx="3" fill="#111827" />
            <rect x="14.5" y="19" width="3.5" height="4" rx="0.8" fill="#F59E0B" />
            <rect x="20" y="19" width="3.5" height="4" rx="0.8" fill="#F59E0B" />
            <rect x="14.5" y="26.5" width="3.5" height="4" rx="0.8" fill="#F59E0B" />
            <rect x="20" y="26.5" width="3.5" height="4" rx="0.8" fill="#F59E0B" />
            <rect x="14.5" y="34" width="3.5" height="4" rx="0.8" fill="#F59E0B" />
            <rect x="20" y="34" width="3.5" height="4" rx="0.8" fill="#F59E0B" />
          </g>
          {/* Person Stepping Back */}
          <g className="picto-step-away" fill="#111827">
            <circle cx="45" cy="19.5" r="4.6" />
            <rect x="40.5" y="25.5" width="9" height="14" rx="4" />
            <path d="M42.5 39 L39 50.5 M47.5 39 L51 50.5" stroke="#111827" strokeWidth="3.8" strokeLinecap="round" />
          </g>
          {/* Step-Away Arrow */}
          <path d="M30 32 H36.5 M33.5 28.8 L37 32 L33.5 35.2" fill="none" stroke="#111827" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    /* ISO MANDATORY BLUE — MONITOR OFFICIAL ALERTS */
    case 'monitor':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0 drop-shadow-sm`} aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#0066CC" />
          <rect x="3" y="3" width="58" height="58" rx="11.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="1.5" />
          {/* Crisp White Phone Outline */}
          <rect x="18.5" y="11.5" width="27" height="41" rx="5.5" fill="none" stroke="#FFFFFF" strokeWidth="2.8" />
          <rect x="28" y="15.5" width="8" height="2" rx="1" fill="#FFFFFF" />
          {/* Live Seismic Waveform */}
          <path
            d="M23 33 H27 L29.5 25.5 L33 38.5 L35.5 30 L37.5 33 H41"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="picto-crouch-pulse"
          />
          {/* Verified Green Signal Badge */}
          <circle cx="46.5" cy="17.5" r="6.5" fill="#22C55E" stroke="#0066CC" strokeWidth="2" className="picto-calm-breathe" />
          <path d="M43.8 17.5 L45.6 19.3 L49.4 15.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    /* ISO SAFE GREEN — SAFE / NORMAL CONDITION */
    case 'calm':
    default:
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0 drop-shadow-sm`} aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#008A4B" />
          <rect x="3" y="3" width="58" height="58" rx="11.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.5" />
          {/* Crisp Standing Human Silhouette */}
          <g className="picto-calm-breathe" fill="#FFFFFF">
            <circle cx="26.5" cy="18.5" r="5" />
            <rect x="21" y="25.5" width="11" height="15" rx="5" />
            <path d="M23.5 39.5 L21 51.5 M29.5 39.5 L32 51.5" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" />
          </g>
          {/* High-Contrast Check Badge */}
          <circle cx="45.5" cy="24" r="9.5" fill="#FFFFFF" className="picto-crouch-pulse" />
          <path
            d="M41.2 24 L44.2 27.2 L50 21"
            fill="none"
            stroke="#008A4B"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

interface UniversalSignTileProps {
  pose: SafetyPose;
  code: string;
  label: string;
  sublabel?: string;
}

/**
 * Compact ISO 7010 Universal Signage Card — instant visual wayfinding
 * (Sign Plate + Short Bold Action Title + Optional 1-line Note).
 */
export function UniversalSignTile({ pose, code, label, sublabel }: UniversalSignTileProps) {
  return (
    <div className="rounded-2xl bg-base-200/75 border border-base-300/60 p-3 flex items-center gap-3">
      <SafetyPictogram pose={pose} className="w-13 h-13" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="font-data text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-base-content/10 text-secondary-ink">
            {code}
          </span>
        </div>
        <div className="font-bold text-sm text-base-content leading-snug mt-0.5 truncate">
          {label}
        </div>
        {sublabel && (
          <p className="text-[11.5px] text-secondary-ink leading-snug mt-0.5 line-clamp-2">
            {sublabel}
          </p>
        )}
      </div>
    </div>
  );
}
