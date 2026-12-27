import { useState, useCallback, useEffect, useMemo, useRef, type SetStateAction } from 'react';
import { useDataStore } from '../contexts/DataStoreContext';
import type { ImproveCounter, CounterStatus } from '../types/counter';
import {
  clearCounts,
  counterAfter,
  endedPeriod,
  lastOrder,
  rollPeriod,
  undoClear,
  withCount,
  withPeriodLength,
} from '../lib/counterPeriods';
import type { SkillMatchResult } from '../types/skills';

const COUNTERS_FILE = 'counters.json';
const SETTINGS_FILE = 'settings.json';
/** Pre-1.16 keys — counters used to be shared by every character. */
const LEGACY_COUNTERS_KEY = 'counters';
const LEGACY_ACTIVE_KEY = 'activeCounterId';
/** Untouched copy of the shared counters, kept as a safety net after adoption. */
const LEGACY_BACKUP_KEY = 'countersLegacyBackup';
const countersKey = (char: string) => `counters:${char}`;
const activeIdKey = (char: string) => `activeCounterId:${char}`;
const SAVE_INTERVAL_MS = 30_000; // periodic save for running counters
const HEARTBEAT_MS = 1_000; // period rollover / suspension detector
// A gap between heartbeats larger than this means the app or machine was
// suspended (sleep, tab throttling, etc.) — that span is NOT counted as
// active time.
const SUSPEND_GAP_MS = 5_000;
// Hard cap on a single credited running segment. A continuous awake segment is
// flushed well within SAVE_INTERVAL_MS, so this only ever truncates a
// suspension gap that slipped past the heartbeat (e.g. acting in the < 1s
// window right after wake). Must be larger than SAVE_INTERVAL_MS.
const MAX_SEGMENT_MS = SAVE_INTERVAL_MS + SUSPEND_GAP_MS;

/**
 * Active milliseconds elapsed in the current running segment, clamped so a
 * suspended span (sleep/throttle) isn't counted as active time.
 */
export function awakeMs(lastResumedAt: number, now: number): number {
  return Math.min(Math.max(0, now - lastResumedAt), MAX_SEGMENT_MS);
}

/**
 * Total active ms for a counter: the frozen `accumulatedMs` plus, if running,
 * the awake time since it last resumed. Frozen whenever the counter isn't
 * running, so anything derived from it (elapsed, rates, the period window)
 * freezes on pause/stop.
 */
