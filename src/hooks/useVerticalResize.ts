import { useCallback, useEffect, useRef, useState } from 'react';

/** The smallest share of a dock one panel can be dragged down to: 15%, or
 *  less in a dock with more than three panels (up to six in the right column
 *  in portrait mode), so they keep room to be resized */
function minFraction(count: number): number {
  return Math.min(0.15, 0.5 / count);
}

function equalRatios(count: number): number[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, () => 1 / count);
}

interface UseVerticalResizeOptions {
  panelCount: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** Total pixels consumed by resize handles between panels */
  handleGap: number;
  savedRatios?: number[];
  onRatiosChange?: (ratios: number[]) => void;
  /** 'y' (default): panels stacked in a dock beside the game screen, dragged
   *  up and down. 'x': panels side by side in a dock above or below it. */
  axis?: 'x' | 'y';
}

export function useVerticalResize({
  panelCount,
  containerRef,
  handleGap,
  savedRatios,
  onRatiosChange,
  axis = 'y',
}: UseVerticalResizeOptions) {
  const [ratios, setRatiosState] = useState<number[]>(() => {
    if (savedRatios && savedRatios.length === panelCount) return savedRatios;
    return equalRatios(panelCount);
  });
  const [isDragging, setIsDragging] = useState(false);
  const [dragIndex, setDragIndex] = useState(-1);
  const startRef = useRef(0);
  const startRatiosRef = useRef<number[]>([]);
  const prevCountRef = useRef(panelCount);

  // Reset to equal distribution when panel count changes
  useEffect(() => {
    if (panelCount !== prevCountRef.current) {
      const next = equalRatios(panelCount);
      setRatiosState(next);
      onRatiosChange?.(next);
      prevCountRef.current = panelCount;
    }
  }, [panelCount, onRatiosChange]);

  // Sync from saved ratios on load (only if they match current panel count)
  useEffect(() => {
    if (savedRatios && savedRatios.length === panelCount) {
      setRatiosState(savedRatios);
    }
  }, [savedRatios, panelCount]);

  const handleMouseDown = useCallback(
    (index: number, e: React.MouseEvent) => {
      e.preventDefault();
      startRef.current = axis === 'x' ? e.clientX : e.clientY;
      startRatiosRef.current = [...ratios];
      setDragIndex(index);
      setIsDragging(true);
    },
    [ratios, axis]
  );

  useEffect(() => {
    if (!isDragging || dragIndex < 0) return;

    const handleMouseMove = (e: MouseEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const containerSize =
        (axis === 'x' ? container.clientWidth : container.clientHeight) - handleGap;
      if (containerSize <= 0) return;

      const delta = (axis === 'x' ? e.clientX : e.clientY) - startRef.current;
      const deltaFraction = delta / containerSize;

      const next = [...startRatiosRef.current];
      const above = next[dragIndex];
      const below = next[dragIndex + 1];

      let newAbove = above + deltaFraction;
      let newBelow = below - deltaFraction;

      // Enforce minimums
      const min = minFraction(next.length);
      if (newAbove < min) {
        newAbove = min;
        newBelow = above + below - min;
      }
      if (newBelow < min) {
        newBelow = min;
        newAbove = above + below - min;
      }

      next[dragIndex] = newAbove;
      next[dragIndex + 1] = newBelow;
      setRatiosState(next);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      setDragIndex(-1);
      // Persist on drag end
      setRatiosState((current) => {
        onRatiosChange?.(current);
        return current;
      });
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
  }, [isDragging, dragIndex, containerRef, handleGap, onRatiosChange, axis]);

  return { ratios, handleMouseDown, isDragging, dragIndex };
}
