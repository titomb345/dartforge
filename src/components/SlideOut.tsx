import { useCallback, useEffect, useState } from 'react';
import type { Panel, PinnablePanel } from '../types';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { FrozenContexts } from '../contexts/FrozenContexts';
import { PanelLiveProvider } from '../contexts/PanelLiveContext';
import { useSpotlight } from '../contexts/SpotlightContext';
import { cn } from '../lib/cn';

/** A little longer than the 300ms slide, so a closing panel is off screen first */
const FREEZE_DELAY_MS = 350;

interface SlideOutProps {
  /** Several: one panel for all of them */
  panel: Panel | readonly Panel[];
  pinnable?: PinnablePanel;
  /** Mounted from launch and never frozen: for a panel that works while closed */
  alwaysLive?: boolean;
  children: React.ReactNode;
}

/**
 * Wrapper for slide-out panels. Handles the absolute positioning, show/hide
 * transition, and auto-hiding when the panel is pinned. They slide in from
 * the right, over the right dock. A closed panel is inert so nothing inside
 * it can take focus while it is parked off screen.
 *
 * A panel costs nothing until it is first opened, and next to nothing while
 * closed: its contents are mounted on the first opening and frozen after each
 * closing (FrozenContexts). Anything a panel does while closed belongs outside
 * it, or it is `alwaysLive`.
 */
export function SlideOut({ panel, pinnable, alwaysLive = false, children }: SlideOutProps) {
  const { activePanel, isPinned } = usePanelContext();
  const { active: spotlight } = useSpotlight();
  const isPinnedPanel = pinnable != null && isPinned(pinnable);
  const panels = typeof panel === 'string' ? [panel] : panel;
  const isOpen = !isPinnedPanel && activePanel !== null && panels.includes(activePanel);

  const [holds, setHolds] = useState(0);
  const hold = useCallback(() => {
    setHolds((n) => n + 1);
    return () => setHolds((n) => n - 1);
  }, []);

  // The guide's "Show me" looks its target up on the page, and targets inside
  // a panel are named after it (chat-filters, map-options)
  const spotlit = panels.some((p) => spotlight?.helpId.startsWith(`${p}-`));
  const live = !isPinnedPanel && (isOpen || alwaysLive || holds > 0 || spotlit);

  const [mounted, setMounted] = useState(false);
  const [parked, setParked] = useState(true);
  useEffect(() => {
    if (isPinnedPanel) {
      setMounted(false);
      setParked(true);
      return;
    }
    if (live) {
      setMounted(true);
      setParked(false);
      return;
    }
    const id = setTimeout(() => setParked(true), FREEZE_DELAY_MS);
    return () => clearTimeout(id);
  }, [live, isPinnedPanel]);

  if (isPinnedPanel) return null;

  return (
    <div
      inert={!isOpen}
      className={cn(
        'absolute right-0 top-0 bottom-0 z-[100] transition-[transform,visibility] duration-300 ease-in-out',
        isOpen ? 'translate-x-0' : 'translate-x-full',
        !isOpen && 'invisible'
      )}
    >
      {(live || mounted) && (
        <PanelLiveProvider value={hold}>
          <FrozenContexts frozen={!live && parked}>{children}</FrozenContexts>
        </PanelLiveProvider>
      )}
    </div>
  );
}
