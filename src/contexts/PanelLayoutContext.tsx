import { createContext, useContext, useCallback, useMemo } from 'react';
import type { Panel, PanelLayout, PinnablePanel, DockSide, DockStacking } from '../types';

interface PanelContextValue {
  layout: PanelLayout;
  activePanel: Panel | null;
  togglePanel: (panel: Panel) => void;
  /** Close whichever slide-out is open (Escape). */
  closePanel: () => void;
  pinPanel: (panel: PinnablePanel, side: DockSide) => void;
  isPinned: (panel: PinnablePanel) => boolean;
  /** Which docks sit above (left) or below (right) the game screen instead
   *  of beside it */
  stacked: DockStacking;
}

const PanelContext = createContext<PanelContextValue | null>(null);

const NOT_STACKED: DockStacking = { left: false, right: false };

export function PanelProvider({
  layout,
  activePanel,
  togglePanel,
  closePanel,
  pinPanel,
  stacked = NOT_STACKED,
  children,
}: {
  layout: PanelLayout;
  activePanel: Panel | null;
  togglePanel: (panel: Panel) => void;
  closePanel: () => void;
  pinPanel: (panel: PinnablePanel, side: DockSide) => void;
  stacked?: DockStacking;
  children: React.ReactNode;
}) {
  const isPinned = useCallback(
    (panel: PinnablePanel) => layout.left.includes(panel) || layout.right.includes(panel),
    [layout]
  );

  const value = useMemo(
    () => ({ layout, activePanel, togglePanel, closePanel, pinPanel, isPinned, stacked }),
    [layout, activePanel, togglePanel, closePanel, pinPanel, isPinned, stacked]
  );

  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>;
}

export function usePanelContext(): PanelContextValue {
  const ctx = useContext(PanelContext);
  if (!ctx) throw new Error('usePanelContext must be used within PanelProvider');
  return ctx;
}
