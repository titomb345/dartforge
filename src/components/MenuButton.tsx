import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { CONFIRM_GUARD_MS } from './ConfirmDeleteButton';
import { PopoverMenu } from './PopoverMenu';

/** A small icon in a panel's own toolbar */
export const panelIconClass =
  'shrink-0 flex items-center justify-center w-[20px] h-[22px] rounded text-text-dim hover:text-text-primary cursor-pointer transition-colors';
export const menuClass =
  'min-w-[170px] max-w-[240px] max-h-[320px] overflow-auto bg-bg-primary border border-border rounded shadow-lg py-1 text-[11px]';
export const menuItemClass =
  'flex items-center gap-1.5 w-full px-2 py-1 text-left text-text-label hover:bg-bg-secondary/60 hover:text-text-primary cursor-pointer transition-colors';
export const menuLineClass = 'h-px bg-border-dim mx-1.5 my-1';

/** A small button that opens a menu under itself */
export function MenuButton({
  icon,
  title,
  className,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  className?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  return (
    <>
      <button
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt({ x: box.left, y: box.bottom });
        }}
        className={panelIconClass}
        title={title}
      >
        {icon}
      </button>
      {at && (
        <PopoverMenu x={at.x} y={at.y} onClose={close} className={cn(menuClass, className)}>
          {children(close)}
        </PopoverMenu>
      )}
    </>
  );
}

/** Deletes on the second click, like ConfirmDeleteButton */
export function MenuDeleteItem({
  label,
  again = 'Click again to delete',
  plain = false,
  onDelete,
}: {
  label: string;
  /** What it says after the first click */
  again?: string;
  /** Looks like any other item until the first click */
  plain?: boolean;
  onDelete: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const askedAt = useRef(0);
  const ref = useRef<HTMLButtonElement>(null);
  // A click anywhere else calls it off
  useEffect(() => {
    if (!asking) return;
    const off = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAsking(false);
    };
    document.addEventListener('mousedown', off, true);
    return () => document.removeEventListener('mousedown', off, true);
  }, [asking]);
  return (
    <button
      ref={ref}
      onClick={() => {
        if (!asking) {
          askedAt.current = Date.now();
          setAsking(true);
        } else if (Date.now() - askedAt.current >= CONFIRM_GUARD_MS) onDelete();
      }}
      className={cn(
        'block w-full px-2 py-1 text-left truncate cursor-pointer transition-colors',
        plain && !asking
          ? 'text-text-label hover:bg-bg-secondary/60 hover:text-text-primary'
          : 'text-red hover:bg-red/10',
        asking && 'bg-red/10 font-semibold'
      )}
    >
      {asking ? again : label}
    </button>
  );
}
