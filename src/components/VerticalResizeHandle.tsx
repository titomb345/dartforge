import { cn } from '../lib/cn';

interface VerticalResizeHandleProps {
  index: number;
  onMouseDown: (index: number, e: React.MouseEvent) => void;
  isDragging: boolean;
  /** 'y' (default): between stacked panels. 'x': between side-by-side ones. */
  axis?: 'x' | 'y';
}

export function VerticalResizeHandle({
  index,
  onMouseDown,
  isDragging,
  axis = 'y',
}: VerticalResizeHandleProps) {
  return (
    <div
      onMouseDown={(e) => onMouseDown(index, e)}
      className={cn(
        'flex-shrink-0 transition-colors duration-150 rounded-full',
        axis === 'x' ? 'w-1 self-stretch cursor-col-resize' : 'h-1 cursor-row-resize',
        isDragging ? 'bg-cyan/40' : 'bg-transparent hover:bg-border'
      )}
    />
  );
}
