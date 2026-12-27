import { useEffect, useRef, useState } from 'react';
import type { DataStore } from '../contexts/DataStoreContext';
import { NO_SETUPS, readSetups, SETUP_KINDS, withSetup, type SetupLog } from '../lib/setups';
import type { HeldSetups } from './useAllocations';

const setupFile = (character: string) => `setups-${character.toLowerCase()}.json`;
/** Limbs are set one by one, and the game may refuse one */
const SETTLE_MS = 3000;

/** Which allocations the character playing had when (lib/setups.ts) */
export function useSetupLog(
  dataStore: DataStore,
  character: string | null,
  held: HeldSetups | null
): SetupLog {
  const [log, setLog] = useState<{ character: string; setups: SetupLog } | null>(null);
  const storeRef = useRef(dataStore);
  storeRef.current = dataStore;

  useEffect(() => {
    setLog(null);
    if (!dataStore.ready || !character) return;
    let current = true;
    Promise.all(SETUP_KINDS.map((kind) => storeRef.current.get(setupFile(character), kind)))
      .then(([combat, magic]) => {
        if (current)
          setLog({ character, setups: { combat: readSetups(combat), magic: readSetups(magic) } });
      })
      // Not held: a file that could not be read must not be written over
      .catch(console.error);
    return () => {
      current = false;
    };
  }, [dataStore.ready, character]);

  useEffect(() => {
    if (!log || !held || held.character !== log.character) return;
    const at = Date.now();
    const timer = setTimeout(() => {
      const setups = { ...log.setups };
      for (const kind of SETUP_KINDS) {
        const next = withSetup(log.setups[kind], { at, ...held[kind] });
        if (next === log.setups[kind]) continue;
        setups[kind] = next;
        storeRef.current.set(setupFile(log.character), kind, next).catch(console.error);
      }
      if (SETUP_KINDS.some((kind) => setups[kind] !== log.setups[kind]))
        setLog({ character: log.character, setups });
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [log, held]);

  return log?.setups ?? NO_SETUPS;
}
