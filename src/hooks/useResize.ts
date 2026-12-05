import { useCallback, useEffect, useRef, useState } from 'react';

interface UseResizeOptions {
  side: 'left' | 'right';
  /** 'x' drags a dock beside the game screen wider; 'y' drags a dock above
   *  ('left') or below ('right') it taller */
  axis?: 'x' | 'y';
  initialSize: number;
  min?: number;
  max?: number;
  onSizeChange: (size: number) => void;
}

export function useResize({
  side,
  axis = 'x',
  initialSize,
  min = 300,
  max = 600,
  onSizeChange,
}: UseResizeOptions) {
  const [isDragging, setIsDragging] = useState(false);
  const startRef = useRef(0);
  const startSizeRef = useRef(initialSize);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      startRef.current = axis === 'x' ? e.clientX : e.clientY;
      startSizeRef.current = initialSize;
      setIsDragging(true);
    },
    [initialSize, axis]
  );

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const pos = axis === 'x' ? e.clientX : e.clientY;
      // The left (or top) dock grows toward higher positions, the other one away
      const delta = side === 'left' ? pos - startRef.current : startRef.current - pos;
      const newSize = Math.round(Math.min(max, Math.max(min, startSizeRef.current + delta)));
      onSizeChange(newSize);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = axis === 'x' ? 'col-resize' : 'row-resize';

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, side, axis, min, max, onSizeChange]);

  return { handleMouseDown, isDragging };
}
