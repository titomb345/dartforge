import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DataStore } from '../contexts/DataStoreContext';
import {
  castsSince,
  packCasts,
  PowercastReader,
  unpackCasts,
  withCast,
  type Powercast,
} from '../lib/powercasts';

const castFile = (character: string) => `powercasts-${character.toLowerCase()}.json`;
const NO_CASTS: readonly Powercast[] = [];
const NO_RESETS: readonly number[] = [];

interface Held {
  character: string;
  /** All of them, also those from before a reset */
  casts: readonly Powercast[];
  paused: boolean;
  /** When the journal was reset, oldest first: only casts since the last one count */
  resets: readonly number[];
}

/** Every powercast of the character playing, and whether spell casting improved */
export function usePowercasts(dataStore: DataStore, character: string | null) {
  /** Null until this character's file is read */
  const [held, setHeld] = useState<Held | null>(null);
  const heldRef = useRef(held);
  const storeRef = useRef(dataStore);
  storeRef.current = dataStore;
  const readerRef = useRef(new PowercastReader());

  useEffect(() => {
    heldRef.current = null;
    setHeld(null);
    readerRef.current.reset();
    if (!dataStore.ready || !character) return;
    let current = true;
    const file = castFile(character);
    Promise.all(['casts', 'paused', 'resets'].map((key) => storeRef.current.get(file, key)))
      .then(([saved, paused, resets]) => {
        if (!current) return;
        heldRef.current = {
          character,
          casts: unpackCasts(saved),
          paused: paused === true,
          resets: Array.isArray(resets) ? resets.filter((at) => typeof at === 'number') : [],
        };
        setHeld(heldRef.current);
      })
      // Not held: a file that could not be read must not be written over
      .catch(console.error);
    return () => {
      current = false;
    };
  }, [dataStore.ready, character]);

  const change = useCallback((next: (casts: readonly Powercast[]) => Powercast[]) => {
    const now = heldRef.current;
    if (!now) return;
    heldRef.current = { ...now, casts: next(now.casts) };
    setHeld(heldRef.current);
    storeRef.current
      .set(castFile(now.character), 'casts', packCasts(heldRef.current.casts))
      .catch(console.error);
  }, []);

  /** Every command that goes out, with the spell casting improves at that moment */
  const noteSent = useCallback((command: string, count: number) => {
    if (heldRef.current?.paused) readerRef.current.reset();
    else readerRef.current.sent(command, count, Date.now());
  }, []);
  /** Every line of the game */
  const feedLine = useCallback(
    (line: string) => {
      const cast = readerRef.current.feedLine(line, Date.now());
      if (cast) change((casts) => withCast(casts, cast));
    },
    [change]
  );
  const remove = useCallback(
    (at: number) => change((casts) => casts.filter((c) => c.at !== at)),
    [change]
  );

  /** One under way is not counted either */
  const pause = useCallback((paused: boolean) => {
    const now = heldRef.current;
    if (!now || now.paused === paused) return;
    if (paused) readerRef.current.reset();
    heldRef.current = { ...now, paused };
    setHeld(heldRef.current);
    storeRef.current.set(castFile(now.character), 'paused', paused).catch(console.error);
  }, []);

  const setResets = useCallback((resets: readonly number[]) => {
    const now = heldRef.current;
    if (!now) return;
    heldRef.current = { ...now, resets };
    setHeld(heldRef.current);
    storeRef.current.set(castFile(now.character), 'resets', resets).catch(console.error);
  }, []);
  /** The older casts stay in the file; one under way belongs to neither */
  const reset = useCallback(() => {
    const now = heldRef.current;
    if (!now || castsSince(now.casts, now.resets).length === 0) return false;
    readerRef.current.reset();
    setResets([...now.resets, Date.now()]);
    return true;
  }, [setResets]);
  const undoReset = useCallback(() => {
    const now = heldRef.current;
    if (!now || now.resets.length === 0) return 0;
    const before = now.resets.slice(0, -1);
    setResets(before);
    return castsSince(now.casts, before).length - castsSince(now.casts, now.resets).length;
  }, [setResets]);

  const all = held?.casts ?? NO_CASTS;
  const resets = held?.resets ?? NO_RESETS;
  const paused = held?.paused ?? false;
  const casts = useMemo(() => castsSince(all, resets), [all, resets]);
  const older = all.length - casts.length;
  const journal = useMemo(
    () => ({ casts, every: all, remove, paused, pause, older, reset, undoReset }),
    [casts, all, remove, paused, pause, older, reset, undoReset]
  );
  return { journal, noteSent, feedLine };
}
