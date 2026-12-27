import { useState } from 'react';
import { cn } from '../lib/cn';

interface StatusReadoutProps {
  icon: React.ReactNode;
  label: string;
  color: string;
  tooltip: string;
  compact?: boolean;
  /** When true, hover always expands even if user-compacted (overflow mode) */
  autoCompact?: boolean;
  /** Its lines are hidden from the game screen (its icon is an outline then) */
  filtered?: boolean;
  danger?: boolean;
  /** Optional custom label rendering (e.g., rainbow text) — overrides plain label */
  labelNode?: React.ReactNode;
  onClick?: () => void;
  /** Right-click */
  onContextMenu?: () => void;
}

export function StatusReadout({
  icon,
  label,
  color,
  tooltip,
  compact,
  autoCompact,
  filtered,
  danger,
  labelNode,
  onClick,
  onContextMenu,
}: StatusReadoutProps) {
  const [hovered, setHovered] = useState(false);
  const showExpanded = !compact || (hovered && !!autoCompact);

  return (
    <button
      // (The mouse leaves the focus on the command line: no ring around it)
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu?.();
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      title={tooltip}
      aria-pressed={filtered === undefined ? undefined : filtered}
      className={cn(
        'status-readout relative flex items-center h-5 rounded-[5px] select-none font-mono',
        showExpanded ? 'px-[7px]' : 'px-[5px]',
        onClick || onContextMenu ? 'cursor-pointer' : 'cursor-default',
        danger && 'status-readout-danger'
      )}
      style={{ color } as React.CSSProperties}
    >
      <span className="flex items-center">{icon}</span>

      <span
        className="text-[11px] leading-[16px] overflow-hidden whitespace-nowrap transition-all duration-200"
        style={{
          maxWidth: showExpanded ? 240 : 0,
          opacity: showExpanded ? 1 : 0,
          marginLeft: showExpanded ? 6 : 0,
        }}
      >
        {labelNode ?? label}
      </span>
    </button>
  );
}
