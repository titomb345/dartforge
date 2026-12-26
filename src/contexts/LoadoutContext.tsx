import { createContext, useContext } from 'react';
import type { BodyState } from '../lib/gmcpBody';
import type { HealthColors } from '../hooks/useHealth';
import type { LoadoutState } from '../lib/loadout';
import type { StatsState } from '../lib/stats';

export interface LoadoutContextValue {
  state: LoadoutState;
  /** Each body part as the game reports it (null: it has not) */
  body: BodyState | null;
  /** The game's color for each health it has drawn */
  healthColors: HealthColors;
  /** Sends `equip held` to re-sync held items */
  refreshHands: () => void;
  /** Sends `view me` to re-sync everything (hands, worn, limb health) */
  refreshFull: () => void;
  stats: StatsState;
  /** Sends a silent `show stats` */
  refreshStats: () => void;
  /** The stats as they are now are the player's usual ones */
  setUsualStats: () => void;
}

const LoadoutContext = createContext<LoadoutContextValue | null>(null);

export const LoadoutProvider = LoadoutContext.Provider;

export function useLoadoutContext(): LoadoutContextValue {
  const ctx = useContext(LoadoutContext);
  if (!ctx) throw new Error('useLoadoutContext must be used within a LoadoutProvider');
  return ctx;
}
