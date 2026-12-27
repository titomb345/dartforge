import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DataStore } from '../contexts/DataStoreContext';
import { learnWhoColors, type NameColors } from '../lib/nameColors';
import type { WhoPlayer } from '../lib/whoPatterns';

const FILE = 'chat-names.json';

/** The colors of names in chat: those the player picked, and those of the who list */
export function useNameColors(dataStore: DataStore) {
  const [picked, setPicked] = useState<NameColors>({});
  const [who, setWho] = useState<NameColors>({});
  const [ready, setReady] = useState(false);
  const storeRef = useRef(dataStore);
  storeRef.current = dataStore;

  useEffect(() => {
    if (!dataStore.ready) return;
    const ds = storeRef.current;
    Promise.all([ds.get<NameColors>(FILE, 'picked'), ds.get<NameColors>(FILE, 'who')])
      .then(([p, w]) => {
        // A who list can have come in before this
        setPicked((now) => ({ ...p, ...now }));
        setWho((now) => ({ ...w, ...now }));
      })
      .catch(console.error)
      .finally(() => setReady(true));
  }, [dataStore.ready]);

  useEffect(() => {
    if (ready) storeRef.current.set(FILE, 'picked', picked).catch(console.error);
  }, [ready, picked]);
  useEffect(() => {
    if (ready) storeRef.current.set(FILE, 'who', who).catch(console.error);
  }, [ready, who]);

  const learnWho = useCallback(
    (players: readonly WhoPlayer[]) => setWho((now) => learnWhoColors(now, players)),
    []
  );
  /** null: back to the one it would have by itself */
  const pick = useCallback((name: string, color: string | null) => {
    setPicked(({ [name.toLowerCase()]: _, ...rest }) =>
      color ? { ...rest, [name.toLowerCase()]: color } : rest
    );
  }, []);

  return useMemo(
    () => ({ picked, who, ready, learnWho, pick }),
    [picked, who, ready, learnWho, pick]
  );
}
