import type { ReactNode, MouseEvent } from 'react';
import { cn } from '../lib/cn';

/**
 * running   = something you started (autocast, babel, a movement mode):
 *             a chip with a glowing dot in its color.
 * scheduled = a refresher or timer ticking on a clock (who refresh, anti-idle,
 *             custom timers): plain text, its × shown under the mouse.
 */
export type StatusBadgeKind = 'running' | 'scheduled';

interface StatusBadgeProps {
  color: string;
  title: string;
  kind?: StatusBadgeKind;
  /** Click on the chip body, for things like cycling a mode. Never used to stop. */
  onClick?: () => void;
  /**
   * Shows the × on the chip. Clicking it is the one way to stop anything from
   * a chip, so every chip that can be stopped looks and works the same.
   */
  onStop?: () => void;
  stopTitle?: string;
  children: ReactNode;
  /** Pulse the dot (running chips only). */
  animate?: boolean;
}

export function StatusBadge({
  color,
  title,
  kind = 'running',
  onClick,
  onStop,
  stopTitle,
  children,
  animate = false,
}: StatusBadgeProps) {
  const running = kind === 'running';
  const handleClick = onClick
    ? (e: MouseEvent) => {
        e.stopPropagation();
        onClick();
      }
    : undefined;

  return (
    <span
      title={title}
      onClick={handleClick}
      className={cn(
        'group relative flex items-center gap-1.5 h-[22px] pl-2 rounded-[5px] text-[11px] font-mono',
        'shrink-0 select-none whitespace-nowrap',
        onStop && running ? 'pr-1' : 'pr-2',
        onClick && 'cursor-pointer',
        running ? 'bg-white/5 text-text-primary' : 'text-text-muted hover:bg-white/5'
      )}
      style={{ '--chip-color': color } as React.CSSProperties}
    >
      {running && (
        <span className={cn('chip-dot', animate && 'animate-pulse-slow')} aria-hidden="true" />
      )}
      {children}
      {onStop && (
        <button
          type="button"
          title={stopTitle ?? 'Stop'}
          aria-label={stopTitle ?? 'Stop'}
          onClick={(e) => {
            e.stopPropagation();
            onStop();
          }}
          className={cn(
            'chip-stop',
            // Over the time, so timers stand close together
            !running &&
              'absolute right-[3px] !bg-bg-tertiary opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          )}
        >
          ×
        </button>
      )}
    </span>
  );
}
