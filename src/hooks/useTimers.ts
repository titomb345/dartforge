import type { DataStore } from '../contexts/DataStoreContext';
import type { TimerState } from '../contexts/TimerContext';
import type { Timer } from '../types/timer';
import { useItems } from './useItems';

export function useTimers(dataStore: DataStore, activeCharacter: string | null): TimerState {
  return useItems<Timer>(dataStore, 'timers.json', 'name', activeCharacter);
}
