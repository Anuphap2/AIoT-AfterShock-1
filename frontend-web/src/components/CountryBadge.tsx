import { Globe } from 'lucide-react';
import { detectCountry, type CountryCode } from '../lib/country';

export function FlagIcon({ code, size = 20 }: { code: CountryCode; size?: number }) {
  const h = Math.round(size * 0.72);
  const common = {
    width: size,
    height: h,
    viewBox: '0 0 28 20',
    className: 'rounded-[3px] border border-black/10 shrink-0 inline-block align-middle',
    'aria-hidden': true as const,
  };

  switch (code) {
    case 'TH':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#A51931" />
          <rect y="3.33" width="28" height="13.34" fill="#F4F5F8" />
          <rect y="6.66" width="28" height="6.68" fill="#2D2A4A" />
        </svg>
      );
    case 'ID':
      return (
        <svg {...common}>
          <rect width="28" height="10" fill="#CE1126" />
          <rect y="10" width="28" height="10" fill="#FFFFFF" />
        </svg>
      );
    case 'PH':
      return (
        <svg {...common}>
          <rect width="28" height="10" fill="#0038A8" />
          <rect y="10" width="28" height="10" fill="#CE1126" />
          <polygon points="0,0 12,10 0,20" fill="#FFFFFF" />
          <circle cx="4.2" cy="10" r="2.2" fill="#FCD116" />
        </svg>
      );
    case 'MM':
      return (
        <svg {...common}>
          <rect width="28" height="6.67" fill="#FECB00" />
          <rect y="6.67" width="28" height="6.66" fill="#34B233" />
          <rect y="13.33" width="28" height="6.67" fill="#EA2839" />
          <polygon points="14,5 15.5,9.5 20.2,9.5 16.4,12.2 17.8,16.5 14,13.8 10.2,16.5 11.6,12.2 7.8,9.5 12.5,9.5" fill="#FFFFFF" />
        </svg>
      );
    case 'VN':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#DA251D" />
          <polygon points="14,4.2 15.4,8.6 20,8.6 16.3,11.3 17.7,15.8 14,13.1 10.3,15.8 11.7,11.3 8,8.6 12.6,8.6" fill="#FFFF00" />
        </svg>
      );
    case 'LA':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#CE1126" />
          <rect y="5" width="28" height="10" fill="#002868" />
          <circle cx="14" cy="10" r="3.6" fill="#FFFFFF" />
        </svg>
      );
    case 'KH':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#032EA1" />
          <rect y="5" width="28" height="10" fill="#E00025" />
          <rect x="9" y="9" width="10" height="4" fill="#FFFFFF" />
          <rect x="12.5" y="7" width="3" height="6" fill="#FFFFFF" />
        </svg>
      );
    case 'MY':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#FFFFFF" />
          <rect y="0" width="28" height="2.8" fill="#CC0001" />
          <rect y="5.6" width="28" height="2.8" fill="#CC0001" />
          <rect y="11.2" width="28" height="2.8" fill="#CC0001" />
          <rect y="16.8" width="28" height="3.2" fill="#CC0001" />
          <rect width="14" height="11.2" fill="#010066" />
          <circle cx="6.2" cy="5.6" r="2.7" fill="#FFCC00" />
        </svg>
      );
    case 'SG':
      return (
        <svg {...common}>
          <rect width="28" height="10" fill="#ED2939" />
          <rect y="10" width="28" height="10" fill="#FFFFFF" />
          <circle cx="6" cy="5" r="2.8" fill="#FFFFFF" />
          <circle cx="7" cy="5" r="2.4" fill="#ED2939" />
        </svg>
      );
    case 'JP':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#FFFFFF" />
          <circle cx="14" cy="10" r="5" fill="#BC002D" />
        </svg>
      );
    case 'TW':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#FE0000" />
          <rect width="14" height="10" fill="#000095" />
          <circle cx="7" cy="5" r="2.5" fill="#FFFFFF" />
        </svg>
      );
    case 'IN':
      return (
        <svg {...common}>
          <rect width="28" height="6.67" fill="#FF9933" />
          <rect y="6.67" width="28" height="6.66" fill="#FFFFFF" />
          <rect y="13.33" width="28" height="6.67" fill="#138808" />
          <circle cx="14" cy="10" r="2" fill="none" stroke="#000080" strokeWidth="1.2" />
        </svg>
      );
    case 'CN':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#DE2910" />
          <circle cx="6.5" cy="6.2" r="2.4" fill="#FFDE00" />
        </svg>
      );
    case 'TL':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#DC241F" />
          <polygon points="0,0 13,10 0,20" fill="#FFC726" />
          <polygon points="0,0 8.5,10 0,20" fill="#000000" />
          <circle cx="3.2" cy="10" r="1.4" fill="#FFFFFF" />
        </svg>
      );
    case 'PG':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#000000" />
          <polygon points="0,0 28,0 28,20" fill="#CE1126" />
          <circle cx="19" cy="6.5" r="2.5" fill="#FCD116" />
        </svg>
      );
    case 'BD':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#006A4E" />
          <circle cx="12.5" cy="10" r="4.8" fill="#F42A41" />
        </svg>
      );
    case 'NP':
      return (
        <svg {...common}>
          <rect width="28" height="20" fill="#F8F5EF" />
          <polygon points="6,2 20,9 12,9 22,18 6,18" fill="#DC143C" stroke="#003893" strokeWidth="1.5" />
        </svg>
      );
    default:
      return (
        <span
          className="inline-flex items-center justify-center rounded-[3px] bg-base-200 border border-base-300 text-secondary-ink shrink-0"
          style={{ width: size, height: h }}
          aria-hidden="true"
        >
          <Globe className="w-3 h-3" />
        </span>
      );
  }
}

export function CountryBadge({
  place,
  lat,
  lon,
  size = 18,
  showCode = false,
  className = '',
}: {
  place: string;
  lat?: number;
  lon?: number;
  size?: number;
  showCode?: boolean;
  className?: string;
}) {
  const info = detectCountry(place, lat, lon);
  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 ${className}`}>
      <FlagIcon code={info.code} size={size} />
      <span className="truncate">{info.nameTh}</span>
      {showCode && info.code !== 'XX' && (
        <span className="text-[10px] font-data text-secondary-ink uppercase">({info.code})</span>
      )}
    </span>
  );
}
