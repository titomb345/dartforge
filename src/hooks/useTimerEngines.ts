import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useLatestRef } from './useLatestRef';
import type { Timer } from '../types/timer';
import type { TimerState } from '../contexts/TimerContext';
import type { OutputFilter } from '../lib/outputFilter';
import type { BackgroundChecks } from '../lib/backgroundChecks';
import type { CommandRunner } from '../lib/commandUtils';
import { executeCommands } from '../lib/commandUtils';
import { runScript, timerWords } from '../lib/scriptEngine';
import { automationRuns } from '../lib/automationRuns';
import { switched } from '../lib/automationItems';
import { DEFAULT_BABEL_PHRASES } from '../lib/babelPhrases';

/** Shared hook for the recurring guard → setInterval → cleanup pattern. */
function usePollingTimer(active: boolean, intervalMs: number, onTick: () => void): number | null {
  const onTickRef = useLatestRef(onTick);
  const [nextAt, setNextAt] = useState<number | null>(null);
  useEffect(() => {
    if (!active) {
      setNextAt(null);
      return;
    }
    setNextAt(Date.now() + intervalMs);
    const id = setInterval(() => {
      onTickRef.current();
      setNextAt(Date.now() + intervalMs);
    }, intervalMs);
    return () => {
      clearInterval(id);
      setNextAt(null);
    };
  }, [active, intervalMs, onTickRef]);
  return nextAt;
}

/** The longest a browser timer can wait; anything longer goes off at once */
const MAX_INTERVAL_MS = 2 ** 31 - 1;

/** From a line that tells of a spell on the stats to the check. Several spells
 *  in a row are one check (ms) */
const STATS_SOON_MS = 1000;

export interface ActiveTimerBadge {
  id: string;
  name: string;
  nextAt: number;
}

interface TimerEnginesDeps {
  connected: boolean;
  loggedIn: boolean;
  antiIdleEnabled: boolean;
  antiIdleCommand: string;
  antiIdleMinutes: number;
  alignmentTrackingEnabled: boolean;
  alignmentTrackingMinutes: number;
  whoAutoRefreshEnabled: boolean;
  whoRefreshMinutes: number;
  equipAutoRefreshEnabled: boolean;
  equipRefreshMinutes: number;
  statsCheckEnabled: boolean;
  statsCheckMinutes: number;
  babelEnabled: boolean;
  babelLanguage: string;
  babelIntervalSeconds: number;
  /** What it says, one at random; none: the built-in lines */
  babelPhrases: string[];
  /** Commands are held back until an action ends */
  blocked: () => boolean;
  mergedTimers: Timer[];
  timerState: TimerState;
  sendCommandRef: React.RefObject<((cmd: string) => Promise<void>) | null>;
  writeToTermRef: React.RefObject<(text: string) => void>;
  outputFilterRef: React.RefObject<OutputFilter | null>;
  backgroundChecksRef: React.RefObject<BackgroundChecks>;
  activeCharacterRef: React.RefObject<string | null>;
  triggerRunnerRef: React.RefObject<CommandRunner>;
  globalScriptRef: React.RefObject<string>;
}

