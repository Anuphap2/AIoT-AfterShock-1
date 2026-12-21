export type SafetyPose = 'drop' | 'cover' | 'hold' | 'stay-away' | 'no-elevator' | 'calm';

interface SafetyPictogramProps {
  pose: SafetyPose;
  className?: string;
}

/**
 * Universal Signage / ISO-style Flat Human Pictogram with purposeful CSS animation
 * so users understand the required earthquake safety action in a split second.
 */
export function SafetyPictogram({ pose, className = 'w-14 h-14' }: SafetyPictogramProps) {
  switch (pose) {
    case 'drop':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#FF3B30" fillOpacity="0.14" />
          {/* Sturdy Table */}
          <g className="picto-table-shake">
            <rect x="10" y="22" width="44" height="5" rx="2" fill="#1C1C1E" className="dark:fill-white/90" />
            <rect x="13" y="27" width="4" height="26" rx="1.5" fill="#1C1C1E" className="dark:fill-white/90" />
            <rect x="47" y="27" width="4" height="26" rx="1.5" fill="#1C1C1E" className="dark:fill-white/90" />
          </g>
          {/* Human Dropping Under Table */}
          <g className="picto-drop-body" fill="#FF3B30">
            <circle cx="34" cy="34" r="4.5" />
            <path d="M22 45 C22 39 29 38 35 40 L41 44 C43 45.5 42 49 39 49 L25 49 C22.5 49 22 47 22 45 Z" />
            {/* Arm shielding head */}
            <path d="M35 39 L40 33" stroke="#FF3B30" strokeWidth="3.2" strokeLinecap="round" />
            {/* Knees on ground */}
            <rect x="21" y="48" width="16" height="4.5" rx="2.2" />
          </g>
          {/* Downward motion arrow */}
          <path
            d="M32 10 V17 M28.5 14 L32 17.5 L35.5 14"
            fill="none"
            stroke="#FF3B30"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="picto-arrow-down"
          />
        </svg>
      );

    case 'cover':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#FF3B30" fillOpacity="0.14" />
          {/* Falling debris triangles */}
          <g className="picto-debris" fill="#FF9500">
            <polygon points="16,12 20,19 12,19" />
            <polygon points="48,11 53,18 44,18" />
          </g>
          {/* Protective arc above head */}
          <path
            d="M19 29 C23 21 41 21 45 29"
            fill="none"
            stroke="#FF3B30"
            strokeWidth="2.5"
            strokeDasharray="4 3"
            strokeLinecap="round"
          />
          {/* Crouched Human Covering Head & Neck */}
          <g className="picto-crouch-pulse" fill="#FF3B30">
            <circle cx="32" cy="34" r="5" />
            {/* Both arms raised over head */}
            <path
              d="M23 41 C22 33 26 28 32 28 C38 28 42 33 41 41"
              fill="none"
              stroke="#FF3B30"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <rect x="24" y="40" width="16" height="12" rx="6" />
          </g>
        </svg>
      );

    case 'hold':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#FF3B30" fillOpacity="0.14" />
          {/* Shaking Table + Person Holding Leg */}
          <g className="picto-table-shake">
            <rect x="10" y="18" width="44" height="5" rx="2" fill="#1C1C1E" className="dark:fill-white/90" />
            <rect x="13" y="23" width="4.5" height="30" rx="1.5" fill="#1C1C1E" className="dark:fill-white/90" />
            <rect x="46.5" y="23" width="4.5" height="30" rx="1.5" fill="#1C1C1E" className="dark:fill-white/90" />
            {/* Human gripping leg */}
            <circle cx="31" cy="34" r="4.5" fill="#FF3B30" />
            <path
              d="M27 38 L17 34"
              stroke="#FF3B30"
              strokeWidth="3.8"
              strokeLinecap="round"
            />
            <path
              d="M25 46 C26 40 34 39 39 43 L41 51 H25 Z"
              fill="#FF3B30"
            />
          </g>
          {/* Side shake motion lines */}
          <path d="M5 24 L8 27 L5 30" fill="none" stroke="#FF3B30" strokeWidth="2" strokeLinecap="round" />
          <path d="M59 24 L56 27 L59 30" fill="none" stroke="#FF3B30" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'stay-away':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#FF9500" fillOpacity="0.15" />
          {/* Vibrating Tall Shelf / Window on Left */}
          <g className="picto-table-shake">
            <rect x="11" y="14" width="14" height="38" rx="2.5" fill="none" stroke="#FF9500" strokeWidth="2.4" />
            <line x1="11" y1="26" x2="25" y2="26" stroke="#FF9500" strokeWidth="2" />
            <line x1="11" y1="38" x2="25" y2="38" stroke="#FF9500" strokeWidth="2" />
          </g>
          {/* Human Stepping Away to Safety */}
          <g className="picto-step-away" fill="#D97706">
            <circle cx="43" cy="20" r="4.5" />
            <path d="M43 26 V39 M43 29 L36 35 M43 29 L50 34 M43 39 L37 51 M43 39 L49 51" stroke="#D97706" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </g>
          {/* Arrow pointing away */}
          <path d="M29 32 H35 M32.5 29 L35.5 32 L32.5 35" fill="none" stroke="#FF9500" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'no-elevator':
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#FF9500" fillOpacity="0.15" />
          {/* Stairs on Right (Use Stairs) */}
          <path
            d="M36 48 H42 V41 H48 V34 H54"
            fill="none"
            stroke="#34C759"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Walking Person Heading to Stairs */}
          <g className="picto-step-away">
            <circle cx="42" cy="20" r="3.8" fill="#248A3D" />
            <path d="M42 25 V34 M42 27 L37 31 M42 27 L47 30 M42 34 L38 41 M42 34 L46 39" stroke="#248A3D" strokeWidth="3" strokeLinecap="round" fill="none" />
          </g>
          {/* Crossed-out Elevator Box on Left */}
          <rect x="11" y="20" width="18" height="24" rx="3" fill="none" stroke="#FF3B30" strokeWidth="2.2" />
          <circle cx="20" cy="28" r="2.5" fill="#FF3B30" />
          <path d="M16 38 C16 34 24 34 24 38" fill="#FF3B30" />
          <line x1="10" y1="45" x2="30" y2="19" stroke="#FF3B30" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );

    case 'calm':
    default:
      return (
        <svg viewBox="0 0 64 64" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#34C759" fillOpacity="0.15" />
          {/* Standing Calm Human Checking Info */}
          <g className="picto-calm-breathe">
            <circle cx="28" cy="18" r="5" fill="#248A3D" />
            <path
              d="M28 25 V40 M28 28 L20 35 M28 28 L37 33 M28 40 L22 53 M28 40 L34 53"
              stroke="#248A3D"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </g>
          {/* Pulsing Green Safe Check Badge */}
          <circle cx="46" cy="24" r="9" fill="#34C759" className="picto-crouch-pulse" />
          <path
            d="M42 24 L45 27 L50.5 21"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
