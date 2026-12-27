import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AliasState } from '../contexts/AliasContext';
import type { DataStore } from '../contexts/DataStoreContext';
import type { Alias } from '../types/alias';
import { useItems } from './useItems';

const SETTINGS_FILE = 'settings.json';
const SPEEDWALK_KEY = 'enableSpeedwalk';

export function useAliases(dataStore: DataStore, activeCharacter: string | null): AliasState {
  const items = useItems<Alias>(dataStore, 'aliases.json', 'pattern', activeCharacter);
  const [enableSpeedwalk, setEnableSpeedwalkState] = useState(true);
  const dataStoreRef = useRef(dataStore);
  dataStoreRef.current = dataStore;

  useEffect(() => {
    if (!dataStore.ready) return;
    dataStoreRef.current
      .get<boolean>(SETTINGS_FILE, SPEEDWALK_KEY)
      .then((saved) => {
        if (saved != null) setEnableSpeedwalkState(saved);
      })
      .catch((e) => console.error('Failed to load speedwalk setting:', e));
  }, [dataStore.ready]);

  const setEnableSpeedwalk = useCallback(async (value: boolean) => {
    setEnableSpeedwalkState(value);
    try {
      const ds = dataStoreRef.current;
      await ds.set(SETTINGS_FILE, SPEEDWALK_KEY, value);
      await ds.save(SETTINGS_FILE);
    } catch (e) {
      console.error('Failed to save speedwalk setting:', e);
    }
  }, []);

  return useMemo(
    () => ({ ...items, enableSpeedwalk, setEnableSpeedwalk }),
    [items, enableSpeedwalk, setEnableSpeedwalk]
  );
}
