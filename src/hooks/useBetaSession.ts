import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import { TauriTransport } from '../lib/TauriTransport';
import type { MudTransport } from '../lib/transport';
import { getPlatform } from '../lib/platform';
import { OutputFilter } from '../lib/outputFilter';
import { matchTriggers } from '../lib/triggerEngine';
import { applyTriggerMatches } from '../lib/applyTriggers';
import { expandInput, matchAlias } from '../lib/aliasEngine';
import { executeCommands, type CommandRunner } from '../lib/commandUtils';
import { executeAliasScript } from '../lib/scriptEngine';
import { smartWrite } from '../lib/terminalUtils';
import { stripAnsi } from '../lib/ansiUtils';
import { parseConvertCommand, formatMultiConversion } from '../lib/currency';
import {
  dispatchSessionFreeCommand,
  SESSION_FREE_COMMANDS,
  type BuiltinContext,
} from '../lib/builtinCommands';
import type { GmcpPayload } from '../types';
import type { Alias } from '../types/alias';
import type { Trigger } from '../types/trigger';
import type { CommandInputState } from '../contexts/CommandInputContext';
import { useMudConnection, type AutoLoginConfig } from './useMudConnection';
import { useSessionLogger } from './useSessionLogger';
import type { TimestampFormat } from './useAppSettings';

/** Lines kept for Tab completion in the beta tab's command line */
const MAX_RECENT_LINES = 500;

/** Stands in for the beta connection where there is no backend (the web build) */
const NO_TRANSPORT: MudTransport = {
  session: 'beta',
  connect: async () => () => {},
  sendCommand: async () => {},
  reconnect: async () => {},
  disconnect: async () => {},
  getStatus: async () => ({ connected: false, message: 'Beta tab is desktop only' }),
};

/** The beta tab's command line never shows the live tab's timers or automation */
const EMPTY_HISTORY: string[] = [];
const noop = () => {};

export interface BetaSessionDeps {
  debugModeRef: React.RefObject<boolean>;
  autoLoginRef: React.RefObject<AutoLoginConfig | null>;
  mergedAliasesRef: React.RefObject<Alias[]>;
  hasScriptAliasesRef: React.RefObject<boolean>;
  mergedTriggersRef: React.RefObject<Trigger[]>;
  activeCharacterRef: React.RefObject<string | null>;
  enableSpeedwalkRef: React.RefObject<boolean>;
  commandSeparatorRef: React.RefObject<string>;
  globalScriptRef: React.RefObject<string>;
  /** The live tab's runner: variables, file access and toggling aliases and
   *  triggers are shared; sending, echoing, timers and movement mode are not */
  liveRunnerRef: React.RefObject<CommandRunner>;
  /** The live tab's built-in command context; the beta tab runs the
   *  built-ins that only send or print against its own connection */
  liveBuiltinCtxRef: React.RefObject<BuiltinContext>;
  playSound: (name: number | string) => void;
  commandEchoRef: React.RefObject<boolean>;
  promptCharRef: React.RefObject<string | undefined>;
  sessionLoggingEnabled: boolean;
  timestampFormat: TimestampFormat;
  stripPrompts: boolean;
  boardDates: boolean;
  antiSpamEnabled: boolean;
  antiSpamThreshold: number;
  /** New output arrived (the tab strip marks the tab when it is not shown) */
  onActivity?: () => void;
}

/**
 * The beta tab: a second game connection to beta.dartmud.com, running next
 * to the main one. It has its own screen, command line and session log, and
 * uses the same aliases and triggers as the live tab. Nothing else follows
 * it: no panels, status bar, timers, trackers or Mobile Companion, and the
 * live tab's built-in /commands and macros don't run here.
 */
