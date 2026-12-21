export type SafetyPose = 'drop' | 'cover' | 'hold' | 'stay-away' | 'no-elevator' | 'calm' | 'monitor';

interface SafetyPictogramProps {
  pose: SafetyPose;
  className?: string;
}

/**
 * Refined Apple SF-Symbol / Japanese Bosai-style Flat Safety Pictograms
 * Bold rounded silhouettes, soft layered depth, and purposeful motion.
 */
export function SafetyPictogram({ pose, className = 'w-14 h-14' }: SafetyPictogramProps) {
  switch (pose) {
    case 'drop':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <defs>
            <linearGradient id="pg-red" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FF5E54" />
              <stop offset="100%" stopColor="#E02424" />
            </linearGradient>
          </defs>
          <rect width="64" height="64" rx="18" fill="url(#pg-red)" fillOpacity="0.14" />
          {/* Sturdy Table */}
          <g className="picto-table-shake">
            <rect x="9" y="21" width="46" height="5.5" rx="2.75" fill="#1D1D1F" className="dark:fill-white/90" />
            <rect x="13" y="26" width="4.5" height="27" rx="2" fill="#1D1D1F" className="dark:fill-white/90" />
            <rect x="46.5" y="26" width="4.5" height="27" rx="2" fill="#1D1D1F" className="dark:fill-white/90" />
          </g>
          {/* Bold Crouched Person Under Table */}
          <g className="picto-drop-body" fill="url(#pg-red)">
            <circle cx="35.5" cy="34.5" r="4.8" />
            <path d="M21 47.5 C21 40.5 27.5 39 34.5 41.2 L40.5 44 C42.8 45.2 42.5 49.5 39.5 49.5 H23.5 C21.8 49.5 21 48.7 21 47.5 Z" />
            <path d="M35.5 40 L41 33.5" stroke="#E02424" strokeWidth="3.6" strokeLinecap="round" />
            <rect x="20.5" y="48.5" width="17" height="4.5" rx="2.25" />
          </g>
          <path
            d="M32 9 V16.5 M28.5 13.5 L32 17 L35.5 13.5"
            fill="none"
            stroke="#E02424"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="picto-arrow-down"
          />
        </svg>
      );

    case 'cover':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="18" fill="#FF3B30" fillOpacity="0.13" />
          {/* Protective Shield Halo */}
          <path
            d="M16 30 C20 19 44 19 48 30"
            fill="none"
            stroke="#FF3B30"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.45"
          />
          <g className="picto-debris" fill="#FF9500">
            <rect x="14" y="12" width="6" height="6" rx="1.5" transform="rotate(20 17 15)" />
            <rect x="44" y="11" width="6" height="6" rx="1.5" transform="rotate(-18 47 14)" />
          </g>
          {/* Filled Person Covering Head */}
          <g className="picto-crouch-pulse">
            <circle cx="32" cy="34" r="5.5" fill="#FF3B30" />
            <path
              d="M22 43 C21 32 25.5 27.5 32 27.5 C38.5 27.5 43 32 42 43"
              fill="none"
              stroke="#FF3B30"
              strokeWidth="4.4"
              strokeLinecap="round"
            />
            <rect x="23" y="41" width="18" height="12" rx="6" fill="#FF3B30" />
          </g>
        </svg>
      );

    case 'hold':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="18" fill="#FF3B30" fillOpacity="0.13" />
          <g className="picto-table-shake">
            <rect x="10" y="17" width="44" height="5.5" rx="2.75" fill="#1D1D1F" className="dark:fill-white/90" />
            <rect x="13.5" y="22" width="4.5" height="31" rx="2" fill="#1D1D1F" className="dark:fill-white/90" />
            <rect x="46" y="22" width="4.5" height="31" rx="2" fill="#1D1D1F" className="dark:fill-white/90" />
            <circle cx="31.5" cy="34" r="4.8" fill="#FF3B30" />
            <path d="M27.5 38.5 L17.5 34.5" stroke="#FF3B30" strokeWidth="4.2" strokeLinecap="round" />
            <path d="M25 46 C26 40 34 39 39.5 43.5 L41.5 52 H24.5 Z" fill="#FF3B30" />
          </g>
        </svg>
      );

    case 'stay-away':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="18" fill="#FF9500" fillOpacity="0.14" />
          {/* Sleek High-Rise Building / Window Swaying */}
          <g className="picto-table-shake">
            <rect x="12" y="13" width="16" height="38" rx="4" fill="#FF9500" fillOpacity="0.24" stroke="#FF9500" strokeWidth="2.4" />
            <rect x="16" y="19" width="3.5" height="4.5" rx="1" fill="#FF9500" />
            <rect x="21" y="19" width="3.5" height="4.5" rx="1" fill="#FF9500" />
            <rect x="16" y="27" width="3.5" height="4.5" rx="1" fill="#FF9500" />
            <rect x="21" y="27" width="3.5" height="4.5" rx="1" fill="#FF9500" />
            <rect x="16" y="35" width="3.5" height="4.5" rx="1" fill="#FF9500" />
            <rect x="21" y="35" width="3.5" height="4.5" rx="1" fill="#FF9500" />
          </g>
          {/* Filled Human Stepping Back Calmly */}
          <g className="picto-step-away" fill="#D97706">
            <circle cx="44" cy="19" r="4.8" />
            <rect x="39.5" y="25.5" width="9" height="14.5" rx="4.5" />
            <path d="M41.5 39 L38 51 M46.5 39 L50 51" stroke="#D97706" strokeWidth="3.8" strokeLinecap="round" />
          </g>
          <path d="M31 32 H36 M33.5 29.5 L36.5 32 L33.5 34.5" fill="none" stroke="#FF9500" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'no-elevator':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="18" fill="#FF9500" fillOpacity="0.14" />
          {/* Clean Stairs */}
          <path d="M34 49 H41 V42 H48 V35 H54" fill="none" stroke="#248A3D" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          {/* Walking Person on Stairs */}
          <g className="picto-step-away">
            <circle cx="42" cy="19.5" r="4" fill="#248A3D" />
            <rect x="38.5" y="25" width="7" height="10" rx="3.5" fill="#248A3D" />
            <path d="M40 34 L37 41 M44 34 L46.5 39" stroke="#248A3D" strokeWidth="3" strokeLinecap="round" />
          </g>
          {/* Crossed-out Elevator */}
          <rect x="10" y="19" width="18" height="25" rx="4.5" fill="#FF3B30" fillOpacity="0.12" stroke="#FF3B30" strokeWidth="2.2" />
          <circle cx="19" cy="27.5" r="2.6" fill="#FF3B30" />
          <path d="M14.5 37.5 C14.5 33 23.5 33 23.5 37.5 Z" fill="#FF3B30" />
          <line x1="9" y1="45" x2="29" y2="18" stroke="#FF3B30" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );

    case 'monitor':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="18" fill="#007AFF" fillOpacity="0.14" />
          {/* Clean Smartphone / Alert Broadcast Card */}
          <rect x="19" y="12" width="26" height="40" rx="6" fill="#007AFF" fillOpacity="0.18" stroke="#007AFF" strokeWidth="2.5" />
          <rect x="28" y="16" width="8" height="2" rx="1" fill="#007AFF" />
          {/* Live Seismic Pulse on Phone */}
          <path
            d="M23 33 H27 L29.5 26 L33 38 L35.5 30 L37.5 33 H41"
            fill="none"
            stroke="#007AFF"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="picto-crouch-pulse"
          />
          {/* Broadcast Signal Waves */}
          <circle cx="46" cy="18" r="5.5" fill="#34C759" className="picto-calm-breathe" />
          <path d="M43.8 18 L45.3 19.6 L48.5 16.4" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'calm':
    default:
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="18" fill="#34C759" fillOpacity="0.14" />
          {/* Bold Filled Calm Human Silhouette */}
          <g className="picto-calm-breathe" fill="#248A3D">
            <circle cx="27" cy="18.5" r="5.2" />
            <rect x="21.5" y="25.5" width="11" height="15.5" rx="5.5" />
            <path d="M24 40 L21.5 52 M30 40 L32.5 52" stroke="#248A3D" strokeWidth="4" strokeLinecap="round" />
          </g>
          {/* Floating Apple-Green Verified Shield */}
          <circle cx="45.5" cy="24" r="9.5" fill="#34C759" className="picto-crouch-pulse" />
          <path
            d="M41.5 24 L44.3 27 L50 21"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
