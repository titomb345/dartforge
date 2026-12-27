import { useCallback, useEffect, useRef, useState } from 'react';

/** The smallest share of a dock one open panel can be dragged down to: 15%, or
 *  less in a dock with more than three, so they keep room to be resized */
function minFraction(count: number): number {
  return Math.min(0.15, 0.5 / count);
}

function equalRatios(count: number): number[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, () => 1 / count);
}

/** The shares after the panels changed: each keeps its own, one put in
 *  another's place takes its share, a new one gets an average share */
export function carryRatios(before: string[], ratios: number[], after: string[]): number[] {
  const next = after.map((panel, i) => {
    const was = before.indexOf(panel);
    if (was >= 0) return ratios[was];
    const swappedOut = before.length === after.length && !after.includes(before[i]);
    return swappedOut ? ratios[i] : 1 / after.length;
  });
  const sum = next.reduce((a, b) => a + b, 0);
  return next.map((r) => r / sum);
}

interface UseVerticalResizeOptions {
  panels: string[];
  /** Folded panels keep their share for when they open */
  isFolded: (panel: never) => boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** Pixels the open panels do not get: handles between panels, folded ones */
  taken: number;
  savedRatios?: number[];
  onRatiosChange?: (ratios: number[]) => void;
  /** 'y' (default): panels stacked in a dock beside the game screen, dragged
   *  up and down. 'x': panels side by side in a dock above or below it. */
  axis?: 'x' | 'y';
}

export function useVerticalResize({
  panels,
  isFolded,
  containerRef,
  taken,
  savedRatios,
  onRatiosChange,
  axis = 'y',
}: UseVerticalResizeOptions) {
  const panelCount = panels.length;
  const [ratios, setRatiosState] = useState<number[]>(() => {
    if (savedRatios && savedRatios.length === panelCount) return savedRatios;
    return equalRatios(panelCount);
  });
  const [isDragging, setIsDragging] = useState(false);
  const [dragIndex, setDragIndex] = useState(-1);
  /** The open panels on either side of the dragged handle */
  const pairRef = useRef<[number, number]>([0, 1]);
  const startRef = useRef(0);
  const startRatiosRef = useRef<number[]>([]);
  /** What the open panels' shares add up to, and how many they are */
  const openShareRef = useRef(1);
  const openCountRef = useRef(1);
  const before = useRef(panels);

  // Panels came, went or moved: carry their shares along
  useEffect(() => {
    const was = before.current;
    before.current = panels;
    if (was.join() === panels.join()) return;
    // (From none at all: the saved layout was just read, with its shares)
    if (was.length === 0) {
      if (savedRatios?.length !== panels.length) setRatiosState(equalRatios(panels.length));
      return;
    }
    const next = carryRatios(
      was,
      ratios.length === was.length ? ratios : equalRatios(was.length),
      panels
    );
    setRatiosState(next);
    onRatiosChange?.(next);
  }, [panels, ratios, savedRatios, onRatiosChange]);

  // Sync from saved ratios on load (only if they match current panel count)
  useEffect(() => {
    if (savedRatios && savedRatios.length === panelCount) {
      setRatiosState(savedRatios);
    }
  }, [savedRatios, panelCount]);

  const handleMouseDown = useCallback(
    (index: number, e: React.MouseEvent) => {
      e.preventDefault();
      const open = panels.map((p, i) => (isFolded(p as never) ? -1 : i)).filter((i) => i >= 0);
      const above = open.filter((i) => i <= index).pop();
      const below = open.find((i) => i > index);
      if (above === undefined || below === undefined) return;
      pairRef.current = [above, below];
      openShareRef.current = open.reduce((sum, i) => sum + ratios[i], 0);
      openCountRef.current = open.length;
      startRef.current = axis === 'x' ? e.clientX : e.clientY;
      startRatiosRef.current = [...ratios];
      setDragIndex(index);
      setIsDragging(true);
    },
    [ratios, axis, panels, isFolded]
  );

  useEffect(() => {
    if (!isDragging || dragIndex < 0) return;

    const handleMouseMove = (e: MouseEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const containerSize = (axis === 'x' ? container.clientWidth : container.clientHeight) - taken;
      if (containerSize <= 0) return;

      const delta = (axis === 'x' ? e.clientX : e.clientY) - startRef.current;
      const deltaFraction = (delta / containerSize) * openShareRef.current;
      const [first, second] = pairRef.current;

      const next = [...startRatiosRef.current];
      const above = next[first];
      const below = next[second];

      let newAbove = above + deltaFraction;
      let newBelow = below - deltaFraction;

      // Enforce minimums
      const min = minFraction(openCountRef.current) * openShareRef.current;
      if (newAbove < min) {
        newAbove = min;
        newBelow = above + below - min;
      }
      if (newBelow < min) {
        newBelow = min;
        newAbove = above + below - min;
      }

      next[first] = newAbove;
      next[second] = newBelow;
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
  }, [isDragging, dragIndex, containerRef, taken, onRatiosChange, axis]);

  return { ratios, handleMouseDown, isDragging, dragIndex };
}
