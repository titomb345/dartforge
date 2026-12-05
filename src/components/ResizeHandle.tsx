import { cn } from '../lib/cn';

interface ResizeHandleProps {
  side: 'left' | 'right';
  onMouseDown: (e: React.MouseEvent) => void;
  isDragging: boolean;
  /** Panel is at its viewport-constrained maximum width */
  constrained?: boolean;
  /** Collapse the panel on this side to icon strip */
  onCollapse?: () => void;
  /** 'x' (default): a dock beside the game screen. 'y': a dock above ('left')
   *  or below ('right') it. */
  axis?: 'x' | 'y';
}

export function ResizeHandle({
  side,
  onMouseDown,
  isDragging,
  constrained,
  onCollapse,
  axis = 'x',
}: ResizeHandleProps) {
  const stacked = axis === 'y';
  return (
    <div
      onMouseDown={onMouseDown}
      className={cn(
        'group relative flex-shrink-0 transition-colors duration-150 rounded-full self-stretch',
        stacked ? 'h-1 cursor-row-resize' : 'w-1 cursor-col-resize',
        isDragging
          ? 'bg-cyan/40'
          : constrained
            ? 'bg-amber/30 hover:bg-amber/50'
            : 'bg-transparent hover:bg-border'
      )}
      title={constrained ? 'Panel width limited by window size' : undefined}
      style={
        stacked
          ? { marginTop: side === 'left' ? -2 : 0, marginBottom: side === 'right' ? -2 : 0 }
          : { marginLeft: side === 'left' ? -2 : 0, marginRight: side === 'right' ? -2 : 0 }
      }
    >
      {onCollapse && (
        <button
          onMouseDown={(e) => {
            e.stopPropagation();
            onCollapse();
          }}
          className={cn(
            'absolute z-10 flex items-center justify-center',
            stacked
              ? cn(
                  'left-1/2 -translate-x-1/2 w-8 h-4',
                  side === 'left' ? '-bottom-1.5' : '-top-1.5'
                )
              : cn(
                  'top-1/2 -translate-y-1/2 w-4 h-8',
                  side === 'left' ? '-right-1.5' : '-left-1.5'
                ),
            'rounded bg-bg-primary border border-border-subtle shadow-md',
            'opacity-0 group-hover:opacity-100 transition-opacity duration-150',
            'cursor-pointer hover:bg-bg-secondary'
          )}
          title="Collapse to icons"
        >
          {/* Points toward the dock's edge; turned a quarter for a dock above or below */}
          <svg
            width="8"
            height="12"
            viewBox="0 0 8 12"
            fill="none"
            className={cn('text-text-secondary', stacked && 'rotate-90')}
          >
            <path
              d={side === 'left' ? 'M6 1L1 6L6 11' : 'M2 1L7 6L2 11'}
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
    </div>
  );
}