export function useBetaSession(deps: BetaSessionDeps) {
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const terminalRef = useRef<XTerm | null>(null);
  const recentLinesRef = useRef<string[]>([]);
  const transport = useMemo<MudTransport>(
    () => (getPlatform() === 'tauri' ? new TauriTransport('beta') : NO_TRANSPORT),
    []
  );

  const write = useCallback((text: string) => {
    if (terminalRef.current) smartWrite(terminalRef.current, text);
  }, []);

  // Late-bound: the logger and the send path need the connection's state,
  // and the connection needs the output callback
  const logOutputRef = useRef<(data: string) => void>(noop);
  const logCommandRef = useRef<(cmd: string) => void>(noop);
  const logSentRef = useRef<(cmd: string) => void>(noop);
  const logGmcpRef = useRef<(p: GmcpPayload) => void>(noop);
  const sendRef = useRef<(cmd: string) => Promise<void>>(async () => {});
  const passwordModeRef = useRef(false);

  /** A command out to beta, logged as sent */
  const sendOut = useCallback(async (cmd: string) => {
    logSentRef.current(cmd);
    await sendRef.current(cmd);
  }, []);

  /**
   * Try a built-in that is safe here, against beta (its screen, its
   * connection). False when it isn't one of those.
   */
  const tryBuiltin = useCallback(
    async (trimmed: string): Promise<boolean> => {
      const live = depsRef.current.liveBuiltinCtxRef.current;
      if (!live) return false;
      return dispatchSessionFreeCommand(trimmed, {
        ...live,
        writeToTerm: write,
        sendCommand: sendOut,
        sendCommandViaRef: async () => sendOut,
        sendReleased: sendOut,
        movementMode: () => 'normal',
        // GMCP goes to beta's connection, not the live tab's
        gmcpTransport: transport,
        expandAndExecute: async (action) => {
          const runner = runnerRef.current;
          await executeCommands(runner.expand(action), runner);
        },
      });
    },
    [write, sendOut, transport]
  );

  /** A /command from an alias, trigger or script: run it here, or say it
   *  belongs to the live tab */
  const runBuiltin = useCallback(
    async (trimmed: string) => {
      if (await tryBuiltin(trimmed)) return;
      const name = trimmed.split(/\s/)[0];
      write(
        `\x1b[33m[Beta tab: ${name} only works on the Live tab. Here: ${SESSION_FREE_COMMANDS.join(', ')}]\x1b[0m\r\n`
      );
    },
    [tryBuiltin, write]
  );

  // Where aliases, triggers and scripts send from the beta tab
  const runnerRef = useRef<CommandRunner>(deps.liveRunnerRef.current);
  runnerRef.current = {
    ...deps.liveRunnerRef.current,
    send: async (text) => {
      if (text.startsWith('/')) return runBuiltin(text.trim());
      await sendOut(text);
    },
    echo: (text) => write(`\x1b[36m${text}\x1b[0m\r\n`),
    convert: (args) => {
      const parsed = parseConvertCommand(`/convert ${args}`);
      write(
        typeof parsed === 'string'
          ? `\x1b[31m[Convert] ${parsed}\x1b[0m\r\n`
          : `${formatMultiConversion(parsed)}\r\n`
      );
    },
    expand: (input) =>
      expandInput(input, depsRef.current.mergedAliasesRef.current ?? [], {
        enableSpeedwalk: depsRef.current.enableSpeedwalkRef.current ?? true,
        activeCharacter: depsRef.current.activeCharacterRef.current,
        separator: depsRef.current.commandSeparatorRef.current ?? undefined,
      }).commands,
    // Timers and movement mode belong to the live tab
    enableTimer: noop,
    disableTimer: noop,
    enableTimerGroup: noop,
    disableTimerGroup: noop,
    getMovementMode: () => 'normal',
    setMovementMode: noop,
  };

  // Triggers fire on beta's lines and send back to beta
  const outputFilterRef = useRef<OutputFilter | null>(null);
  if (!outputFilterRef.current) {
    outputFilterRef.current = new OutputFilter({
      onLine: (stripped, raw) => {
        const d = depsRef.current;
        const { matches, blockGag } = matchTriggers(
          stripped,
          raw,
          d.mergedTriggersRef.current ?? []
        );
        if (matches.length === 0) return blockGag ? { gag: true, highlight: null } : undefined;
        const effect = applyTriggerMatches(matches, {
          activeCharacter: d.activeCharacterRef.current,
          runner: runnerRef.current,
          globalScript: d.globalScriptRef.current ?? '',
          separator: d.commandSeparatorRef.current ?? ';;',
          playSound: d.playSound,
        });
        return blockGag ? { ...effect, gag: true } : effect;
      },
    });
  }

  // The live tab's display options apply here too
  useEffect(() => {
    const filter = outputFilterRef.current;
    if (!filter) return;
    filter.stripPrompts = deps.stripPrompts;
    filter.boardDatesEnabled = deps.boardDates;
    filter.antiSpamEnabled = deps.antiSpamEnabled;
    filter.antiSpamThreshold = deps.antiSpamThreshold;
    filter.onAntiSpamFlush = write;
  }, [deps.stripPrompts, deps.boardDates, deps.antiSpamEnabled, deps.antiSpamThreshold, write]);

  const onOutputChunk = useCallback((data: string) => {
    logOutputRef.current(data);
    depsRef.current.onActivity?.();
    // Tab completion: newest first, capped (as on the live tab)
    const lines = stripAnsi(data)
      .split(/\r?\n/)
      .filter((l) => l.trim());
    if (lines.length > 0) {
      const recent = recentLinesRef.current;
      recent.unshift(...lines);
      if (recent.length > MAX_RECENT_LINES) recent.length = MAX_RECENT_LINES;
    }
  }, []);

  /** GMCP messages go in the beta session log */
  const onGmcp = useCallback((p: GmcpPayload) => logGmcpRef.current(p), []);

  const connection = useMudConnection(
    terminalRef,
    deps.debugModeRef,
    transport,
    onOutputChunk,
    // The beta login must not switch the live tab's character
    undefined,
    outputFilterRef,
    undefined,
    deps.autoLoginRef,
    undefined,
    onGmcp
  );
  const { connected, passwordMode, skipHistory, sendCommand, reconnect, disconnect } = connection;
  sendRef.current = sendCommand;
  passwordModeRef.current = passwordMode;

  const { logOutput, logCommand, logSent, logGmcp } = useSessionLogger(
    deps.sessionLoggingEnabled,
    passwordMode,
    deps.timestampFormat,
    connected,
    'beta'
  );
  logOutputRef.current = logOutput;
  logCommandRef.current = logCommand;
  logSentRef.current = logSent;
  logGmcpRef.current = logGmcp;

  /** A line typed in the beta tab's command line: aliases, then out to beta */
  const send = useCallback(
    async (rawInput: string) => {
      const d = depsRef.current;
      const trimmed = rawInput.trim();
      if (d.commandEchoRef.current && trimmed) {
        const pc = d.promptCharRef.current ?? '>';
        write(`\x1b[90m${pc} ${passwordModeRef.current ? '******' : rawInput}\x1b[0m\r\n`);
      }
      if (trimmed) logCommandRef.current(rawInput);

      // Built-ins first, as on the live tab. Anything else starting with /
      // goes on to the aliases, and a Live-only built-in gets its note when
      // it reaches the runner.
      if (trimmed.startsWith('/') && (await tryBuiltin(trimmed))) return;

      const aliasOptions = {
        enableSpeedwalk: d.enableSpeedwalkRef.current ?? true,
        activeCharacter: d.activeCharacterRef.current,
        separator: d.commandSeparatorRef.current ?? undefined,
      };
      const aliases = d.mergedAliasesRef.current ?? [];
      if (d.hasScriptAliasesRef.current) {
        const aliasMatch = matchAlias(trimmed, aliases);
        if (aliasMatch?.alias.bodyMode === 'script') {
          // The alias's own sends must not re-match it
          const excludeAliasIds = new Set([aliasMatch.alias.id]);
          await executeAliasScript(
            aliasMatch.alias.body,
            aliasMatch.args,
            d.activeCharacterRef.current,
            {
              ...runnerRef.current,
              expand: (input) =>
                expandInput(input, aliases, { ...aliasOptions, excludeAliasIds }).commands,
            },
            d.globalScriptRef.current ?? ''
          );
          return;
        }
      }
      const result = expandInput(rawInput, aliases, aliasOptions);
      await executeCommands(result.commands, runnerRef.current);
    },
    [write, tryBuiltin]
  );

  /** A macro hotkey pressed while the beta tab is showing */
  const runMacro = useCallback(
    async (body: string, bodyMode: 'commands' | 'script') => {
      const d = depsRef.current;
      if (bodyMode === 'script') {
        await executeAliasScript(
          body,
          [],
          d.activeCharacterRef.current,
          runnerRef.current,
          d.globalScriptRef.current ?? ''
        );
        return;
      }
      for (const line of body.split('\n')) {
        if (line.trim()) await send(line.trim());
      }
    },
    [send]
  );

  /** Every connection from the beta tab goes to the beta server */
  const connect = useCallback(() => reconnect('beta'), [reconnect]);

  // What the shared command line shows in the beta tab: the connection's
  // state, and none of the live tab's timer and automation badges
  const inputState = useMemo<CommandInputState>(
    () => ({
      connected,
      disabled: !connected,
      passwordMode,
      skipHistory,
      recentLinesRef,
      antiIdleEnabled: false,
      antiIdleCommand: '',
      antiIdleMinutes: 0,
      antiIdleNextAt: null,
      onToggleAntiIdle: noop,
      alignmentTrackingEnabled: false,
      alignmentTrackingMinutes: 0,
      alignmentNextAt: null,
      onToggleAlignmentTracking: noop,
      whoAutoRefreshEnabled: false,
      whoRefreshMinutes: 0,
      whoNextAt: null,
      onToggleWhoAutoRefresh: noop,
      equipAutoRefreshEnabled: false,
      equipRefreshMinutes: 0,
      equipNextAt: null,
      onToggleEquipAutoRefresh: noop,
      actionBlocked: false,
      actionBlockLabel: null,
      actionQueueLength: 0,
      movementMode: 'normal',
      onToggleMovementMode: noop,
      babelEnabled: false,
      babelLanguage: '',
      babelNextAt: null,
      onToggleBabel: noop,
      inscriberActive: false,
      inscriberSpell: null,
      inscriberCycleCount: 0,
      onStopInscriber: noop,
      casterActive: false,
      casterSpell: null,
      casterPower: null,
      casterCycleCount: 0,
      casterWeightMode: false,
      casterCarriedWeight: 0,
      casterWeightItem: '',
      onStopCaster: noop,
      concActive: false,
      concAction: null,
      concCycleCount: 0,
      onStopConc: noop,
      refreshActive: false,
      refreshTargets: [],
      refreshCurrentTarget: null,
      refreshCycleCount: 0,
      onStopRefresh: noop,
      powercastActive: false,
      powercastPhase: 'idle',
      powercastWaitingFor: null,
      powercastAuraLabel: null,
      powercastChannelsDone: 0,
      powercastChannelCount: 0,
      powercastCycleCount: 0,
      onStopPowercast: noop,
      announceMode: 'off',
      onStopAnnounce: noop,
      activeTimers: [],
      onToggleTimer: noop,
      // The command line keeps its own history while the app runs
      initialHistory: EMPTY_HISTORY,
      onHistoryChange: noop,
    }),
    [connected, passwordMode, skipHistory]
  );

  return {
    terminalRef,
    connected,
    statusMessage: connection.statusMessage,
    inputState,
    send,
    runMacro,
    connect,
    disconnect,
    write,
  };
}
