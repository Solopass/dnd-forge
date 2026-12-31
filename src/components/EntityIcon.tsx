import { defaultIconForCategory, isBuiltinIconKey, type BuiltinIconKey } from '../engine/icon-catalog';

interface EntityIconProps {
  /** A built-in icon key or a fallback category string. */
  icon?: string;
  category?: string;
  size?: number;
  label?: string;
  className?: string;
}

function IconPaths({ k }: { k: BuiltinIconKey }) {
  switch (k) {
    case 'sword':
      return <><path d="M14.5 17.5 3 6V3h3l11.5 11.5" /><path d="M13 19l6-6" /><path d="M16 16l4 4" /><path d="M19 21l2-2" /></>;
    case 'axe':
      return <><path d="M14 12l-8.5 8.5a2 2 0 1 1-3-3L11 9" /><path d="M15 13 9 7l4-4 6 6a6 6 0 0 1-4 4z" /></>;
    case 'bow':
      return <><path d="M19 5c-4 1-13 5-14 14" /><path d="M5 19 19 5" /><path d="M15 5h4v4" /><path d="M9 19H5v-4" /></>;
    case 'dagger':
      return <><path d="M19 5l-9 9" /><path d="M19 5l-4 1-5 5 3 3 5-5 1-4z" /><path d="M8 12l4 4" /><path d="M6 18l-2 2" /></>;
    case 'hammer':
      return <><path d="M15 12l-8.5 8.5a2 2 0 0 1-3-3L12 9" /><path d="M17.6 15 22 10.6 13.4 2 9 6.4z" /></>;
    case 'staff':
      return <><path d="M5 19L19 5" /><circle cx="19" cy="5" r="2.2" /></>;
    case 'wand':
      return <><path d="M4 20L15 9" /><path d="M15 4v2" /><path d="M19 8h-2" /><path d="M18.5 4.5l-1.5 1.5" /><path d="M19 12l-1-1" /></>;
    case 'shield':
      return <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />;
    case 'armor':
      return <path d="M6 4l3 2h6l3-2 3 4-3 2v10H6V10L3 8l3-4z" />;
    case 'ring':
      return <><circle cx="12" cy="14" r="6" /><path d="M10 8l2-4 2 4" /></>;
    case 'potion':
      return <><path d="M10 2h4" /><path d="M10 2v5l-5 9a4 4 0 0 0 3.5 6h7a4 4 0 0 0 3.5-6l-5-9V2" /><path d="M7.5 15h9" /></>;
    case 'bag':
      return <><path d="M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V10z" /><path d="M9 6V4a3 3 0 0 1 6 0v2" /><path d="M8 14h8" /></>;
    case 'coin':
      return <><circle cx="12" cy="12" r="8" /><path d="M12 8v8" /><path d="M9.5 10.5c0-1 1-1.5 2.5-1.5s2.5.5 2.5 1.5-1 1.5-2.5 1.5-2.5.5-2.5 1.5 1 1.5 2.5 1.5 2.5-.5 2.5-1.5" /></>;
    case 'tool':
      return <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.8 3.8z" />;
    case 'instrument':
      return <><circle cx="8" cy="17" r="3" /><path d="M11 17V5l8-2v4l-8 2" /></>;
    case 'sparkles':
      return <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z" />;
    case 'flame':
      return <path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-4 2.5-5.5C9.5 9.5 11 10 11 10c0-3 1-5 1-8z" />;
    case 'bolt':
      return <polygon points="13 2 4 14 11 14 10 22 20 10 13 10 13 2" />;
    case 'snowflake':
      return <><line x1="12" y1="2" x2="12" y2="22" /><line x1="2" y1="12" x2="22" y2="12" /><line x1="4.9" y1="4.9" x2="19.1" y2="19.1" /><line x1="19.1" y1="4.9" x2="4.9" y2="19.1" /></>;
    case 'skull':
      return <><path d="M12 3a8 8 0 0 0-8 8c0 2.8 1.5 5.2 3.8 6.5V20h8.4v-2.5A7.9 7.9 0 0 0 20 11a8 8 0 0 0-8-8z" /><circle cx="9.2" cy="11.5" r="1.2" /><circle cx="14.8" cy="11.5" r="1.2" /><path d="M10.5 17v3M13.5 17v3" /></>;
    case 'droplet':
      return <path d="M12 2.7l5.7 5.7a8 8 0 1 1-11.4 0z" />;
    case 'leaf':
      return <><path d="M19 5c-9 0-14 5-14 14 9 0 14-5 14-14z" /><path d="M5 19l9-9" /></>;
    case 'sun':
      return <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>;
    case 'moon':
      return <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" />;
    case 'eye':
      return <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>;
    case 'heart':
      return <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z" />;
    case 'book':
      return <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></>;
    case 'scroll':
      return <><path d="M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4" /><path d="M19 17V5a2 2 0 0 0-2-2H4" /></>;
    case 'star':
      return <polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2" />;
    case 'crown':
      return <path d="M3 18l2-11 4.5 5L12 5l2.5 7L19 7l2 11H3z" />;
    case 'compass':
      return <><circle cx="12" cy="12" r="9" /><polygon points="16 8 14 14 8 16 10 10 16 8" /></>;
    case 'flag':
      return <><path d="M4 22V4" /><path d="M4 4h13l-2 5 2 5H4" /></>;
    case 'user':
      return <><circle cx="12" cy="8" r="4" /><path d="M5 20a7 7 0 0 1 14 0" /></>;
    case 'users':
      return <><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><circle cx="17" cy="9" r="2.5" /><path d="M16 15a5 5 0 0 1 5 5" /></>;
    case 'feather':
      return <><path d="M20.2 12.2a6 6 0 0 0-8.5-8.5L5 10.5V19h8.5z" /><path d="M16 8L2 22" /></>;
    case 'dragon':
      return <><path d="M4 17c1-5 4-9 9-10l2-4 3 3-2 4c3 1 4 4 4 7" /><path d="M4 17h16" /><circle cx="13.5" cy="9.5" r="1" /></>;
    case 'beast':
      return <><circle cx="7" cy="9" r="1.5" /><circle cx="11" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" /><circle cx="18" cy="10" r="1.5" /><path d="M12 12c-3 0-5 2.5-5 5a3 3 0 0 0 5 2 3 3 0 0 0 5-2c0-2.5-2-5-5-5z" /></>;
    case 'ghost':
      return <><path d="M6 20V11a6 6 0 0 1 12 0v9l-3-2-3 2-3-2-3 2z" /><circle cx="10" cy="11" r="1" /><circle cx="14" cy="11" r="1" /></>;
    case 'gem':
      return <><polygon points="6 3 18 3 22 9 12 21 2 9 6 3" /><path d="M2 9h20" /></>;
    case 'dice':
      return <><polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" /><polyline points="3 7 12 12 21 7" /><line x1="12" y1="22" x2="12" y2="12" /></>;
    case 'cards':
      return <><rect x="5" y="4" width="11" height="16" rx="2" /><path d="M19 8v10a2 2 0 0 1-2 2H9" /></>;
    case 'table':
      return <><rect x="3" y="4" width="18" height="16" rx="2" /><line x1="3" y1="10" x2="21" y2="10" /><line x1="9" y1="10" x2="9" y2="20" /></>;
    case 'map':
      return <><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" /><line x1="8" y1="2" x2="8" y2="18" /><line x1="16" y1="6" x2="16" y2="22" /></>;
    case 'key':
      return <><circle cx="7.5" cy="15.5" r="4.5" /><path d="M11 12l9-9" /><path d="M17 6l3 3" /><path d="M15 8l2 2" /></>;
    case 'trap':
      return <><path d="M12 3l9 16H3L12 3z" /><line x1="12" y1="10" x2="12" y2="14" /><circle cx="12" cy="17" r="0.8" /></>;
  }
}

/** Compact `currentColor` SVG icon for any built-in icon key or category default. */
export function EntityIcon({ icon, category, size = 14, label, className }: EntityIconProps) {
  const key: BuiltinIconKey = icon && isBuiltinIconKey(icon) ? icon : defaultIconForCategory(category);
  const aria = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `entity-icon ${className}` : 'entity-icon'}
      data-icon={key}
      focusable="false"
      {...aria}
    >
      <IconPaths k={key} />
    </svg>
  );
}
