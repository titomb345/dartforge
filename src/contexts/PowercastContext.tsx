import { createContext, useContext } from 'react';
import type { Powercast } from '../lib/powercasts';

export interface PowercastJournal {
  /** Those since the journal was last reset, oldest first */
  casts: readonly Powercast[];
  remove: (at: number) => void;
  /** Casts are not counted now, say because the player lost count of the skill */
  paused: boolean;
  pause: (paused: boolean) => void;
  /** All of them, also those from before a reset */
  every: readonly Powercast[];
  /** Casts put away by resets */
  older: number;
  /** Start over, for a new body say. False when there is nothing to put away */
  reset: () => boolean;
  /** Take the last reset back: how many casts came back */
  undoReset: () => number;
}

const PowercastContext = createContext<PowercastJournal | null>(null);

export const PowercastProvider = PowercastContext.Provider;

export function usePowercastJournal(): PowercastJournal {
  const journal = useContext(PowercastContext);
  if (!journal) throw new Error('usePowercastJournal must be used within a PowercastProvider');
  return journal;
}
