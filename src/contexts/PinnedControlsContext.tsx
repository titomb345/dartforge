import { createContext, useContext } from 'react';
import type { DockSide, PinnablePanel } from '../types';

export interface PinnedControlsValue {
  side: DockSide;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onSwapSide?: () => void;
  onUnpin: () => void;
  /** Folded to its title line */
  folded?: boolean;
  /** Absent where a panel cannot fold (the top row, an icon strip) */
  onToggleFold?: () => void;
  otherSidePanels?: PinnablePanel[];
  onSwapWith?: (target: PinnablePanel) => void;
}

const PinnedControlsContext = createContext<PinnedControlsValue | null>(null);

export function PinnedControlsProvider({
  value,
  children,
}: {
  value: PinnedControlsValue;
  children: React.ReactNode;
}) {
  return <PinnedControlsContext.Provider value={value}>{children}</PinnedControlsContext.Provider>;
}

export function usePinnedControls(): PinnedControlsValue | null {
  return useContext(PinnedControlsContext);
}
