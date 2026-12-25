import { useState, useCallback, useEffect, useRef } from 'react';
import { LoadoutTracker, type LoadoutState } from '../lib/loadout';
import type { DataStore } from '../contexts/DataStoreContext';

const loadoutFileName = (name: string) => `loadout-${name.toLowerCase()}.json`;
const SAVE_DEBOUNCE_MS = 2000;
/** A capture block is committed after this much line silence (its natural
 *  end is "the first foreign line", which in a quiet room may not arrive
 *  for minutes). Block lines arrive in one server write, milliseconds
 *  apart, so a short window is safe and keeps the panel feeling instant. */
const FLUSH_IDLE_MS = 200;
/** After held-equipment delta events (summon/dismiss/hold/drop/...) settle,
 *  fire a silent gagged `equip held` to VERIFY the heuristic model — the
 *  game often doesn't say which hand ("hold X in right hand" on a
 *  four-handed race, one of three identical tonfas dissolving). Debounced
 *  so a burst (stow loops, summon sets) triggers a single re-sync. */
const VERIFY_IDLE_MS = 400;

/**
 * Loadout tracker hook — owns the LoadoutTracker instance, feeds it output
 * lines + outgoing commands (wired in App.tsx), persists per character, and
 * exposes the state for the Body panel.
 */
export function useLoadout(
  dataStore: DataStore,
  activeCharacter: string | null,
  sendCommandRef: React.RefObject<((cmd: string) => Promise<void>) | null>,
  /** The gagged `equip held` refresher (useTimerEngines.refreshEquip) —
   *  a ref because the engines mount after this hook. */
  refreshEquipRef: React.RefObject<(() => void) | null>
) {
  const trackerRef = useRef<LoadoutTracker | null>(null);
  if (!trackerRef.current) trackerRef.current = new LoadoutTracker();
  const [state, setState] = useState<LoadoutState>(() =>
    structuredClone(trackerRef.current!.state)
  );

  const dataStoreRef = useRef(dataStore);
  dataStoreRef.current = dataStore;
  const characterRef = useRef<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      saveTimerRef.current = null;
      const char = characterRef.current;
      if (!char) return;
      try {
        const ds = dataStoreRef.current;
        const file = loadoutFileName(char);
        await ds.set(file, 'loadout', trackerRef.current!.serialize());
        await ds.save(file);
      } catch (e) {
        console.error('Failed to save loadout data:', e);
      }
    }, SAVE_DEBOUNCE_MS);
  }, []);

  // Load per character (and reset while none is known)
  useEffect(() => {
    characterRef.current = activeCharacter;
    if (!dataStore.ready) return;
    // Via the ref: a data-dir switch must not swap the loadout captured from
    // the game this session for the new dir's older copy
    const ds = dataStoreRef.current;
    let cancelled = false;
    (async () => {
      if (!activeCharacter) {
        trackerRef.current!.reset();
        setState(structuredClone(trackerRef.current!.state));
        return;
      }
      try {
        const data = await ds.get<unknown>(loadoutFileName(activeCharacter), 'loadout');
        if (cancelled) return;
        trackerRef.current = LoadoutTracker.deserialize(data ?? null);
        setState(structuredClone(trackerRef.current.state));
      } catch (e) {
        console.error('Failed to load loadout data for', activeCharacter, e);
        trackerRef.current!.reset();
        setState(structuredClone(trackerRef.current!.state));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeCharacter, dataStore.ready]);

  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const publish = useCallback(() => {
    setState(structuredClone(trackerRef.current!.state));
    scheduleSave();
  }, [scheduleSave]);

  /** While a block capture is open, (re)arm a timer that force-commits it
   *  after a quiet period — its natural end is "the first foreign line",
   *  which in a quiet room may not arrive for minutes. */
  const armFlush = useCallback(() => {
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    if (!trackerRef.current!.hasPendingCapture) return;
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      const change = trackerRef.current!.flush(Date.now());
      if (change !== 'none') publish();
    }, FLUSH_IDLE_MS);
  }, [publish]);

  /** After a burst of hand-affecting delta events, verify the heuristic
   *  model with one silent gagged eq. Snapshot commits ('snapshot') never
   *  arm this, so the verify's own response can't re-trigger it. */
  const verifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armVerify = useCallback(() => {
    if (verifyTimerRef.current) clearTimeout(verifyTimerRef.current);
    verifyTimerRef.current = setTimeout(() => {
      verifyTimerRef.current = null;
      refreshEquipRef.current?.();
    }, VERIFY_IDLE_MS);
  }, [refreshEquipRef]);

  /** Feed one output line, stripped and as it came (wired into OutputFilter's onLine). */
  const feedLine = useCallback(
    (line: string, raw: string) => {
      const change = trackerRef.current!.onLine(line, Date.now(), raw);
      if (change !== 'none') publish();
      if (change === 'held' || change === 'worn') armVerify();
      armFlush();
    },
    [publish, armFlush, armVerify]
  );

  /** Observe an outgoing command (wired next to the mapper's trackCommand). */
  const trackCommand = useCallback(
    (cmd: string) => {
      // True = the command may change the hands with no parseable echo
      // ("hold X in ..." replies just "Okay.") — verify with a silent eq.
      if (trackerRef.current!.onCommand(cmd, Date.now())) {
        publish();
        armVerify();
      }
      armFlush();
    },
    [publish, armVerify, armFlush]
  );

  /** Full re-sync (hands + worn + limb health) — sends `view me` (the
   *  native DartMUD examine; `x` is only an alias for it). Hands-only
   *  re-syncs live in useTimerEngines (refreshEquip), which gags the
   *  response like the Who refresher. */
  const refreshFull = useCallback(() => {
    sendCommandRef.current?.('view me').catch(console.error);
  }, [sendCommandRef]);

  return { state, feedLine, trackCommand, refreshFull };
}
