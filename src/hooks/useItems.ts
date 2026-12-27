import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DataStore } from '../contexts/DataStoreContext';
import type { AutoItem, ItemScope, ItemStore } from '../lib/automationItems';
import { sanitizeRecordMap } from '../lib/sanitizeRecords';
import { withoutTemporary } from '../lib/temporaryRecords';

const GLOBAL_KEY = 'global';

function changed<T extends AutoItem>(
  map: Record<string, T>,
  ids: string[],
  change: (item: T) => T
): Record<string, T> {
  let next = map;
  for (const id of ids) {
    const item = map[id];
    const after = item && change(item);
    if (after === item) continue;
    if (next === map) next = { ...map };
    next[id] = after;
  }
  return next;
}

function without<T>(map: Record<string, T>, ids: string[]): Record<string, T> {
  if (!ids.some((id) => id in map)) return map;
  const next = { ...map };
  for (const id of ids) delete next[id];
  return next;
}

/**
 * Aliases, triggers or timers: those for everyone and the active character's,
 * read from `file` and written back on every change. An entry without
 * `required` (a pattern, a name) is not one and is dropped.
 */
export function useItems<T extends AutoItem>(
  dataStore: DataStore,
  file: string,
  required: keyof T & string,
  activeCharacter: string | null
): ItemStore<T> {
  const [character, setCharacter] = useState<Record<string, T>>({});
  const [global, setGlobal] = useState<Record<string, T>>({});

  const loadedRef = useRef(false);
  const charLoadedRef = useRef(false);
  const dataStoreRef = useRef(dataStore);
  dataStoreRef.current = dataStore;
  const activeCharRef = useRef(activeCharacter);
  activeCharRef.current = activeCharacter;

  useEffect(() => {
    if (!dataStore.ready) return;
    const ds = dataStoreRef.current; // via the ref: a data-dir switch does not reload
    (async () => {
      try {
        const saved = await ds.get<Record<string, T>>(file, GLOBAL_KEY);
        if (saved) setGlobal(withoutTemporary(sanitizeRecordMap<T>(saved, required)));
      } catch (e) {
        console.error(`Failed to load ${file}:`, e);
      }
      loadedRef.current = true;
    })();
  }, [dataStore.ready, file, required]);

  useEffect(() => {
    charLoadedRef.current = false;
    if (!dataStore.ready || !activeCharacter) {
      setCharacter({});
      return;
    }
    const ds = dataStoreRef.current; // via the ref: a data-dir switch does not reload
    let current = true;
    (async () => {
      let own: Record<string, T> = {};
      try {
        const saved = await ds.get<Record<string, T>>(file, activeCharacter.toLowerCase());
        own = withoutTemporary(sanitizeRecordMap<T>(saved, required));
      } catch (e) {
        console.error(`Failed to load ${file} for ${activeCharacter}:`, e);
      }
      if (!current) return;
      setCharacter(own);
      charLoadedRef.current = true;
    })();
    return () => {
      current = false;
    };
  }, [dataStore.ready, activeCharacter, file, required]);

  const save = useCallback(
    (key: string, map: Record<string, T>) => {
      const ds = dataStoreRef.current;
      ds.set(file, key, withoutTemporary(map))
        .then(() => ds.save(file))
        .catch(console.error);
    },
    [file]
  );

  useEffect(() => {
    if (loadedRef.current) save(GLOBAL_KEY, global);
  }, [global, save]);

  useEffect(() => {
    if (charLoadedRef.current && activeCharRef.current)
      save(activeCharRef.current.toLowerCase(), character);
  }, [character, save]);

  const put = useCallback((item: T, scope: ItemScope) => {
    const into = (prev: Record<string, T>) => ({ ...prev, [item.id]: item });
    const outOf = (prev: Record<string, T>) => without(prev, [item.id]);
    setCharacter(scope === 'character' ? into : outOf);
    setGlobal(scope === 'character' ? outOf : into);
  }, []);

  const change = useCallback((ids: string[], how: (item: T) => T) => {
    setCharacter((prev) => changed(prev, ids, how));
    setGlobal((prev) => changed(prev, ids, how));
  }, []);

  const remove = useCallback((ids: string[]) => {
    setCharacter((prev) => without(prev, ids));
    setGlobal((prev) => without(prev, ids));
  }, []);

  return useMemo(
    () => ({
      character,
      global,
      merged: [...Object.values(character), ...Object.values(global)],
      put,
      change,
      remove,
    }),
    [character, global, put, change, remove]
  );
}
