import { createContext, useContext } from 'react';
import type { ItemStore } from '../lib/automationItems';
import type { Alias } from '../types/alias';

export interface AliasState extends ItemStore<Alias> {
  enableSpeedwalk: boolean;
  setEnableSpeedwalk: (value: boolean) => void;
}

const AliasContext = createContext<AliasState | null>(null);

export const AliasProvider = AliasContext.Provider;

export function useAliasContext(): AliasState {
  const ctx = useContext(AliasContext);
  if (!ctx) throw new Error('useAliasContext must be used within an AliasProvider');
  return ctx;
}
