import { useCallback, useEffect, useRef, useState } from 'react';
import type { DataStore } from '../contexts/DataStoreContext';
import {
  learnStats,
  NO_STATS,
  sanitizeStats,
  StatsReader,
  type StatsState,
  type StatWords,
} from '../lib/stats';

const statsFile = (character: string) => `stats-${character.toLowerCase()}.json`;

/** Each character's stats as `show stats` last told them, and what is usual */
export function useStats(dataStore: DataStore, character: string | null) {
  /** Null until this character's file is read */
  const [held, setHeld] = useState<{ character: string; stats: StatsState } | null>(null);
  const heldRef = useRef(held);
  const storeRef = useRef(dataStore);
  storeRef.current = dataStore;
  const readerRef = useRef(new StatsReader());
  /** A table that came in before the file was read */
  const earlyRef = useRef<StatWords | null>(null);

  const keep = useCallback((stats: StatsState) => {
    const was = heldRef.current;
    if (!was) return;
    heldRef.current = { ...was, stats };
    setHeld(heldRef.current);
    // (A table that says the same again is not worth a write)
    if (stats.now === was.stats.now && stats.usual === was.stats.usual) return;
    storeRef.current.set(statsFile(was.character), 'stats', stats).catch(console.error);
  }, []);

  useEffect(() => {
    heldRef.current = null;
    setHeld(null);
    readerRef.current = new StatsReader();
    earlyRef.current = null;
    if (!dataStore.ready || !character) return;
    let current = true;
    storeRef.current
      .get(statsFile(character), 'stats')
      .then((saved) => {
        if (!current) return;
        heldRef.current = { character, stats: sanitizeStats(saved) };
        setHeld(heldRef.current);
        const early = earlyRef.current;
        if (early) keep(learnStats(heldRef.current.stats, early, Date.now()));
      })
      // Not held: a file that could not be read must not be written over
      .catch(console.error);
    return () => {
      current = false;
    };
  }, [dataStore.ready, character, keep]);

  /** Every line of the game */
  const feedLine = useCallback(
    (line: string) => {
      const words = readerRef.current.feed(line);
      if (!words) return;
      if (heldRef.current) keep(learnStats(heldRef.current.stats, words, Date.now()));
      else earlyRef.current = words;
    },
    [keep]
  );

  /** The stats as they are now are the usual ones */
  const setUsual = useCallback(() => {
    const stats = heldRef.current?.stats;
    if (stats?.now) keep({ ...stats, usual: stats.now });
  }, [keep]);

  return { stats: held?.stats ?? NO_STATS, feedLine, setUsual };
}