export function useTimerEngines({
  connected,
  loggedIn,
  antiIdleEnabled,
  antiIdleCommand,
  antiIdleMinutes,
  alignmentTrackingEnabled,
  alignmentTrackingMinutes,
  whoAutoRefreshEnabled,
  whoRefreshMinutes,
  equipAutoRefreshEnabled,
  equipRefreshMinutes,
  statsCheckEnabled,
  statsCheckMinutes,
  babelEnabled,
  babelLanguage,
  babelIntervalSeconds,
  babelPhrases,
  blocked,
  mergedTimers,
  timerState,
  sendCommandRef,
  writeToTermRef,
  outputFilterRef,
  backgroundChecksRef,
  activeCharacterRef,
  triggerRunnerRef,
  globalScriptRef,
}: TimerEnginesDeps) {
  // Anti-idle timer — sends command at interval when connected + logged in + enabled
  const antiIdleEnabledRef = useLatestRef(antiIdleEnabled);
  const antiIdleCommandRef = useLatestRef(antiIdleCommand);

  const antiIdleNextAt = usePollingTimer(
    connected && loggedIn && antiIdleEnabled,
    antiIdleMinutes * 60_000,
    () => {
      const cmd = antiIdleCommandRef.current;
      if (sendCommandRef.current && antiIdleEnabledRef.current) {
        writeToTermRef.current?.(`\x1b[90m[anti-idle: ${cmd}]\x1b[0m\r\n`);
        sendCommandRef.current(cmd);
      }
    }
  );

  // Alignment tracking timer — polls "show alignment" at interval when enabled,
  // gagged via OutputFilter
  const alignmentTrackingEnabledRef = useLatestRef(alignmentTrackingEnabled);

  const alignmentNextAt = usePollingTimer(
    connected && loggedIn && alignmentTrackingEnabled,
    alignmentTrackingMinutes * 60_000,
    () => {
      backgroundChecksRef.current.request('show alignment', () => {
        if (!sendCommandRef.current || !alignmentTrackingEnabledRef.current) return;
        outputFilterRef.current?.startAlignmentSync();
        sendCommandRef.current('show alignment');
      });
    }
  );

  // Shared who refresh: gag output via sync, then send `who`
  const refreshWho = useCallback(() => {
    backgroundChecksRef.current.request('who', () => {
      if (!sendCommandRef.current || !outputFilterRef.current) return;
      outputFilterRef.current.startWhoSync();
      sendCommandRef.current('who');
    });
  }, [backgroundChecksRef, outputFilterRef, sendCommandRef]);

  // Who list auto-refresh — sends `who` at interval, gagged via OutputFilter
  const whoNextAt = usePollingTimer(
    connected && loggedIn && whoAutoRefreshEnabled,
    whoRefreshMinutes * 60_000,
    refreshWho
  );

  // Shared held-equipment refresh: gag output via sync, then send `equip held`.
  // Used by the Body panel's re-sync button AND the background timer, so
  // manual re-syncs are just as silent as automatic ones.
  // (Asked for a moment after the hands changed: by then the player may have
  // quit, and a login prompt would take it for a name)
  const loggedInRef = useLatestRef(loggedIn);
  const refreshEquip = useCallback(() => {
    if (!loggedInRef.current) return;
    backgroundChecksRef.current.request('equip held', () => {
      if (!sendCommandRef.current || !outputFilterRef.current) return;
      outputFilterRef.current.startEquipSync();
      sendCommandRef.current('equip held');
    });
  }, [loggedInRef, backgroundChecksRef, outputFilterRef, sendCommandRef]);

  // Held-equipment auto-refresh — keeps the Body panel's hands verified
  const equipNextAt = usePollingTimer(
    connected && loggedIn && equipAutoRefreshEnabled,
    equipRefreshMinutes * 60_000,
    refreshEquip
  );

  // Stats, for the Body panel: now and then, and soon after the game says that
  // a spell on them began or ended (`statsSoon`). Quiet, like the button there.
  const refreshStats = useCallback(() => {
    if (!loggedInRef.current) return;
    backgroundChecksRef.current.request('show stats', () => {
      if (!sendCommandRef.current || !outputFilterRef.current) return;
      outputFilterRef.current.startStatsSync();
      sendCommandRef.current('show stats');
    });
  }, [loggedInRef, backgroundChecksRef, outputFilterRef, sendCommandRef]);

  const statsNextAt = usePollingTimer(
    connected && loggedIn && statsCheckEnabled,
    statsCheckMinutes * 60_000,
    refreshStats
  );

  const statsCheckEnabledRef = useLatestRef(statsCheckEnabled);
  const statsSoonRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statsSoon = useCallback(() => {
    if (!statsCheckEnabledRef.current) return;
    if (statsSoonRef.current) clearTimeout(statsSoonRef.current);
    statsSoonRef.current = setTimeout(refreshStats, STATS_SOON_MS);
  }, [statsCheckEnabledRef, refreshStats]);
  useEffect(
    () => () => {
      if (statsSoonRef.current) clearTimeout(statsSoonRef.current);
    },
    []
  );

  // Babel language trainer — sends a random phrase in a target language at interval
  const babelEnabledRef = useLatestRef(babelEnabled);
  const babelLanguageRef = useLatestRef(babelLanguage);
  const babelPhrasesRef = useLatestRef(babelPhrases);
  const blockedRef = useLatestRef(blocked);
  const [babelNextAt, setBabelNextAt] = useState<number | null>(null);

  useEffect(() => {
    if (!connected || !loggedIn || !babelEnabled || !babelLanguage) {
      setBabelNextAt(null);
      return;
    }
    const fire = () => {
      const custom = babelPhrasesRef.current;
      const phrases = custom.length > 0 ? custom : DEFAULT_BABEL_PHRASES;
      const lang = babelLanguageRef.current;
      // (While commands are held back, lines would pile up and all be said at once)
      if (sendCommandRef.current && babelEnabledRef.current && lang && !blockedRef.current()) {
        const phrase = phrases[Math.floor(Math.random() * phrases.length)];
        writeToTermRef.current?.(`\x1b[90m[babel: ${lang}] ${phrase}\x1b[0m\r\n`);
        sendCommandRef.current(`say (lang=${lang}) ${phrase}`);
      }
    };
    // Fire immediately on start
    fire();
    const ms = babelIntervalSeconds * 1000;
    setBabelNextAt(Date.now() + ms);
    const id = setInterval(() => {
      fire();
      setBabelNextAt(Date.now() + ms);
    }, ms);
    return () => {
      clearInterval(id);
      setBabelNextAt(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- babelPhrasesRef used inside callback; no restart needed on phrase edits
  }, [connected, loggedIn, babelEnabled, babelLanguage, babelIntervalSeconds]);

  // Custom timer engine — manages per-timer setIntervals, only fires when connected + logged in.
  // Reconciles incrementally: toggling, editing, adding, or deleting one timer must not restart
  // the countdowns of the others. Only timers that were added, removed, or had their interval
  // changed are touched; every other running timer keeps ticking undisturbed.
  const timerIntervalsRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  // id -> interval (ms) the running setInterval was created with, so we can detect interval changes
  const timerIntervalMsRef = useRef<Map<string, number>>(new Map());
  const clearTimerIntervals = useCallback(() => {
    for (const id of timerIntervalsRef.current.values()) clearInterval(id);
    timerIntervalsRef.current.clear();
    timerIntervalMsRef.current.clear();
  }, []);
  const mergedTimersRef = useLatestRef(mergedTimers);
  const [timerNextFires, setTimerNextFires] = useState<Record<string, number>>({});

  useEffect(() => {
    // Not connected / not logged in: everything stops.
    if (!connected || !loggedIn) {
      clearTimerIntervals();
      setTimerNextFires((prev) => (Object.keys(prev).length ? {} : prev));
      return;
    }

    const desired = new Map<string, Timer>();
    for (const t of mergedTimers) {
      if (t.enabled) desired.set(t.id, t);
    }

    const running = timerIntervalsRef.current;
    const runningMs = timerIntervalMsRef.current;
    const removedIds: string[] = [];
    const addedFires: Record<string, number> = {};

    // Stop timers that are no longer enabled, were deleted, or whose interval changed.
    // (Interval changes are re-added below with a fresh countdown, which is the desired behavior.)
    for (const [id, handle] of running) {
      const want = desired.get(id);
      const newMs = want ? Math.min(want.intervalSeconds * 1000, MAX_INTERVAL_MS) : undefined;
      if (!want || newMs !== runningMs.get(id)) {
        clearInterval(handle);
        running.delete(id);
        runningMs.delete(id);
        removedIds.push(id);
      }
    }

    // Start timers that should be running but aren't (newly added, re-enabled, or interval-changed).
    // Timers already running with an unchanged interval are left alone — their countdown continues.
    for (const [id, timer] of desired) {
      if (running.has(id)) continue;
      const ms = Math.min(timer.intervalSeconds * 1000, MAX_INTERVAL_MS);

      const intervalId = setInterval(() => {
        if (!sendCommandRef.current) return;
        // Read the timer fresh so body/bodyMode edits take effect without restarting the countdown.
        const current = mergedTimersRef.current.find((t) => t.id === id);
        if (!current || !current.enabled) return;

        setTimerNextFires((prev) => ({ ...prev, [id]: Date.now() + ms }));
        if (automationRuns.paused) return;
        automationRuns.went('timer', id);
        const runner = automationRuns.stoppable(triggerRunnerRef.current);
        const work =
          current.bodyMode === 'script'
            ? runScript(
                { kind: 'timer', id, name: current.name },
                current.body,
                timerWords(activeCharacterRef.current),
                runner,
                globalScriptRef.current
              )
            : executeCommands(runner.expand(current.body), runner);
        work.catch(() => {});
      }, ms);

      running.set(id, intervalId);
      runningMs.set(id, ms);
      addedFires[id] = Date.now() + ms;
    }

    // Apply next-fire changes without disturbing the timers that kept running.
    if (removedIds.length || Object.keys(addedFires).length) {
      setTimerNextFires((prev) => {
        const next = { ...prev };
        for (const id of removedIds) delete next[id];
        Object.assign(next, addedFires);
        return next;
      });
    }
    // The refs listed below never change identity: they don't re-run this
  }, [
    connected,
    loggedIn,
    mergedTimers,
    clearTimerIntervals,
    sendCommandRef,
    mergedTimersRef,
    activeCharacterRef,
    triggerRunnerRef,
    globalScriptRef,
  ]);

  // Tear everything down on unmount (the reconcile effect intentionally has no per-run cleanup).
  useEffect(() => clearTimerIntervals, [clearTimerIntervals]);

  // Active timer badges for CommandInput (sorted by soonest-to-fire first)
  const activeTimerBadges = useMemo(
    () =>
      mergedTimers
        .filter((t) => t.enabled && timerNextFires[t.id] && t.showInStatusBar !== false)
        .map((t) => ({ id: t.id, name: t.name, nextAt: timerNextFires[t.id] }))
        .sort((a, b) => a.nextAt - b.nextAt),
    [mergedTimers, timerNextFires]
  );

  // Toggle a timer on/off from the command input badge (double-click or stop button)
  const handleToggleTimer = useCallback(
    (id: string) => timerState.change([id], (t) => switched(t, !t.enabled)),
    [timerState]
  );

  return {
    antiIdleNextAt,
    alignmentNextAt,
    whoNextAt,
    equipNextAt,
    statsNextAt,
    babelNextAt,
    timerNextFires,
    activeTimerBadges,
    handleToggleTimer,
    refreshWho,
    refreshEquip,
    refreshStats,
    statsSoon,
  };
}
