import { useMemo, useState } from 'react';
import type { DataStore } from '../contexts/DataStoreContext';
import type { TriggerState } from '../contexts/TriggerContext';
import type { Trigger, TriggerPrefill } from '../types/trigger';
import { useItems } from './useItems';

export function useTriggers(dataStore: DataStore, activeCharacter: string | null): TriggerState {
  const items = useItems<Trigger>(dataStore, 'triggers.json', 'pattern', activeCharacter);
  // A line picked on the game screen, for a new trigger
  const [triggerPrefill, setTriggerPrefill] = useState<TriggerPrefill | null>(null);
  return useMemo(() => ({ ...items, triggerPrefill, setTriggerPrefill }), [items, triggerPrefill]);
}