export function activeElapsed(c: ImproveCounter, now: number): number {
  if (c.status === 'running' && c.lastResumedAt) {
    return c.accumulatedMs + awakeMs(c.lastResumedAt, now);
  }
  return c.accumulatedMs;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeCounter(name: string): ImproveCounter {
  return {
    id: generateId(),
    name,
    status: 'stopped',
    skills: {},
    totalImps: 0,
    startedAt: null,
    accumulatedMs: 0,
    lastResumedAt: null,
    periodStartActiveMs: null,
    impsInCurrentPeriod: 0,
  };
}

/** Migrate counters saved with old ISO-string format to epoch-ms numbers */
function migrateCounter(c: ImproveCounter & Record<string, unknown>): ImproveCounter {
  // Handle old field name (lastTickAt → lastResumedAt)
  let lastResumedAt: number | null = (c.lastResumedAt as number | null) ?? null;
  const oldTick = c.lastTickAt as string | number | null | undefined;
  if (oldTick != null && lastResumedAt == null) {
    lastResumedAt = typeof oldTick === 'string' ? new Date(oldTick).getTime() : oldTick;
  } else if (typeof lastResumedAt === 'string') {
    lastResumedAt = new Date(lastResumedAt as unknown as string).getTime();
  }

  // Period model: new installs and already-migrated data carry
  // `periodStartActiveMs` (active-time domain). Old data only has the
  // wall-clock `periodStartAt` timestamp — convert it once by starting a fresh
  // period window at the counter's current active mark (accumulatedMs) if it
  // had a live period, else null.
  const raw = c as Record<string, unknown>;
  let periodStartActiveMs: number | null;
  if (raw.periodStartActiveMs !== undefined) {
    periodStartActiveMs = raw.periodStartActiveMs as number | null;
  } else {
    const hadLivePeriod = raw.periodStartAt != null && c.status !== 'stopped';
    periodStartActiveMs = hadLivePeriod ? c.accumulatedMs : null;
  }

  return {
    id: c.id,
    name: c.name,
    status: c.status,
    skills: c.skills,
    totalImps: c.totalImps,
    startedAt: c.startedAt,
    accumulatedMs: c.accumulatedMs,
    lastResumedAt,
    periodStartActiveMs,
    impsInCurrentPeriod: c.impsInCurrentPeriod,
    periodSkills: c.periodSkills ?? {},
    recentPeriods: c.recentPeriods ?? [],
    recentPeriodSkills: c.recentPeriodSkills ?? [],
    recentPeriodEnds: c.recentPeriodEnds ?? [],
    recentPeriodMinutes: c.recentPeriodMinutes,
    otherPeriods: c.otherPeriods,
    otherPeriodSkills: c.otherPeriodSkills,
    otherPeriodEnds: c.otherPeriodEnds,
    cleared: c.cleared,
    notePeriods: c.notePeriods === true,
    autoPaused: c.autoPaused === true,
    archived: c.archived ?? false,
    order: c.order,
  };
}

/** A period of a counter with notes on has ended, with this many improves */
export type CounterPeriodEnd = (counter: ImproveCounter, imps: number, activeMs: number) => void;

export type CounterAutoToggle = (names: string[], action: 'paused' | 'resumed') => void;

export interface SkillTally {
  skill: string;
  count: number;
}

export interface PeriodProgress {
  /** Improves counted in the current period window. */
  imps: number;
  /** Active ms elapsed in the current window (clamped to periodMs). */
  elapsedMs: number;
  /** Total length of a period window in ms. */
  periodMs: number;
  /** Ms remaining before the window rolls over. */
  remainingMs: number;
  /** Whether the counter is running (a live window exists). */
  active: boolean;
}

/**
 * @param loggedIn Whether a character is logged in. Running counters pause
 *   themselves when this goes false (a disconnect) and resume when it comes
 *   back, so time spent offline is never counted.
 * @param onAutoToggle Called with the names of counters paused/resumed by a
 *   login state change, for a terminal notice.
 * @param onPeriodEnd Called when a period of a counter with `notePeriods` ends.
 */
export function useImproveCounters(
  activeCharacter: string | null,
  loggedIn: boolean,
  onAutoToggle?: CounterAutoToggle,
  onPeriodEnd?: CounterPeriodEnd
) {
  const dataStore = useDataStore();
  const [counters, showCounters] = useState<ImproveCounter[]>([]);
  const [activeCounterId, showActiveCounterId] = useState<string | null>(null);
  // What they are now, before anything is drawn: "/counter start" in the next
  // line of a button must see what "/counter clear" just did
  const countersRef = useRef(counters);
  const activeCounterIdRef = useRef(activeCounterId);
  const setCounters = useCallback((to: SetStateAction<ImproveCounter[]>) => {
    countersRef.current = typeof to === 'function' ? to(countersRef.current) : to;
    showCounters(countersRef.current);
  }, []);
  const setActiveCounterId = useCallback((to: SetStateAction<string | null>) => {
    activeCounterIdRef.current = typeof to === 'function' ? to(activeCounterIdRef.current) : to;
    showActiveCounterId(activeCounterIdRef.current);
  }, []);
  const [periodLengthMinutes, setPeriodLengthMinutesState] = useState(10);
  /** True once the active character's counters have finished loading. */
  const loaded = useRef(false);
  /** Character key the in-memory counters belong to. */
  const loadedCharRef = useRef<string | null>(null);
  const lastImproveRef = useRef<{ skill: string } | null>(null);
  /** What came in while the counters were loading */
  const heldRef = useRef<SkillMatchResult[]>([]);
  const dataStoreRef = useRef(dataStore);
  dataStoreRef.current = dataStore;
  const loggedInRef = useRef(loggedIn);
  loggedInRef.current = loggedIn;
  const onAutoToggleRef = useRef(onAutoToggle);
  onAutoToggleRef.current = onAutoToggle;
  const onPeriodEndRef = useRef(onPeriodEnd);
  onPeriodEndRef.current = onPeriodEnd;

  const charKey = activeCharacter ? activeCharacter.toLowerCase() : null;

  // Save helper — counters are scoped to a character
  const saveCounters = useCallback(
    async (char: string, data: ImproveCounter[], activeId: string | null) => {
      try {
        const ds = dataStoreRef.current;
        await ds.set(COUNTERS_FILE, countersKey(char), data);
        await ds.set(COUNTERS_FILE, activeIdKey(char), activeId);
        await ds.save(COUNTERS_FILE);
      } catch (e) {
        console.error('Failed to save counter data:', e);
      }
    },
    []
  );

  // Period length is a preference, not per-character — load it once
  useEffect(() => {
    if (!dataStore.ready) return;
    const ds = dataStoreRef.current; // via the ref: a data-dir switch does not reload
    (async () => {
      try {
        const savedPeriod = await ds.get<number>(SETTINGS_FILE, 'counterPeriodLength');
        if (savedPeriod != null) setPeriodLengthMinutesState(savedPeriod);
      } catch (e) {
        console.error('Failed to load counter period length:', e);
      }
    })();
  }, [dataStore.ready]);

  // Load the active character's counters, swapping sets when the character changes
  useEffect(() => {
    if (!dataStore.ready) return;
    const ds = dataStoreRef.current;

    // Freeze and flush the outgoing character's counters before swapping, so
    // time accrued since the last periodic save isn't lost. A running counter
    // keeps its status but its clock is re-based on load, so the stretch spent
    // playing the other character is never credited.
    const outgoing = loadedCharRef.current;
    if (outgoing && outgoing !== charKey && loaded.current) {
      const now = Date.now();
      const flushed = countersRef.current.map((c) =>
        c.status === 'running' && c.lastResumedAt
          ? {
              ...c,
              accumulatedMs: c.accumulatedMs + awakeMs(c.lastResumedAt, now),
              lastResumedAt: now,
            }
          : c
      );
      void saveCounters(outgoing, flushed, activeCounterIdRef.current);
    }

    loaded.current = false;
    loadedCharRef.current = charKey;
    heldRef.current = [];

    if (!charKey) {
      setCounters([]);
      setActiveCounterId(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        let savedCounters = await ds.get<ImproveCounter[]>(COUNTERS_FILE, countersKey(charKey));
        let savedActiveId = await ds.get<string | null>(COUNTERS_FILE, activeIdKey(charKey));

        // Counters used to be shared across characters. The first character to
        // load after upgrading adopts them (that's whoever was last played);
        // the originals are kept under a backup key just in case.
        if (savedCounters == null) {
          const legacy = await ds.get<ImproveCounter[]>(COUNTERS_FILE, LEGACY_COUNTERS_KEY);
          if (legacy && legacy.length > 0) {
            savedCounters = legacy;
            savedActiveId = await ds.get<string | null>(COUNTERS_FILE, LEGACY_ACTIVE_KEY);
            await ds.set(COUNTERS_FILE, LEGACY_BACKUP_KEY, legacy);
            await ds.set(COUNTERS_FILE, countersKey(charKey), legacy);
            await ds.set(COUNTERS_FILE, activeIdKey(charKey), savedActiveId ?? null);
            await ds.delete(COUNTERS_FILE, LEGACY_COUNTERS_KEY);
            await ds.delete(COUNTERS_FILE, LEGACY_ACTIVE_KEY);
            await ds.save(COUNTERS_FILE);
          }
        }

        if (cancelled) return;

        const now = Date.now();
        // Migrate old format + settle running counters. The period window is
        // active-time based, so the offline gap counts as neither active time
        // nor period progress. A counter that was running (or that a
        // disconnect paused) resumes from now if a character is logged in;
        // otherwise it waits, auto-paused, for the next login.
        const resumed = (savedCounters ?? []).map((raw) => {
          const c = migrateCounter(raw as ImproveCounter & Record<string, unknown>);
          const wasRunning = c.status === 'running' && c.lastResumedAt != null;
          const heldByDisconnect = c.status === 'paused' && c.autoPaused === true;
          if (!wasRunning && !heldByDisconnect) return c;
          if (loggedInRef.current) {
            return {
              ...c,
              status: 'running' as CounterStatus,
              lastResumedAt: now,
              autoPaused: false,
            };
          }
          return { ...c, status: 'paused' as CounterStatus, lastResumedAt: null, autoPaused: true };
        });

        setCounters(resumed);
        const shown = resumed.find((c) => c.id === savedActiveId && !c.archived);
        setActiveCounterId(shown?.id ?? resumed.find((c) => !c.archived)?.id ?? null);
      } catch (e) {
        console.error('Failed to load counter data:', e);
        if (!cancelled) {
          setCounters([]);
          setActiveCounterId(null);
        }
      }
      if (cancelled) return;
      loaded.current = true;
      for (const match of heldRef.current.splice(0)) matchRef.current(match);
    })();

    return () => {
      cancelled = true;
    };
  }, [dataStore.ready, charKey, saveCounters, setCounters, setActiveCounterId]);

  // Disconnect pauses every running counter; the next login resumes the ones
  // the disconnect paused (never one you paused yourself). Only a change in
  // login state does this, so starting a counter by hand while offline is
  // still allowed.
  const prevLoggedInRef = useRef(loggedIn);
  useEffect(() => {
    const was = prevLoggedInRef.current;
    prevLoggedInRef.current = loggedIn;
    if (was === loggedIn || !loaded.current) return;

    const now = Date.now();
    const names: string[] = [];
    const next = countersRef.current.map((c) => {
      if (!loggedIn) {
        if (c.status !== 'running') return c;
        names.push(c.name);
        const elapsed = c.lastResumedAt ? awakeMs(c.lastResumedAt, now) : 0;
        return {
          ...c,
          status: 'paused' as CounterStatus,
          accumulatedMs: c.accumulatedMs + elapsed,
          lastResumedAt: null,
          autoPaused: true,
        };
      }
      if (c.status !== 'paused' || !c.autoPaused) return c;
      names.push(c.name);
      return { ...c, status: 'running' as CounterStatus, lastResumedAt: now, autoPaused: false };
    });
    if (names.length === 0) return;
    setCounters(next);
    onAutoToggleRef.current?.(names, loggedIn ? 'resumed' : 'paused');
  }, [loggedIn, setCounters]);

  // Persist on change
  useEffect(() => {
    if (!loaded.current) return;
    const char = loadedCharRef.current;
    if (!char) return;
    saveCounters(char, counters, activeCounterId);
  }, [counters, activeCounterId, saveCounters]);

  // Tell of ended periods. Here and not where they are closed: React may run a
  // state update twice
  const beforeRef = useRef(counters);
  useEffect(() => {
    const before = beforeRef.current;
    beforeRef.current = counters;
    if (before === counters) return;
    for (const c of counters) {
      if (!c.notePeriods) continue;
      const imps = endedPeriod(
        before.find((b) => b.id === c.id),
        c
      );
      if (imps !== null) onPeriodEndRef.current?.(c, imps, activeElapsed(c, Date.now()));
    }
  }, [counters]);

  // Derive a stable boolean for whether any counter is running
  const hasRunning = counters.some((c) => c.status === 'running');

  // Heartbeat: detects suspension gaps and rolls the period window over. The
  // panel ticks its own live readouts (useSecondTick), so a beat that changes
  // nothing re-renders nothing.
  // If the interval fires much later than expected (machine slept, tab was
  // throttled), the missed span is treated as inactive: we credit only the
  // awake time up to the last beat and resume timing from now, so the gap is
  // never counted.
  const lastBeatRef = useRef(0);
  useEffect(() => {
    if (!hasRunning) return;
    lastBeatRef.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const gap = now - lastBeatRef.current;
      lastBeatRef.current = now;
      const suspended = gap > SUSPEND_GAP_MS;
      const lastBeat = now - gap;
      setCounters((prev) => {
        let changed = false;
        const next = prev.map((c) => {
          if (c.status !== 'running' || !c.lastResumedAt) return c;
          let updated = c;
          // Suspension gap (sleep/throttle): credit only awake time up to the
          // last beat, then resume timing from now so the gap isn't counted.
          if (suspended) {
            updated = {
              ...updated,
              accumulatedMs: updated.accumulatedMs + Math.max(0, lastBeat - c.lastResumedAt),
              lastResumedAt: now,
            };
            changed = true;
          }
          // Timer-driven period rollover so the live "this period" readout and
          // countdown stay honest even when no improves are arriving (the
          // per-improve handler also rolls, but only when an improve lands).
          // Measured in active time, so a paused/slept stretch never rolls it.
          const rolled = rollPeriod(updated, activeElapsed(updated, now), periodLengthMinutes);
          if (rolled !== updated) changed = true;
          return rolled;
        });
        // Return the same reference when nothing changed so the periodic-save
        // effect doesn't fire every heartbeat.
        return changed ? next : prev;
      });
    }, HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [hasRunning, periodLengthMinutes, setCounters]);

  // Periodic save for running counters — flush elapsed into accumulatedMs
  useEffect(() => {
    if (!hasRunning || !loaded.current) return;
    const id = setInterval(() => {
      setCounters((prev) => {
        const now = Date.now();
        return prev.map((c) => {
          if (c.status !== 'running' || !c.lastResumedAt) return c;
          return {
            ...c,
            accumulatedMs: c.accumulatedMs + awakeMs(c.lastResumedAt, now),
            lastResumedAt: now,
          };
        });
      });
    }, SAVE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [hasRunning, setCounters]);

  // --- CRUD ---
  const createCounter = useCallback(
    (name: string): string => {
      const counter = makeCounter(name);
      setCounters((prev) => [...prev, { ...counter, order: lastOrder(prev) }]);
      setActiveCounterId(counter.id);
      return counter.id;
    },
    [setActiveCounterId, setCounters]
  );

  const deleteCounter = useCallback(
    (id: string) => {
      setCounters((prev) => {
        const next = prev.filter((c) => c.id !== id);
        return next;
      });
      setActiveCounterId((prevActive) =>
        prevActive === id ? counterAfter(counters, id) : prevActive
      );
    },
    [counters, setActiveCounterId, setCounters]
  );

  const renameCounter = useCallback(
    (id: string, name: string) => {
      setCounters((prev) => prev.map((c) => (c.id === id ? { ...c, name } : c)));
    },
    [setCounters]
  );

  // --- Controls ---
  const startCounter = useCallback(
    (id: string) => {
      const now = Date.now();
      setCounters((prev) =>
        prev.map((c) => {
          if (c.id !== id) return c;
          return {
            ...c,
            status: 'running' as CounterStatus,
            autoPaused: false,
            startedAt: c.startedAt ?? new Date(now).toISOString(),
            lastResumedAt: now,
            // Start a period at the current active mark if one isn't already
            // open (a stopped counter keeps its window so it resumes in place).
            periodStartActiveMs: c.periodStartActiveMs ?? c.accumulatedMs,
          };
        })
      );
    },
    [setCounters]
  );

  const pauseCounter = useCallback(
    (id: string) => {
      const now = Date.now();
      setCounters((prev) =>
        prev.map((c) => {
          if (c.id !== id || c.status !== 'running') return c;
          const elapsed = c.lastResumedAt ? awakeMs(c.lastResumedAt, now) : 0;
          return {
            ...c,
            status: 'paused' as CounterStatus,
            autoPaused: false,
            accumulatedMs: c.accumulatedMs + elapsed,
            lastResumedAt: null,
          };
        })
      );
    },
    [setCounters]
  );

  const resumeCounter = useCallback(
    (id: string) => {
      const now = Date.now();
      setCounters((prev) =>
        prev.map((c) => {
          if (c.id !== id || c.status !== 'paused') return c;
          return {
            ...c,
            status: 'running' as CounterStatus,
            lastResumedAt: now,
            autoPaused: false,
          };
        })
      );
    },
    [setCounters]
  );

  const stopCounter = useCallback(
    (id: string) => {
      const now = Date.now();
      setCounters((prev) =>
        prev.map((c) => {
          if (c.id !== id) return c;
          if (c.status === 'stopped') return c;
          const elapsed =
            c.status === 'running' && c.lastResumedAt ? awakeMs(c.lastResumedAt, now) : 0;
          return {
            ...c,
            status: 'stopped' as CounterStatus,
            autoPaused: false,
            accumulatedMs: c.accumulatedMs + elapsed,
            lastResumedAt: null,
          };
        })
      );
    },
    [setCounters]
  );

  const clearCounter = useCallback(
    (id: string) => {
      const now = Date.now();
      setCounters((prev) =>
        prev.map((c) => (c.id === id ? clearCounts(c, activeElapsed(c, now)) : c))
      );
    },
    [setCounters]
  );

  const undoClearCounter = useCallback(
    (id: string) => {
      const now = Date.now();
      const online = loggedInRef.current;
      setCounters((prev) => prev.map((c) => (c.id === id ? undoClear(c, now, online) : c)));
    },
    [setCounters]
  );

  const setSkillCount = useCallback(
    (id: string, skill: string, count: number) => {
      setCounters((prev) => prev.map((c) => (c.id === id ? withCount(c, skill, count) : c)));
    },
    [setCounters]
  );

  const setNotePeriods = useCallback(
    (id: string, on: boolean) => {
      setCounters((prev) => prev.map((c) => (c.id === id ? { ...c, notePeriods: on } : c)));
    },
    [setCounters]
  );

  const archiveCounter = useCallback(
    (id: string) => {
      // Stop if running/paused before archiving
      const now = Date.now();
      setCounters((prev) =>
        prev.map((c) => {
          if (c.id !== id) return c;
          const elapsed =
            c.status === 'running' && c.lastResumedAt ? awakeMs(c.lastResumedAt, now) : 0;
          return {
            ...c,
            archived: true,
            status: 'stopped' as CounterStatus,
            accumulatedMs: c.accumulatedMs + elapsed,
            lastResumedAt: null,
          };
        })
      );
      // Switch active to another non-archived counter if needed
      setActiveCounterId((prevActive) =>
        prevActive === id ? counterAfter(counters, id) : prevActive
      );
    },
    [counters, setActiveCounterId, setCounters]
  );

  const unarchiveCounter = useCallback(
    (id: string) => {
      setCounters((prev) =>
        prev.map((c) => (c.id === id ? { ...c, archived: false, order: lastOrder(prev) } : c))
      );
      setActiveCounterId(id);
    },
    [setActiveCounterId, setCounters]
  );

  const reorderCounters = useCallback(
    (ids: string[]) => {
      setCounters((prev) =>
        prev.map((c) => {
          const idx = ids.indexOf(c.id);
          return idx >= 0 ? { ...c, order: idx } : c;
        })
      );
    },
    [setCounters]
  );

  // --- Match handler (called from App.tsx onOutputChunk) ---
  const handleCounterMatch = useCallback(
    (match: SkillMatchResult) => {
      if (match.type === 'shown-skill') return;
      if (!loaded.current && loadedCharRef.current) {
        heldRef.current.push(match);
        return;
      }

      if (match.type === 'self-improve' || match.type === 'pet-improve') {
        const skill = match.skill;
        lastImproveRef.current = { skill };

        setCounters((prev) => {
          const now = Date.now();
          return prev.map((c) => {
            if (c.status !== 'running') return c;

            // Roll the period window if the active-time elapsed since it began
            // has passed a full period (fallback to the heartbeat's rollover).
            const active = activeElapsed(c, now);
            const open =
              c.periodStartActiveMs == null
                ? { ...c, periodStartActiveMs: active, impsInCurrentPeriod: 0, periodSkills: {} }
                : rollPeriod(c, active, periodLengthMinutes);

            return {
              ...open,
              skills: { ...c.skills, [skill]: (c.skills[skill] ?? 0) + 1 },
              totalImps: c.totalImps + 1,
              impsInCurrentPeriod: open.impsInCurrentPeriod + 1,
              periodSkills: {
                ...open.periodSkills,
                [skill]: (open.periodSkills?.[skill] ?? 0) + 1,
              },
            };
          });
        });
      } else if (match.type === 'mistake') {
        const last = lastImproveRef.current;
        if (!last) return;
        lastImproveRef.current = null;

        setCounters((prev) =>
          prev.map((c) => {
            if (c.status !== 'running') return c;
            const skillCount = c.skills[last.skill];
            if (!skillCount) return c;
            const newSkills = { ...c.skills };
            const newCount = Math.max(0, skillCount - 1);
            if (newCount === 0) {
              delete newSkills[last.skill];
            } else {
              newSkills[last.skill] = newCount;
            }
            return {
              ...c,
              skills: newSkills,
              totalImps: Math.max(0, c.totalImps - 1),
              // (It can have come in the period before)
              ...((c.periodSkills?.[last.skill] ?? 0) > 0 && {
                impsInCurrentPeriod: Math.max(0, c.impsInCurrentPeriod - 1),
                periodSkills: {
                  ...c.periodSkills,
                  [last.skill]: c.periodSkills![last.skill] - 1,
                },
              }),
            };
          })
        );
      }
    },
    [periodLengthMinutes, setCounters]
  );

  const matchRef = useRef(handleCounterMatch);
  matchRef.current = handleCounterMatch;

  // --- Computed helpers ---
  const getElapsedMs = useCallback((counter: ImproveCounter): number => {
    return activeElapsed(counter, Date.now());
  }, []);

  const getPerMinuteRate = useCallback(
    (counter: ImproveCounter): number => {
      const elapsed = getElapsedMs(counter);
      if (elapsed <= 0) return 0;
      return counter.totalImps / (elapsed / 60_000);
    },
    [getElapsedMs]
  );

  const getPerPeriodRate = useCallback(
    (counter: ImproveCounter): number => {
      const elapsed = getElapsedMs(counter);
      if (elapsed <= 0) return 0;
      return counter.totalImps / (elapsed / (periodLengthMinutes * 60_000));
    },
    [getElapsedMs, periodLengthMinutes]
  );

  const getPerHourRate = useCallback(
    (counter: ImproveCounter): number => {
      const elapsed = getElapsedMs(counter);
      if (elapsed <= 0) return 0;
      return counter.totalImps / (elapsed / 3_600_000);
    },
    [getElapsedMs]
  );

  const getPeriodProgress = useCallback(
    (counter: ImproveCounter): PeriodProgress => {
      const periodMs = periodLengthMinutes * 60_000;
      // No live window when stopped (or never started). Paused counters keep a
      // live window so the readout stays visible and frozen.
      if (counter.status === 'stopped' || counter.periodStartActiveMs == null) {
        return {
          imps: counter.impsInCurrentPeriod,
          elapsedMs: 0,
          periodMs,
          remainingMs: periodMs,
          active: false,
        };
      }
      const elapsedMs = Math.min(
        Math.max(0, activeElapsed(counter, Date.now()) - counter.periodStartActiveMs),
        periodMs
      );
      return {
        imps: counter.impsInCurrentPeriod,
        elapsedMs,
        periodMs,
        remainingMs: periodMs - elapsedMs,
        active: true,
      };
    },
    [periodLengthMinutes]
  );

  const getSkillsSorted = useCallback((counter: ImproveCounter): SkillTally[] => {
    return Object.entries(counter.skills)
      .map(([skill, count]) => ({ skill, count }))
      .sort((a, b) => b.count - a.count);
  }, []);

  const getSkillPeriodRate = useCallback(
    (counter: ImproveCounter, skill: string): number => {
      const elapsed = getElapsedMs(counter);
      if (elapsed <= 0) return 0;
      const count = counter.skills[skill] ?? 0;
      return count / (elapsed / (periodLengthMinutes * 60_000));
    },
    [getElapsedMs, periodLengthMinutes]
  );

  const setPeriodLength = useCallback(
    async (minutes: number) => {
      const clamped = Math.max(1, Math.min(60, minutes));
      const now = Date.now();
      setPeriodLengthMinutesState(clamped);
      setCounters((prev) => {
        const next = prev.map((c) => withPeriodLength(c, activeElapsed(c, now), clamped));
        return next.some((c, i) => c !== prev[i]) ? next : prev;
      });
      try {
        const ds = dataStoreRef.current;
        await ds.set(SETTINGS_FILE, 'counterPeriodLength', clamped);
        await ds.save(SETTINGS_FILE);
      } catch (e) {
        console.error('Failed to save counter period length:', e);
      }
    },
    [setCounters]
  );

  /** As they are now, though not drawn yet */
  const newest = useCallback(
    () => ({ counters: countersRef.current, activeCounterId: activeCounterIdRef.current }),
    []
  );

  return useMemo(
    () => ({
      counters,
      newest,
      activeCounterId,
      periodLengthMinutes,
      setActiveCounterId,
      createCounter,
      deleteCounter,
      renameCounter,
      startCounter,
      pauseCounter,
      resumeCounter,
      stopCounter,
      clearCounter,
      undoClearCounter,
      setSkillCount,
      setNotePeriods,
      archiveCounter,
      unarchiveCounter,
      reorderCounters,
      handleCounterMatch,
      setPeriodLength,
      getElapsedMs,
      getPerMinuteRate,
      getPerPeriodRate,
      getPerHourRate,
      getPeriodProgress,
      getSkillsSorted,
      getSkillPeriodRate,
    }),
    [
      counters,
      newest,
      activeCounterId,
      periodLengthMinutes,
      setActiveCounterId,
      createCounter,
      deleteCounter,
      renameCounter,
      startCounter,
      pauseCounter,
      resumeCounter,
      stopCounter,
      clearCounter,
      undoClearCounter,
      setSkillCount,
      setNotePeriods,
      archiveCounter,
      unarchiveCounter,
      reorderCounters,
      handleCounterMatch,
      setPeriodLength,
      getElapsedMs,
      getPerMinuteRate,
      getPerPeriodRate,
      getPerHourRate,
      getPeriodProgress,
      getSkillsSorted,
      getSkillPeriodRate,
    ]
  );
}
