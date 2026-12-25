import { type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { ChevronDownIcon } from './icons';

interface IconButtonProps {
  icon: ReactNode;
  /** The tooltip */
  title: string;
  /** Beside the icon; the bar hides it when it is too narrow for all of them */
  label: string;
  /** Its panel is open, or its menu, or a panel out of its menu */
  toggled?: boolean;
  /** Its panel is pinned: a click points it out. Left out: it can't be */
  pinned?: boolean;
  /** Opens a menu */
  menu?: boolean;
  /** That menu is open */
  expanded?: boolean;
  accent?: string;
  /** What the guide's "Show me" can point at here, separated by spaces */
  helpId?: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

/** A button of the bar at the top of the window. Gray until it is open, so the
 *  one thing in color is the one that is on */
export function IconButton({
  icon,
  title,
  label,
  toggled = false,
  pinned,
  menu = false,
  expanded,
  accent = '#8be9fd',
  helpId,
  onClick,
}: IconButtonProps) {
  return (
    <button
      onClick={onClick}
      data-pinned={pinned || undefined}
      title={pinned ? `${title}: pinned. Click to find it` : title}
      aria-label={label}
      aria-pressed={menu ? undefined : toggled}
      aria-haspopup={menu ? 'menu' : undefined}
      aria-expanded={menu ? !!expanded : undefined}
      data-help-id={helpId}
      className={cn(
        'flex items-center gap-1.5 h-6 px-2 rounded-[6px] text-[12px] whitespace-nowrap select-none',
        'transition-colors duration-150 motion-reduce:transition-none',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-text-dim',
        toggled
          ? 'bg-text-primary/10 text-text-heading cursor-pointer'
          : 'text-text-label cursor-pointer hover:bg-text-primary/5 hover:text-text-heading'
      )}
    >
      <span
        className="flex shrink-0 items-center justify-center w-[14px]"
        style={toggled && !pinned ? { color: accent } : undefined}
      >
        {icon}
      </span>
      <span className={menu ? 'toolbar-menu-label' : 'toolbar-label'}>{label}</span>
      {/* (Its place is kept, so unpinning one moves none of the others) */}
      {pinned !== undefined && (
        <span className={cn('shrink-0 w-1 h-1 rounded-full bg-text-dim', !pinned && 'invisible')} />
      )}
      {menu && <ChevronDownIcon size={9} />}
    </button>
  );
}
