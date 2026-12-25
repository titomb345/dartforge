import { createContext, useContext } from 'react';
import type { ItemStore } from '../lib/automationItems';
import type { Trigger, TriggerPrefill } from '../types/trigger';

export interface TriggerState extends ItemStore<Trigger> {
  triggerPrefill: TriggerPrefill | null;
  setTriggerPrefill: (prefill: TriggerPrefill | null) => void;
}

const TriggerContext = createContext<TriggerState | null>(null);

export const TriggerProvider = TriggerContext.Provider;

export function useTriggerContext(): TriggerState {
  const ctx = useContext(TriggerContext);
  if (!ctx) throw new Error('useTriggerContext must be used within a TriggerProvider');
  return ctx;
}
