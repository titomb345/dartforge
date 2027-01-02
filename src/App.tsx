import { useRef, useState, useEffect, useCallback, useLayoutEffect, useMemo } from 'react';
import { useLatestRef } from './hooks/useLatestRef';
import { parseGmcpVitals } from './lib/gmcpVitals';
import type { Terminal as XTerm } from '@xterm/xterm';
import { getPlatform, getAppVersion, setWindowTitle } from './lib/platform';
import { Terminal } from './components/Terminal';
import { CommandInput } from './components/CommandInput';
import { Toolbar } from './components/Toolbar';
import { SETTINGS_PANELS, SettingsPanel } from './components/SettingsPanel';
import { SetupDialog } from './components/SetupDialog';
import { SkillPanel } from './components/SkillPanel';
import { ChatPanel } from './components/ChatPanel';
import { CounterPanel } from './components/CounterPanel';
import { NotesPanel } from './components/NotesPanel';
import { GameClock } from './components/GameClock';
import {
  SortableStatusBar,
  DEFAULT_STATUS_BAR_ORDER,
  type StatusReadoutKey,
  type ReadoutConfig,
} from './components/SortableStatusBar';
import {} from './components/icons';
import { useMudConnection } from './hooks/useMudConnection';
import { LoginWaitNotice } from './components/LoginWaitNotice';
import { useTransport } from './contexts/TransportContext';
import { useThemeColors } from './hooks/useThemeColors';
import { useSkillTracker } from './hooks/useSkillTracker';
import { useChatMessages } from './hooks/useChatMessages';
import { useImproveCounters, activeElapsed } from './hooks/useImproveCounters';
import { useGameClock } from './hooks/useGameClock';
import { useCompanionServer } from './hooks/useCompanionServer';
import { useCompanionPage } from './hooks/useCompanionPage';
import {
  PHONE_WAITING_SHOWN,
  phoneButton,
  phoneCounter,
  phoneMacros,
  phoneRunning,
  type PhoneWaiting,
} from './lib/companion';
import { runningThings, type RunningThing } from './lib/runningThings';
import { useStopped } from './hooks/useAutomationRuns';
import { useAliases } from './hooks/useAliases';
import { useVariables } from './hooks/useVariables';
import { variableReader } from './lib/variableEngine';
import { useConcentration } from './hooks/useConcentration';
import { useHealth } from './hooks/useHealth';
import {
  BODY_DANGER_SEVERITY,
  BodyPoll,
  bodyReading,
  parseBody,
  type BodyState,
} from './lib/gmcpBody';
import { parseCharName, parseImprove, parseSkillList } from './lib/gmcpSkills';
import { keepIfEqual } from './lib/keepIfEqual';
import { HEALTH_DANGER_SEVERITY, type HealthMatch } from './lib/healthPatterns';
import { useNeeds } from './hooks/useNeeds';
import { useAura } from './hooks/useAura';
import { useEncumbrance } from './hooks/useEncumbrance';
import { useMovement } from './hooks/useMovement';
import { useAlignment } from './hooks/useAlignment';
import { beliefOf } from './lib/alignmentPatterns';
import { useDataStore } from './contexts/DataStoreContext';
import { buildXtermTheme } from './lib/defaultTheme';
import { OutputProcessor } from './lib/outputProcessor';
import { TwinFilter } from './lib/twinFilter';
import { expandInput } from './lib/aliasEngine';
import { seesToDoor, throughDoor } from './lib/doorSequence';
import { executeCommands, type CommandRunner } from './lib/commandUtils';
import { OutputFilter, DEFAULT_FILTER_FLAGS, type FilterFlags } from './lib/outputFilter';
import { matchSkillLine } from './lib/skillPatterns';
import type { Panel, PanelLayout, PinnablePanel, DockSide, GmcpPayload } from './types';
import { PinnedRegion } from './components/PinnedRegion';
import { CollapsedPanelStrip } from './components/CollapsedPanelStrip';
import { SlideOut } from './components/SlideOut';
import { AutomationPanel } from './components/AutomationPanel';
import { fixedNameColors, titleParts } from './lib/nameColors';
import type { Reads } from './lib/automationPreview';
import { SkillTrackerProvider } from './contexts/SkillTrackerContext';
import { ChatProvider } from './contexts/ChatContext';
import { ImproveCounterProvider } from './contexts/ImproveCounterContext';
import { AliasProvider } from './contexts/AliasContext';
import { VariableProvider } from './contexts/VariableContext';
import { TriggerProvider } from './contexts/TriggerContext';
import { NotesProvider, useNotesContext } from './contexts/NotesContext';
import { useTriggers } from './hooks/useTriggers';
import { useTimers } from './hooks/useTimers';
import { TimerProvider } from './contexts/TimerContext';
import { useNameColors } from './hooks/useNameColors';
import { useSocial } from './hooks/useSocial';
import { useBank } from './hooks/useBank';
import { usePowercasts } from './hooks/usePowercasts';
import { useSetupLog } from './hooks/useSetupLog';
import { SetupLogProvider } from './contexts/SetupLogContext';
import { useStats } from './hooks/useStats';
import { mayChangeStats } from './lib/stats';
import { useBabel } from './hooks/useBabel';
import type { BabelRun } from './lib/babel';
import { BabelSource } from './contexts/BabelContext';
import { BankProvider } from './contexts/BankContext';
import { PowercastProvider } from './contexts/PowercastContext';
import { SocialProvider } from './contexts/SocialContext';
import { likelyFlag, readWhoName } from './lib/social';
import { useSignatureMappings } from './hooks/useSignatureMappings';
import { matchTriggers, resetTriggerCooldowns } from './lib/triggerEngine';
import { applyTriggerMatches } from './lib/applyTriggers';
import { cn } from './lib/cn';
import { aliasWords, runAliasScript, runScript, stampUserInput } from './lib/scriptEngine';
import {
  newId,
  newTrigger,
  switchByName,
  switchGroupByName,
  type AutoKind,
} from './lib/automationItems';
import { itemTitle, leftOut } from './lib/automationList';
import type { Alias } from './types/alias';
import type { Trigger } from './types/trigger';
import { automationRuns } from './lib/automationRuns';
import { useGlobalScript } from './hooks/useGlobalScript';
import { smartWrite } from './lib/terminalUtils';
import { setWrapColumn } from './lib/wordWrap';
import { captureTerminalScreenshot } from './lib/screenshotCapture';
import { ActionBlocker } from './lib/actionBlocker';
import { BackgroundChecks } from './lib/backgroundChecks';
import { AutoInscriber, sanitizeInscriberConfig } from './lib/autoInscriber';
import { maxAura, sanitizeMaxAura } from './lib/maxAura';
import { lookUpSkill } from './lib/skillLookup';
import { AutoCaster } from './lib/autoCaster';
import { useAutoCasterConfig } from './hooks/useAutoCasterConfig';
import { panelForKeyEvent } from './lib/panelShortcuts';
import { isMapEditorKey } from './lib/townMapEdit';
import { leavePanel } from './lib/closeGuard';
import { macroTitle } from './lib/macroKeys';
import type { CounterAutoToggle, CounterPeriodEnd } from './hooks/useImproveCounters';
import { periodNote } from './lib/counterPeriods';
import { AutoConc } from './lib/autoConc';
import { AutoStudy } from './lib/autoStudy';
import { keepAutoLast } from './lib/autoLast';
import { AutoRefresh, sanitizeRefreshConfig } from './lib/autoRefresh';
import { AutoChannel, sanitizeChannelConfig } from './lib/autoChannel';
import { AutoPowercast, sanitizePowercastConfig } from './lib/autoPowercast';
import { useEngineConfig } from './hooks/useEngineConfig';
import { useEngineRef } from './hooks/useEngineRef';
import { useAutoKeep } from './hooks/useAutoKeep';
import {
  type MovementMode,
  getNextMode,
  applyMovementMode,
  movementModeLabel,
  movementModeNamed,
  MODE_WORDS,
} from './lib/movementMode';
import { queryHour, getTimeOfDay, formatDate, getHoliday, Reckoning } from './lib/dartDate';
import { shouldGagLine, NpcGagTracker } from './lib/gagPatterns';
import { transformSkillReadout } from './lib/skillReadoutTransform';
import { stripAnsi } from './lib/ansiUtils';
import { SignatureProvider } from './contexts/SignatureContext';
import { parseConvertCommand, formatMultiConversion } from './lib/currency';
import { dispatchBuiltinCommand, type BuiltinContext } from './lib/builtinCommands';
import { useMapTracker } from './hooks/useMapTracker';
import { MapProvider } from './contexts/MapContext';
import { PanelProvider } from './contexts/PanelLayoutContext';
import { MapPanel } from './components/MapPanel';
import { useAllocations, type AllocSend } from './hooks/useAllocations';
import { AllocProvider } from './contexts/AllocContext';
import { AllocPanel } from './components/AllocPanel';
import { useLoadout } from './hooks/useLoadout';
import { LoadoutProvider } from './contexts/LoadoutContext';
import { BodyFightSource } from './contexts/BodyFightContext';
import { BodyFight } from './lib/bodyFight';
import { BodyPanel } from './components/BodyPanel';
import { CurrencyPanel } from './components/CurrencyPanel';
import { BabelPanel } from './components/BabelPanel';
import { WhoPanel } from './components/WhoPanel';
import { WhoProvider } from './contexts/WhoContext';
import { WhoTitleProvider } from './contexts/WhoTitleContext';
import { useWhoTitleMappings } from './hooks/useWhoTitleMappings';
import type { WhoSnapshot } from './lib/whoPatterns';
import type { ChatMessage } from './types/chat';
import { ResizeHandle } from './components/ResizeHandle';
import { useResize } from './hooks/useResize';
import {
  useViewportBudget,
  MIN_TERMINAL_WIDTH,
  MIN_PANEL_WIDTH,
  MIN_PANEL_HEIGHT,
} from './hooks/useViewportBudget';
import {
  canMoveAcross,
  dockCapacity,
  fitLayoutToMode,
  withLoadout,
  withoutLoadout,
} from './lib/dockPlace';
import {
  AllocLineParser,
  MagicLineParser,
  REFUSED_ALLOC,
  calcNull,
  calcArcane,
} from './lib/allocPatterns';
import type { LimbAllocation } from './types/alloc';
import { useAppSettings } from './hooks/useAppSettings';
import type { AutoLoginConfig } from './hooks/useMudConnection';
import { useCommandHistory } from './hooks/useCommandHistory';
import { usePersistedCRUD } from './hooks/usePersistedCRUD';
import { useTimerEngines } from './hooks/useTimerEngines';
import { CommandInputProvider } from './contexts/CommandInputContext';
import { TerminalThemeProvider } from './contexts/TerminalThemeContext';
import { useSessionLogger } from './hooks/useSessionLogger';
import { useSoundLibrary } from './hooks/useSoundLibrary';
import { AppSettingsProvider } from './contexts/AppSettingsContext';
import { SpotlightProvider } from './contexts/SpotlightContext';
import { SpotlightOverlay } from './components/SpotlightOverlay';
import { HelpPanel } from './components/HelpPanel';
import { SessionLogs } from './components/SessionLogs';
import { CompanionQRDialog } from './components/CompanionQRDialog';
import { QuickButtonBar } from './components/QuickButtonBar';
import { RunningChips } from './components/RunningChips';
import {
  currentStep,
  droppedToggles,
  goesToGame,
  nextStep,
  stepSaidBy,
  stepThatDoes,
  stepThatRuns,
  stepThatSwitches,
  toggleSteps,
  type HeldToggle,
} from './lib/quickButtons';
import { pointOut } from './lib/pointOut';
import { ToolsPanel, TOOLS_PANELS } from './components/ToolsPanel';
import type { QuickButton, Macro } from './types';
import { hotkeyToString, hotkeyFromEvent, isNumpadKey } from './types';
import { mudColorToCss } from './lib/ansiColorExtract';
import { keepCommandFocus, registerCommandFocus } from './lib/commandFocus';

/* ── Lazy Tauri imports for companion integration ────────────── */
let tauriInvoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null = null;
let tauriListen:
  | ((event: string, handler: (e: { payload: unknown }) => void) => Promise<() => void>)
  | null = null;
let tauriReady: Promise<void> = Promise.resolve();
if (getPlatform() === 'tauri') {
  tauriReady = Promise.all([
    import('@tauri-apps/api/core').then((m) => {
      tauriInvoke = m.invoke;
    }),
    import('@tauri-apps/api/event').then((m) => {
      tauriListen = m.listen;
    }),
  ]).then(() => {});
}

/*
 * What is made anew whenever a reading, a variable or a counter changes is made
 * out here, not inside AppMain: a function made in there keeps everything of
 * that render (the chat, the maps, the skills), also the functions other
 * renders left it. Two that change by turns would keep each other's renders
 * from then on, more of them with every change.
 */

/** Each reading of the status bar, but for what it reads */
const READOUTS = {
  health: {
    id: 'health',
    tooltip: (d) => d.message ?? '',
    filterKey: 'health',
    dangerThreshold: HEALTH_DANGER_SEVERITY,
  },
  // Only there while a part is hurt
  body: {
    id: 'body',
    tooltip: (d) => d.message ?? '',
    dangerThreshold: BODY_DANGER_SEVERITY,
  },
  concentration: {
    id: 'concentration',
    tooltip: (d) => d.message ?? '',
    filterKey: 'concentration',
    dangerThreshold: 6,
  },
  aura: {
    id: 'aura',
    tooltip: (d) =>
      d.key === 'none' ? 'You have no aura.' : `Your aura appears to be ${d.descriptor}.`,
    filterKey: 'aura',
    dangerThreshold: 99,
  },
  hunger: {
    id: 'hunger',
    tooltip: (d) => `You are ${d.descriptor}.`,
    filterKey: 'hunger',
    dangerThreshold: 7,
  },
  thirst: {
    id: 'thirst',
    tooltip: (d) => `You are ${d.descriptor}.`,
    filterKey: 'thirst',
    dangerThreshold: 7,
  },
  encumbrance: {
    id: 'encumbrance',
    tooltip: (d) => d.descriptor ?? '',
    filterKey: 'encumbrance',
    dangerThreshold: 5,
  },
  movement: {
    id: 'movement',
    tooltip: (d) => d.descriptor ?? '',
    filterKey: 'movement',
    dangerThreshold: 6,
  },
  alignment: {
    id: 'alignment',
    tooltip: (d) => (d.key === 'none' ? "You don't feel strongly about anything." : `${d.label}`),
    filterKey: 'alignment',
    dangerThreshold: 99,
  },
} satisfies Record<StatusReadoutKey, Omit<ReadoutConfig, 'data' | 'belief'>>;

/** The counters, whose buttons also say on the game screen what they did */
function tellingCounters(
  counters: ReturnType<typeof useImproveCounters>,
  write: (text: string) => void
) {
  const telling = (action: string, act: (id: string) => void) => (id: string) => {
    const c = counters.counters.find((c) => c.id === id);
    if (c) write(`\x1b[36m[Counter "${c.name}" ${action}]\x1b[0m\r\n`);
    act(id);
  };
  return {
    ...counters,
    startCounter: telling('started', counters.startCounter),
    pauseCounter: telling('paused', counters.pauseCounter),
    resumeCounter: telling('resumed', counters.resumeCounter),
    stopCounter: telling('stopped', counters.stopCounter),
    clearCounter: telling('cleared', counters.clearCounter),
    undoClearCounter: telling('restored', counters.undoClearCounter),
  };
}

/** Login commands that only read vitals. The GMCP Char.Vitals message the
 *  game sends at login gives every one of these readings. */
/** One slide-out for the three */
const AUTOMATION_PANELS = ['aliases', 'triggers', 'timers'] as const;
const LOGIN_VITALS_COMMANDS = new Set(['hp', 'score']);
/** How long to wait for the GMCP login vitals before asking with hp and score
 *  after all (ms) */
const GMCP_LOGIN_VITALS_WAIT_MS = 5000;
/** A Char.Vitals this recent when the wait starts is the login one (ms) */
const GMCP_LOGIN_VITALS_FRESH_MS = 3000;

/** Left out while the stats check is off */
const STATS_COMMAND = 'show stats';

/** Commands to send automatically after login */
const LOGIN_COMMANDS = [
  'hp',
  'score',
  'show combat allocation:all',
  'show magic allocation',
  'show alignment',
  STATS_COMMAND,
  'who',
  'equip held',
];

/** One and the same element at every render, or the quick button bar around it
 *  would be drawn anew with each of them */
const RUNNING_CHIPS = <RunningChips />;

/** Max recent output lines kept for tab completion */
const MAX_RECENT_LINES = 500;

/**
 * App gate — shows the setup dialog until a data location is configured,
 * then mounts the main client. This ensures no hooks (connection, terminal,
 * trackers) run until setup is complete.
 */
function App() {
  const dataStore = useDataStore();

  // Set window title regardless of setup state
  useEffect(() => {
    getAppVersion()
      .then((v) => {
        setWindowTitle(`DartForge v${v}`);
      })
      .catch(console.error);
  }, []);

  if (dataStore.needsSetup) {
    return <SetupDialog />;
  }

  if (!dataStore.ready) {
    return null;
  }

  return (
    <NotesProvider>
      <AppMain />
    </NotesProvider>
  );
}

/** Main client — only mounts after data location is configured and ready. */
function AppMain() {
  // Hits and foes for the Body panel (its own store, see lib/bodyFight.ts)
  const [bodyFight] = useState(() => new BodyFight());
  // Who answers Babel (lib/babel.ts); set where the hook runs, further down
  const babelRunRef = useRef<BabelRun | null>(null);
  const terminalRef = useRef<XTerm | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    registerCommandFocus(() => inputRef.current?.focus({ preventScroll: true }));
    return () => registerCommandFocus(null);
  }, []);
  const recentLinesRef = useRef<string[]>([]);
  const debugModeRef = useRef(false);
  const [debugMode, setDebugMode] = useState(false);
  const [activePanel, setActivePanel] = useState<Panel | null>(null);
  const [showCompanionQR, setShowCompanionQR] = useState(false);
  const activePanelRef = useLatestRef(activePanel);
  // (A panel with something unsaved in it asks first)
  const togglePanel = useCallback(
    (panel: Panel) => {
      const to = activePanelRef.current === panel ? null : panel;
      leavePanel(to, () => setActivePanel(to));
    },
    [activePanelRef]
  );
  /** False: it asks first, and stays for now */
  const closePanel = useCallback(() => leavePanel(null, () => setActivePanel(null)), []);
  const showPanelRef = useRef<(panel: Panel) => void>(() => {});
  /** From the bar or a key: a pinned one is on the screen already, so it is pointed out */
  const showPanel = useCallback((panel: Panel) => showPanelRef.current(panel), []);
  const writeToTerm = useCallback((text: string) => {
    if (terminalRef.current) smartWrite(terminalRef.current, text);
    tauriInvoke?.('broadcast_companion_output', { data: text });
  }, []);
  const writeToTermRef = useLatestRef(writeToTerm);
  /** Each was told as QUEUED, so its end is told too */
  const sayNotSent = useCallback(
    (commands: readonly string[]) => {
      for (const c of commands) writeToTerm(`\x1b[90mNOT SENT: ${c}\x1b[0m\r\n`);
    },
    [writeToTerm]
  );
  const [panelLayout, setPanelLayout] = useState<PanelLayout>({ left: [], right: [] });
  const [pinnedWidths, setPinnedWidths] = useState<{ left: number; right: number }>({
    left: 320,
    right: 320,
  });
  // Portrait mode: the top row's height (left). Right is unused, kept so the
  // saved shape stays the same.
  const [pinnedHeights, setPinnedHeights] = useState<{ left: number; right: number }>({
    left: 300,
    right: 300,
  });
  const [panelHeights, setPanelHeights] = useState<{ left: number[]; right: number[] }>({
    left: [],
    right: [],
  });
  const [collapsedSides, setCollapsedSides] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });
  /** Pinned panels folded to their title line */
  const [foldedPanels, setFoldedPanels] = useState<PinnablePanel[]>([]);
  const toggleFold = useCallback(
    (panel: PinnablePanel) =>
      setFoldedPanels((prev) =>
        prev.includes(panel) ? prev.filter((p) => p !== panel) : [...prev, panel]
      ),
    []
  );
  const panelLayoutLoadedRef = useRef(false);
  const [compactReadouts, setCompactReadouts] = useState<Record<string, boolean>>({});
  const [filterFlags, setFilterFlags] = useState<FilterFlags>({ ...DEFAULT_FILTER_FLAGS });
  const [statusBarOrder, setStatusBarOrder] = useState<StatusReadoutKey[]>([
    ...DEFAULT_STATUS_BAR_ORDER,
  ]);
  const [loggedIn, setLoggedIn] = useState(false);
  const loggedInRef = useLatestRef(loggedIn);
  /** The login, or the game after it, said who is in */
  const [named, setNamed] = useState(false);
  /** The character never left the game: a login that resumed, or a reload */
  const stillInRef = useRef(false);
  const statusBarRef = useRef<HTMLDivElement | null>(null);
  const [autoCompact, setAutoCompact] = useState(false);
  const appSettings = useAppSettings();
  const {
    antiIdleEnabled,
    antiIdleCommand,
    antiIdleMinutes,
    alignmentTrackingEnabled,
    alignmentTrackingMinutes,
    boardDatesEnabled,
    stripPromptsEnabled,
    antiSpamEnabled,
    antiSpamThreshold,
    postSyncEnabled,
    postSyncCommands,
    autoLoginEnabled,
    autoLoginActiveSlot,
    autoLoginCharacters,
  } = appSettings;

  // Auto-login ref — kept in sync with settings, passed to useMudConnection
  const autoLoginRef = useRef<AutoLoginConfig | null>(null);
  useEffect(() => {
    const activeChar = autoLoginCharacters[autoLoginActiveSlot];
    if (autoLoginEnabled && activeChar?.name && activeChar?.password) {
      autoLoginRef.current = {
        enabled: true,
        name: activeChar.name,
        password: activeChar.password,
      };
    } else {
      autoLoginRef.current = null;
    }
  }, [autoLoginEnabled, autoLoginActiveSlot, autoLoginCharacters]);

  const dataStore = useDataStore();
  const settingsLoadedRef = useRef(false);
  const quickButtonsCRUD = usePersistedCRUD<QuickButton>(dataStore, 'quickButtons');
  const macrosCRUD = usePersistedCRUD<Macro>(dataStore, 'macros');

  // Load compact mode + filter flags + panel layout from settings (with validation)
  useEffect(() => {
    (async () => {
      const savedCompact = await dataStore.get<Record<string, boolean>>(
        'settings.json',
        'compactReadouts'
      );
      if (
        savedCompact != null &&
        typeof savedCompact === 'object' &&
        !Array.isArray(savedCompact)
      ) {
        setCompactReadouts(savedCompact);
      }
      const savedFilters = await dataStore.get<FilterFlags>('settings.json', 'filteredStatuses');
      if (
        savedFilters != null &&
        typeof savedFilters === 'object' &&
        !Array.isArray(savedFilters)
      ) {
        setFilterFlags({ ...DEFAULT_FILTER_FLAGS, ...savedFilters });
      }
      const savedLayout = await dataStore.get<PanelLayout>('settings.json', 'panelLayout');
      if (
        savedLayout != null &&
        typeof savedLayout === 'object' &&
        Array.isArray(savedLayout.left) &&
        Array.isArray(savedLayout.right)
      ) {
        setPanelLayout(withoutLoadout(savedLayout));
      }
      const savedWidths = await dataStore.get<{ left: number; right: number }>(
        'settings.json',
        'pinnedWidths'
      );
      if (
        savedWidths != null &&
        typeof savedWidths.left === 'number' &&
        typeof savedWidths.right === 'number'
      ) {
        setPinnedWidths(savedWidths);
      }
      const savedDockHeights = await dataStore.get<{ left: number; right: number }>(
        'settings.json',
        'pinnedHeights'
      );
      if (
        savedDockHeights != null &&
        typeof savedDockHeights.left === 'number' &&
        typeof savedDockHeights.right === 'number'
      ) {
        setPinnedHeights(savedDockHeights);
      }
      const savedHeights = await dataStore.get<{ left: number[]; right: number[] }>(
        'settings.json',
        'panelHeights'
      );
      if (
        savedHeights != null &&
        Array.isArray(savedHeights.left) &&
        Array.isArray(savedHeights.right)
      ) {
        setPanelHeights(savedHeights);
      }
      const savedFolded = await dataStore.get<PinnablePanel[]>('settings.json', 'foldedPanels');
      if (Array.isArray(savedFolded)) setFoldedPanels(savedFolded);
      const savedCollapsed = await dataStore.get<{ left: boolean; right: boolean }>(
        'settings.json',
        'collapsedSides'
      );
      if (
        savedCollapsed != null &&
        typeof savedCollapsed.left === 'boolean' &&
        typeof savedCollapsed.right === 'boolean'
      ) {
        setCollapsedSides(savedCollapsed);
      }
      const savedStatusOrder = await dataStore.get<StatusReadoutKey[]>(
        'settings.json',
        'statusBarOrder'
      );
      if (Array.isArray(savedStatusOrder) && savedStatusOrder.length > 0) {
        setStatusBarOrder(savedStatusOrder);
      }
      await quickButtonsCRUD.load();
      await macrosCRUD.load();

      panelLayoutLoadedRef.current = true;
      settingsLoadedRef.current = true;
    })().catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once at mount: re-running on a new dataStore / CRUD identity would reload saved layout over the session's edits
  }, []);

  // Panel docking helpers (what a dock holds: lib/dockPlace.ts)
  const portrait = appSettings.portraitMode;
  const pinPanel = useCallback(
    (panel: PinnablePanel, side: DockSide) => {
      setPanelLayout((prev) => {
        const left = prev.left.filter((p): p is PinnablePanel => p !== panel);
        const right = prev.right.filter((p): p is PinnablePanel => p !== panel);
        const next: PanelLayout = { left, right };
        if (next[side].length < dockCapacity(side, portrait)) {
          next[side] = [...next[side], panel];
        }
        return next;
      });
      setFoldedPanels((prev) => prev.filter((p) => p !== panel));
      closePanel();
    },
    [portrait, closePanel]
  );

  const unpinPanel = useCallback((panel: PinnablePanel) => {
    setPanelLayout((prev) => ({
      left: prev.left.filter((p): p is PinnablePanel => p !== panel),
      right: prev.right.filter((p): p is PinnablePanel => p !== panel),
    }));
  }, []);

  const swapPanelSide = useCallback(
    (panel: PinnablePanel) => {
      setPanelLayout((prev) => {
        // Only move when the other dock has room (its controls only offer it then)
        if (prev.left.includes(panel) && canMoveAcross(prev, 'left', portrait)) {
          return {
            left: prev.left.filter((p): p is PinnablePanel => p !== panel),
            right: [...prev.right, panel],
          };
        }
        if (prev.right.includes(panel) && canMoveAcross(prev, 'right', portrait)) {
          return {
            left: [...prev.left, panel],
            right: prev.right.filter((p): p is PinnablePanel => p !== panel),
          };
        }
        return prev;
      });
    },
    [portrait]
  );

  const swapPanelsWith = useCallback((panel: PinnablePanel, target: PinnablePanel) => {
    setPanelLayout((prev) => {
      const panelOnLeft = prev.left.includes(panel);
      const targetOnLeft = prev.left.includes(target);
      if (panelOnLeft === targetOnLeft) return prev;
      const newLeft = [...prev.left];
      const newRight = [...prev.right];
      if (panelOnLeft) {
        newLeft[newLeft.indexOf(panel)] = target;
        newRight[newRight.indexOf(target)] = panel;
      } else {
        newRight[newRight.indexOf(panel)] = target;
        newLeft[newLeft.indexOf(target)] = panel;
      }
      return { left: newLeft, right: newRight };
    });
  }, []);

  const movePanel = useCallback((panel: PinnablePanel, direction: 'up' | 'down') => {
    setPanelLayout((prev) => {
      const moveSide = (arr: PinnablePanel[]): PinnablePanel[] => {
        const idx = arr.indexOf(panel);
        if (idx < 0) return arr;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= arr.length) return arr;
        const next = [...arr];
        [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
        return next;
      };
      if (prev.left.includes(panel)) {
        return { left: moveSide(prev.left), right: prev.right };
      }
      if (prev.right.includes(panel)) {
        return { left: prev.left, right: moveSide(prev.right) };
      }
      return prev;
    });
  }, []);

  // Persist panel layout, widths, heights, and collapsed state
  useEffect(() => {
    if (!panelLayoutLoadedRef.current) return;
    dataStore.set('settings.json', 'panelLayout', withLoadout(panelLayout)).catch(console.error);
    dataStore.set('settings.json', 'pinnedWidths', pinnedWidths).catch(console.error);
    dataStore.set('settings.json', 'pinnedHeights', pinnedHeights).catch(console.error);
    dataStore.set('settings.json', 'panelHeights', panelHeights).catch(console.error);
    dataStore.set('settings.json', 'foldedPanels', foldedPanels).catch(console.error);
    dataStore.set('settings.json', 'collapsedSides', collapsedSides).catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist on layout changes only: dataStore.set is stable, and re-running on a data-dir switch would copy this session's layout over the new location's
  }, [panelLayout, pinnedWidths, pinnedHeights, panelHeights, foldedPanels, collapsedSides]);

  // Clear collapsed flag when a side has no pinned panels
  useEffect(() => {
    if (panelLayout.left.length === 0 && collapsedSides.left) {
      setCollapsedSides((p) => ({ ...p, left: false }));
    }
    if (panelLayout.right.length === 0 && collapsedSides.right) {
      setCollapsedSides((p) => ({ ...p, right: false }));
    }
  }, [panelLayout, collapsedSides]);

  // Callbacks for vertical resize ratio changes
  const onLeftHeightRatiosChange = useCallback((ratios: number[]) => {
    setPanelHeights((p) => ({ ...p, left: ratios }));
  }, []);
  const onRightHeightRatiosChange = useCallback((ratios: number[]) => {
    setPanelHeights((p) => ({ ...p, right: ratios }));
  }, []);

  // Viewport-aware dock budget. In portrait mode the left dock is a row
  // above the game screen, sized by height; the right dock is always a
  // column, sized by width.
  const budget = useViewportBudget(pinnedWidths, pinnedHeights.left, panelLayout, portrait);
  const pinnedSizes = {
    left: portrait ? pinnedHeights.left : pinnedWidths.left,
    right: pinnedWidths.right,
  };

  // Merge manual collapse with viewport-auto-collapse
  const leftIsCollapsed = budget.leftCollapsed || collapsedSides.left;
  const rightIsCollapsed = budget.rightCollapsed || collapsedSides.right;
  const effectiveLeftSize = collapsedSides.left ? 0 : budget.effectiveLeftSize;
  const effectiveRightSize = collapsedSides.right ? 0 : budget.effectiveRightSize;

  const collapseLeft = useCallback(() => setCollapsedSides((p) => ({ ...p, left: true })), []);
  const expandLeft = useCallback(() => setCollapsedSides((p) => ({ ...p, left: false })), []);
  const collapseRight = useCallback(() => setCollapsedSides((p) => ({ ...p, right: true })), []);
  const expandRight = useCallback(() => setCollapsedSides((p) => ({ ...p, right: false })), []);

  // Resize hooks for pinned regions (dynamic max from budget)
  const setLeftSize = portrait ? setPinnedHeights : setPinnedWidths;
  const leftResize = useResize({
    side: 'left',
    axis: portrait ? 'y' : 'x',
    initialSize: pinnedSizes.left,
    min: portrait ? MIN_PANEL_HEIGHT : MIN_PANEL_WIDTH,
    max: budget.maxLeftSize,
    onSizeChange: useCallback(
      (s: number) => setLeftSize((p) => ({ ...p, left: s })),
      [setLeftSize]
    ),
  });
  const rightResize = useResize({
    side: 'right',
    axis: 'x',
    initialSize: pinnedSizes.right,
    min: MIN_PANEL_WIDTH,
    max: budget.maxRightSize,
    onSizeChange: useCallback((s: number) => setPinnedWidths((p) => ({ ...p, right: s })), []),
  });

  const { theme, updateColor, resetColors, display, updateDisplay } = useThemeColors();
  const xtermTheme = useMemo(() => buildXtermTheme(theme), [theme]);
  // Word wrap column (Settings > Look > Break lines at) for everything written to the
  // game screens. Set during render so the first write after a change uses it.
  setWrapColumn(display.wrapColumn);

  // Output processor for skill detection
  const processorRef = useRef<OutputProcessor | null>(null);
  if (!processorRef.current) {
    processorRef.current = new OutputProcessor();
    // Permanent matcher drops `shown-skill` — those are only meaningful as the
    // response to a client-initiated `show skills <name>`, and player/pet readouts
    // are indistinguishable on the wire (see useSkillTracker temp matcher).
    processorRef.current.registerMatcher((line) => {
      const result = matchSkillLine(line);
      if (result && result.type === 'shown-skill') return null;
      return result;
    });
  }

  // Sound library (built-in chimes + custom sounds)
  const { libraryRef: soundLibraryRef } = useSoundLibrary(
    appSettings.customChime1,
    appSettings.customChime2,
    appSettings.customSounds
  );
  // Chat messages hook — the hook itself lives further down (it needs
  // activeCharacter, which the skill tracker owns). These refs are declared here
  // so the output filter below can be wired up before the hook runs.
  const chatNotificationsRef = useRef(appSettings.chatNotifications);
  chatNotificationsRef.current = appSettings.chatNotifications;
  const tellSkippedRef = useRef(() => {});
  const chatGaggedNpcsRef = useRef(appSettings.gaggedNpcs);
  chatGaggedNpcsRef.current = appSettings.gaggedNpcs;
  const addOutgoingMessageRef = useRef<((command: string) => void) | null>(null);
  const handleChatMessageRef = useRef<((msg: ChatMessage) => void) | null>(null);

  // Status trackers
  const { concentration, concentrationRef, updateConcentration, clearConcentration } =
    useConcentration();
  const updateConcentrationRef = useLatestRef(updateConcentration);

  const { health, healthColors, updateHealth, clearHealth } = useHealth();
  const updateHealthRef = useLatestRef(updateHealth);

  const { hunger, thirst, updateHunger, updateThirst, clearNeeds } = useNeeds();
  const updateHungerRef = useLatestRef(updateHunger);
  const updateThirstRef = useLatestRef(updateThirst);

  const { aura, auraRef, auraMudColor, auraMudColors, updateAura, clearAura } = useAura();
  const updateAuraRef = useLatestRef(updateAura);

  const { encumbrance, updateEncumbrance, clearEncumbrance } = useEncumbrance();
  const updateEncumbranceRef = useLatestRef(updateEncumbrance);

  const { movement, updateMovement, clearMovement } = useMovement();
  const updateMovementRef = useLatestRef(updateMovement);

  const { alignment, updateAlignment, clearAlignment } = useAlignment();
  const updateAlignmentRef = useLatestRef(updateAlignment);

  const [whoSnapshot, setWhoSnapshot] = useState<WhoSnapshot | null>(null);
  const updateWhoSnapshotRef = useLatestRef(setWhoSnapshot);
  const socialFeedLineRef = useRef<(line: string) => void>(() => {});
  const bankFeedLineRef = useRef<(line: string) => void>(() => {});
  const powercastFeedLineRef = useRef<(line: string) => void>(() => {});
  const statsFeedLineRef = useRef<(line: string) => void>(() => {});
  const followToggleButtonsRef = useRef<(line: string) => void>(() => {});

  const outputFilterRef = useRef<OutputFilter | null>(null);
  if (!outputFilterRef.current) {
    outputFilterRef.current = new OutputFilter({
      onConcentration: (match) => updateConcentrationRef.current(match),
      onHealth: (match) => updateHealthRef.current(match),
      onHunger: (level) => updateHungerRef.current(level),
      onThirst: (level) => updateThirstRef.current(level),
      onAura: (match) => updateAuraRef.current(match),
      onEncumbrance: (match) => updateEncumbranceRef.current(match),
      onMovement: (match) => updateMovementRef.current(match),
      onAlignment: (match) => updateAlignmentRef.current(match),
      onChat: (msg) => {
        babelRunRef.current?.hear(msg);
        handleChatMessageRef.current?.(msg);
      },
      onWho: (snapshot) => {
        updateWhoSnapshotRef.current(snapshot);
        // (The quiet who checks reach onLine with no line of their own)
        for (const p of snapshot.players) followToggleButtonsRef.current(`${p.name} ${p.state}`);
      },
      // Automapper feed — untrimmed lines (hex art needs its leading whitespace);
      // the raw line carries ANSI colors for river detection
      onMapLine: (line, raw) => {
        mapFeedLineRef.current(line, raw);
        socialFeedLineRef.current(line);
        bankFeedLineRef.current(line);
      },
      onLine: (stripped, raw) => {
        // Action blocker — check for unblock triggers
        const blocker = actionBlockerRef.current;
        if (
          actionBlockingEnabledRef.current &&
          blocker.blocked &&
          blocker.processServerLine(stripped)
        ) {
          const { toSend, reblocked } = blocker.flush();
          // Only show [UNBLOCKED] when there are queued commands to report
          if (toSend.length > 0 || reblocked) {
            const remaining = reblocked ? blocker.queueLength : 0;
            let msg = '[UNBLOCKED';
            if (toSend.length > 0) msg += ` — sending ${toSend.length} queued`;
            if (remaining > 0) msg += `, re-queuing ${remaining} behind ${blocker.blockLabel}`;
            msg += ']';
            writeToTerm(`\x1b[32m${msg}\x1b[0m\r\n`);
          }
          // Flush queued commands past the blocker (tracked and logged as sent)
          if (toSend.length > 0) {
            (async () => {
              for (const cmd of toSend) {
                await sendReleasedRef.current(cmd);
              }
              backgroundChecksRef.current.runDue();
            })();
          } else {
            // In this same tick, before a practice loop reading this line
            // starts its next action and blocks again
            backgroundChecksRef.current.runDue();
          }
        }

        // Auto-inscriber — watch for loop patterns
        autoInscriberRef.current.processServerLine(stripped);

        // Auto-caster — watch for cast loop patterns
        autoCasterRef.current.processServerLine(stripped);

        // Auto-conc — watch for BEBT to execute action
        autoConcRef.current.processServerLine(stripped);

        // Auto-study — study again each time a study finishes
        autoStudyRef.current.processServerLine(stripped);

        // Auto-refresh — watch for BEBT, then cast refresh_other down the list
        autoRefreshRef.current.processServerLine(stripped);

        // Auto-powercast — count channels, then discharge and powercast
        // Auto-channel: fill a focus, and count what is in it
        // (their own channels that worked stay off the game screen: the chip counts them)
        const powercastChannel = autoPowercastRef.current.processServerLine(stripped);
        const ownChannel = autoChannelRef.current.processServerLine(stripped) || powercastChannel;

        // Feed to loadout tracker (hands/worn state)
        loadoutFeedLineRef.current(stripped, raw);
        bodyFight.feedLine(stripped);
        statsFeedLineRef.current(stripped);
        powercastFeedLineRef.current(stripped);

        // Feed to allocation parser
        if (REFUSED_ALLOC.test(stripped)) allocStateRef.current.setRefused();
        const allocResult = allocParserRef.current?.feedLine(stripped);
        if (allocResult) {
          handleAllocParseRef.current(allocResult);
        }

        // Feed to magic allocation parser
        const magicResult = magicParserRef.current?.feedLine(stripped);
        if (magicResult) {
          handleMagicParseRef.current(magicResult);
        }

        // Gag groups + NPC gags — suppress line before trigger evaluation
        if (
          shouldGagLine(
            stripped,
            gagGroupsRef.current,
            npcGagTrackerRef.current,
            chatGaggedNpcsRef.current
          )
        ) {
          return { gag: true, highlight: null };
        }

        // Skill count injection — transform skill readout lines
        let replacement: string | undefined;
        if (showSkillCountsRef.current) {
          const transformed = transformSkillReadout(stripped, raw, skillDataRef.current.skills);
          if (transformed) replacement = transformed;
        }

        followToggleButtonsRef.current(stripped);
        if (automationRuns.paused) {
          return replacement || ownChannel
            ? { gag: ownChannel, highlight: null, replacement }
            : undefined;
        }
        const { matches, blockGag, skipped } = matchTriggers(
          stripped,
          raw,
          mergedTriggersRef.current
        );
        if (skipped) tellSkippedRef.current();
        for (const { trigger } of matches) automationRuns.went('trigger', trigger.id);
        if (matches.length === 0) {
          if (blockGag || ownChannel) return { gag: true, highlight: null };
          return replacement ? { gag: false, highlight: null, replacement } : undefined;
        }

        const effect = applyTriggerMatches(
          matches,
          {
            activeCharacter: activeCharacterRef.current,
            runner: automationRuns.stoppable(triggerRunnerRef.current),
            globalScript: globalScriptRef.current,
            separator: commandSeparatorRef.current,
            playSound: (name) => soundLibraryRef.current.play(name),
          },
          replacement
        );
        return blockGag || ownChannel ? { ...effect, gag: true } : effect;
      },
    });
  }

  // Keep OutputFilter properties in sync with settings + persist filter flags
  useEffect(() => {
    const filter = outputFilterRef.current;
    if (!filter) return;
    filter.filterFlags = { ...filterFlags };
    filter.boardDatesEnabled = boardDatesEnabled;
    filter.stripPrompts = stripPromptsEnabled;
    filter.antiSpamEnabled = antiSpamEnabled;
    filter.antiSpamThreshold = antiSpamThreshold;
    // Don't persist until settings are loaded — prevents defaults from overwriting synced values
    if (!settingsLoadedRef.current) return;
    dataStore.set('settings.json', 'filteredStatuses', filterFlags).catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist on setting changes only: dataStore.set is stable, and re-running on a data-dir switch would copy this session's flags over the new location's
  }, [filterFlags, boardDatesEnabled, stripPromptsEnabled, antiSpamEnabled, antiSpamThreshold]);

  // Wire anti-spam flush callback so the timer can write to terminal
  useEffect(() => {
    if (outputFilterRef.current) {
      outputFilterRef.current.onAntiSpamFlush = writeToTerm;
    }
  }, [writeToTerm]);

  // Persist per-readout compact state
  useEffect(() => {
    if (!settingsLoadedRef.current) return;
    dataStore.set('settings.json', 'compactReadouts', compactReadouts).catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist on changes only: dataStore.set is stable, and re-running on a data-dir switch would copy this session's state over the new location's
  }, [compactReadouts]);

  // Clear taskbar flash when window regains focus
  useEffect(() => {
    const handleFocus = async () => {
      if (getPlatform() === 'tauri') {
        try {
          const { getCurrentWindow } = await import('@tauri-apps/api/window');
          await getCurrentWindow().requestUserAttention(null);
        } catch {
          /* ignore */
        }
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, []);

  // Suppress transitions during active window resize to prevent breakpoint flash
  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>;
    const handleResize = () => {
      document.documentElement.classList.add('resizing');
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        document.documentElement.classList.remove('resizing');
      }, 150);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(timeoutId);
      document.documentElement.classList.remove('resizing');
    };
  }, []);

  // Responsive status bar: auto-compact when overflowing.
  const autoCompactThresholdRef = useRef(0);
  const fitStatusBarRef = useRef(() => {});
  fitStatusBarRef.current = () => {
    const el = statusBarRef.current;
    if (!el) return;
    const width = el.clientWidth;
    if (!autoCompact && el.scrollWidth > width) {
      autoCompactThresholdRef.current = el.scrollWidth;
      setAutoCompact(true);
    } else if (autoCompact && width >= autoCompactThresholdRef.current) {
      setAutoCompact(false);
    }
  };
  useLayoutEffect(() => {
    const el = statusBarRef.current;
    if (!el) return;
    // (What stands in it too: its own size stays when a reading gets longer)
    const observer = new ResizeObserver(() => fitStatusBarRef.current());
    observer.observe(el);
    const watchChildren = () => {
      for (const child of el.children) observer.observe(child);
    };
    watchChildren();
    const added = new MutationObserver(watchChildren);
    added.observe(el, { childList: true });
    return () => {
      observer.disconnect();
      added.disconnect();
    };
  }, []);

  const toggleCompactReadout = useCallback((key: string) => {
    setCompactReadouts((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  // Action blocker — command queueing for channeled actions
  const [actionBlockerRef, blockerState] = useEngineRef(() => new ActionBlocker());
  const actionBlockingEnabledRef = useLatestRef(appSettings.actionBlockingEnabled);
  // The app's own who/equip/alignment checks: they wait out a block here,
  // never in the blocker's queue
  const backgroundChecksRef = useRef<BackgroundChecks>(null!);
  if (!backgroundChecksRef.current) {
    backgroundChecksRef.current = new BackgroundChecks(
      () => actionBlockingEnabledRef.current && actionBlockerRef.current.blocked
    );
  }
  const gagGroupsRef = useLatestRef(appSettings.gagGroups);
  const npcGagTrackerRef = useRef(new NpcGagTracker());
  const showSkillCountsRef = useLatestRef(appSettings.showSkillCounts);

  // Auto-inscriber — automated inscription practice loop
  const [autoInscriberRef, inscriberState] = useEngineRef(() => new AutoInscriber());

  // Auto-caster — automated spell practice loop
  const [autoCasterRef, casterState] = useEngineRef(() => new AutoCaster());

  // Auto-conc — auto-execute on full concentration
  const [autoConcRef, concState] = useEngineRef(() => new AutoConc());

  // Auto-study — study a spellbook over and over
  const [autoStudyRef, studyState] = useEngineRef(() => new AutoStudy());

  // Auto-refresh — refresh_other a list of targets on full concentration
  const [autoRefreshRef, refreshState] = useEngineRef(() => new AutoRefresh());

  // Auto-powercast — charge a focus, discharge, powercast, repeat
  const [autoPowercastRef, powercastState] = useEngineRef(() => new AutoPowercast());

  // Auto-channel: store aura in a focus
  const [autoChannelRef, channelState] = useEngineRef(() => new AutoChannel());

  // Sync persisted action to auto-conc when settings load
  useEffect(() => {
    autoConcRef.current.setAction(appSettings.autoConcAction);
  }, [autoConcRef, appSettings.autoConcAction]);

  // Movement mode — direction command prefixing (lead/row/sneak)
  const [movementMode, setMovementMode] = useState<MovementMode>('normal');
  const movementModeRef = useLatestRef(movementMode);

  /** The line of the game whose improvement is counted now: its note goes under it */
  const improveLineRef = useRef<string | null>(null);
  const writeSkillNoteRef = useRef((text: string) => {
    if (improveLineRef.current === null) writeToTermRef.current(text);
    else outputFilterRef.current?.noteUnder(improveLineRef.current, text);
  });

  // Skill tracker — needs sendCommand ref (set after useMudConnection)
  const sendCommandRef = useRef<((cmd: string) => Promise<void>) | null>(null);
  /** The same, and it says what became of the command */
  const allocSendRef = useRef<AllocSend | null>(null);
  const {
    activeCharacter,
    skillData,
    setActiveCharacter,
    dropRankChecks,
    handleSkillMatch,
    receiveSkillList,
    showInlineImproves,
    toggleInlineImproves,
    addSkill,
    updateSkillCount,
    deleteSkill,
    announceModeRef,
    announcePetModeRef,
  } = useSkillTracker(sendCommandRef, processorRef, terminalRef, dataStore, writeSkillNoteRef);
  const skillDataRef = useLatestRef(skillData);

  // Chat messages — scoped to the active character (see refs declared above)
  const {
    messages: chatMessages,
    filters: chatFilters,
    mutedSenders,
    soundAlerts: chatSoundAlerts,
    newestFirst: chatNewestFirst,
    hideOwnMessages: chatHideOwnMessages,
    handleChatMessage,
    setAllFilters: setAllChatFilters,
    toggleSoundAlert: toggleChatSoundAlert,
    toggleNewestFirst: toggleChatNewestFirst,
    toggleHideOwnMessages: toggleChatHideOwnMessages,
    pingEvery: chatPingEvery,
    pingLanguages: chatPingLanguages,
    hiddenLanguages: chatHiddenLanguages,
    setPingEveryLanguage,
    togglePingLanguage,
    addPingLanguage,
    toggleHiddenLanguage,
    forgetLanguage,
    muteSender,
    unmuteSender,
    updateSender,
    outgoingMessages,
    deleteMessage,
    addOutgoingMessage,
    deleteOutgoingMessage,
  } = useChatMessages(
    activeCharacter,
    appSettings.chatHistorySize,
    chatNotificationsRef,
    soundLibraryRef,
    chatGaggedNpcsRef
  );
  addOutgoingMessageRef.current = addOutgoingMessage;
  handleChatMessageRef.current = handleChatMessage;
  const mutedSendersRef = useLatestRef(mutedSenders);

  // Auto-caster tuning (power steps, weight item/container/steps) — per character
  useAutoCasterConfig(dataStore, activeCharacter, autoCasterRef.current);
  useEngineConfig(dataStore, activeCharacter, maxAura, 'maxaura.json', sanitizeMaxAura);
  useEngineConfig(
    dataStore,
    activeCharacter,
    autoInscriberRef.current,
    'autoinscribe.json',
    sanitizeInscriberConfig
  );
  autoInscriberRef.current.aura = () => auraRef.current;
  useEngineConfig(
    dataStore,
    activeCharacter,
    autoRefreshRef.current,
    'autorefresh.json',
    sanitizeRefreshConfig
  );
  useEngineConfig(
    dataStore,
    activeCharacter,
    autoPowercastRef.current,
    'autopowercast.json',
    sanitizePowercastConfig
  );
  useEngineConfig(
    dataStore,
    activeCharacter,
    autoChannelRef.current,
    'autochannel.json',
    sanitizeChannelConfig
  );
  autoChannelRef.current.aura = () => auraRef.current;
  autoChannelRef.current.castCost = () => skillDataRef.current.skills['spell casting']?.count ?? 0;

  // Command history — also scoped to the active character
  const {
    commandHistory,
    handleHistoryChange: rawHistoryChange,
    pinnedCommands,
    togglePinned,
  } = useCommandHistory(dataStore, activeCharacter);
  const handleHistoryChange = useCallback(
    (history: string[]) => {
      rawHistoryChange(history);
      tauriInvoke?.('broadcast_companion_history', { history });
    },
    [rawHistoryChange]
  );

  // Broadcast command history to companion whenever it changes (including when
  // it swaps to another character's)
  useEffect(() => {
    // Wait for a character before pushing anything — but once one is active,
    // an empty history is worth sending, so the companion clears when you
    // switch to a character who has none.
    if (!activeCharacter) return;
    tauriReady.then(() => {
      tauriInvoke?.('broadcast_companion_history', { history: commandHistory });
    });
  }, [commandHistory, activeCharacter]);

  // Keep announce mode refs in sync with settings
  announceModeRef.current = appSettings.announceMode;
  announcePetModeRef.current = appSettings.announcePetMode;

  const chooseMovementMode = useCallback(
    (mode: MovementMode) => {
      // At once: a button's next line may be a direction
      movementModeRef.current = mode;
      setMovementMode(mode);
      writeToTerm(`\x1b[36m[Movement mode: ${movementModeLabel(mode)}]\x1b[0m\r\n`);
    },
    [movementModeRef, writeToTerm]
  );
  const cycleMovementMode = useCallback(() => {
    const hasSneaking = !!skillDataRef.current.skills['sneaking'];
    chooseMovementMode(getNextMode(movementModeRef.current, hasSneaking));
  }, [skillDataRef, movementModeRef, chooseMovementMode]);

  // Improve counter hook
  const onCounterAutoToggle = useCallback<CounterAutoToggle>(
    (names, action) => {
      const what = action === 'paused' ? 'paused: disconnected' : 'resumed';
      for (const name of names) {
        writeToTermRef.current(`\x1b[36m[Counter "${name}" ${what}]\x1b[0m\r\n`);
      }
    },
    [writeToTermRef]
  );
  const onCounterPeriodEnd = useCallback<CounterPeriodEnd>(
    (counter, imps, activeMs) => {
      const note = periodNote(counter, imps, activeMs);
      writeToTermRef.current(`\x1b[36m[${note}]\x1b[0m\r\n`);
    },
    [writeToTermRef]
  );
  const improveCounters = useImproveCounters(
    activeCharacter,
    loggedIn,
    onCounterAutoToggle,
    onCounterPeriodEnd
  );
  const { handleCounterMatch } = improveCounters;

  // In-game clock (also pushed to the Mobile Companion header)
  const companionGameClock = useGameClock();
  const companionServer = useCompanionServer(
    appSettings.companionEnabled,
    appSettings.companionPort
  );
  const handleCounterMatchRef = useLatestRef(handleCounterMatch);
  const improveCountersRef = useLatestRef(improveCounters);

  // Alias system
  const aliasState = useAliases(dataStore, activeCharacter);
  const { merged: mergedAliases, enableSpeedwalk } = aliasState;
  const mergedAliasesRef = useLatestRef(mergedAliases);
  const enableSpeedwalkRef = useLatestRef(enableSpeedwalk);
  const activeCharacterRef = useLatestRef(activeCharacter);
  const commandSeparatorRef = useLatestRef(appSettings.commandSeparator);
  /** What a typed line, or one a script or button sends, comes to with the aliases */
  const expandLine = useCallback(
    (input: string, exclude?: Set<string>) =>
      expandInput(input, mergedAliasesRef.current, {
        enableSpeedwalk: enableSpeedwalkRef.current,
        activeCharacter: activeCharacterRef.current,
        separator: commandSeparatorRef.current,
        excludeAliasIds: exclude,
        onAlias: (alias) => automationRuns.went('alias', alias.id),
      }).commands,
    [mergedAliasesRef, enableSpeedwalkRef, activeCharacterRef, commandSeparatorRef]
  );

  // Variable system
  const variableState = useVariables(dataStore, activeCharacter);
  const {
    mergedVariables,
    newestRef: mergedVariablesRef,
    setVariable: setVar,
    deleteVariableByName,
    loadedFor: variablesLoadedFor,
  } = variableState;
  const setVarRef = useLatestRef(setVar);
  // Toggle buttons show the step the game says they are on
  followToggleButtonsRef.current = (line) => {
    for (const { toggle } of quickButtonsCRUD.items) {
      const step = toggle ? stepSaidBy(toggle, line) : null;
      if (!toggle || step === null) continue;
      setVar(toggle.variable, String(step), 'character');
    }
  };
  /** And the one whose command was given without them */
  const doneByRef = useLatestRef((command: string) => {
    for (const { toggle } of quickButtonsCRUD.items) {
      const step = toggle && stepThatDoes(toggle, command, getVariableByName(toggle.variable));
      if (toggle && step != null) setVar(toggle.variable, String(step), 'character');
    }
  });
  // The movement mode changes in many ways (a key, the phone, a lost connection)
  // and starts at walking, whatever a button showed when the program was closed
  useEffect(() => {
    if (!variablesLoadedFor) return;
    for (const word of MODE_WORDS[movementMode]) doneByRef.current(`/movemode ${word}`);
  }, [movementMode, variablesLoadedFor, quickButtonsCRUD.items, doneByRef]);
  // So do the /auto commands, which also end by themselves
  const followAutosRef = useLatestRef(() => {
    const autos: [string, boolean][] = [
      ['/autoinscribe', autoInscriberRef.current.getState().active],
      ['/autocast', autoCasterRef.current.getState().active],
      ['/autoconc', autoConcRef.current.getState().active],
      ['/autostudy', autoStudyRef.current.getState().active],
      ['/autorefresh', autoRefreshRef.current.getState().active],
      ['/autopowercast', autoPowercastRef.current.getState().active],
      ['/autochannel', autoChannelRef.current.getState().active],
    ];
    for (const { toggle } of quickButtonsCRUD.items) {
      if (!toggle) continue;
      for (const [command, on] of autos) {
        const now = mergedVariablesRef.current.find(
          (v) => v.name.toLowerCase() === toggle.variable.toLowerCase() && v.enabled
        );
        const step = stepThatRuns(toggle, command, on, now?.value ?? '');
        if (step !== null) setVar(toggle.variable, String(step), 'character');
      }
    }
  });
  useEffect(() => {
    if (variablesLoadedFor) followAutosRef.current();
  }, [
    inscriberState.active,
    casterState.active,
    concState.active,
    studyState.active,
    refreshState.active,
    powercastState.active,
    channelState.active,
    variablesLoadedFor,
    quickButtonsCRUD.items,
    followAutosRef,
  ]);
  const deleteVariableByNameRef = useLatestRef(deleteVariableByName);

  const getVariableByName = useMemo(() => variableReader(mergedVariables), [mergedVariables]);

  // Trigger system
  const triggerState = useTriggers(dataStore, activeCharacter);
  const { merged: mergedTriggers } = triggerState;
  const mergedTriggersRef = useLatestRef(mergedTriggers);
  const triggerRunnerRef = useRef<CommandRunner>({
    send: async () => {},
    echo: () => {},
    expand: () => [],
    runAlias: async () => {},
    setVar: () => {},
    convert: () => {},
    getVariables: () => [],
    getSkillCount: () => 0,
    findSkill: () => '',
    readFile: async () => '',
    writeFile: async () => {},
    playSound: () => {},
    enableTimer: () => {},
    disableTimer: () => {},
    enableTrigger: () => {},
    disableTrigger: () => {},
    enableAlias: () => {},
    disableAlias: () => {},
    enableTriggerGroup: () => {},
    disableTriggerGroup: () => {},
    enableAliasGroup: () => {},
    disableAliasGroup: () => {},
    enableTimerGroup: () => {},
    disableTimerGroup: () => {},
    getGameTime: () => ({ hour: 0, timeOfDay: '', date: '', holiday: null }),
    getCounter: () => null,
    getMovementMode: () => 'normal',
    setMovementMode: () => {},
    isMuted: () => false,
  });

  // Global script system
  const { script: globalScript, saveScript: saveGlobalScript } = useGlobalScript(dataStore);
  const globalScriptRef = useLatestRef(globalScript);

  // Timer system
  const timerState = useTimers(dataStore, activeCharacter);
  const { merged: mergedTimers } = timerState;
  const timerStateRef = useLatestRef(timerState);
  // Toggle buttons that switch a timer follow when it is switched without them
  const timersOnRef = useRef(new Map<string, boolean>());
  const quickButtonsRef = useLatestRef(quickButtonsCRUD.items);
  const getVariableByNameRef = useLatestRef(getVariableByName);
  useEffect(() => {
    const before = timersOnRef.current;
    timersOnRef.current = new Map(mergedTimers.map((t) => [t.id, t.enabled]));
    for (const timer of mergedTimers) {
      const was = before.get(timer.id);
      if (was === undefined || was === timer.enabled) continue;
      for (const { toggle } of quickButtonsRef.current) {
        const step =
          toggle &&
          stepThatSwitches(
            toggle,
            timer.name,
            timer.enabled,
            getVariableByNameRef.current(toggle.variable)
          );
        if (toggle && step != null) setVarRef.current(toggle.variable, String(step), 'character');
      }
    }
  }, [mergedTimers, quickButtonsRef, getVariableByNameRef, setVarRef]);
  const triggerStateRef = useLatestRef(triggerState);
  const aliasStateRef = useLatestRef(aliasState);

  /** Saved ones the engines leave out, told once each */
  const leftOutToldRef = useRef(new Set<string>());
  useEffect(() => {
    const told = leftOutToldRef.current;
    const tell = (kind: AutoKind, items: (Alias | Trigger)[]) => {
      for (const item of leftOut(items)) {
        const key = `${item.id} ${item.pattern}`;
        if (told.has(key)) continue;
        told.add(key);
        writeToTerm(
          `\x1b[31m[The ${kind} "${itemTitle(kind, item)}" is not used: its regex could freeze DartForge]\x1b[0m\r\n`
        );
      }
    };
    tell('trigger', mergedTriggers);
    tell('alias', mergedAliases);
  }, [mergedTriggers, mergedAliases, writeToTerm]);

  /** Over the engine's limit, at most every ten seconds */
  const skippedToldAtRef = useRef(0);
  tellSkippedRef.current = () => {
    if (Date.now() - skippedToldAtRef.current < 10_000) return;
    skippedToldAtRef.current = Date.now();
    writeToTerm(
      '\x1b[31m[Triggers: more than 50 went off within a second, so some were left out]\x1b[0m\r\n'
    );
  };

  // Context menu → trigger panel integration
  const { setTriggerPrefill, put: putTrigger } = triggerState;
  const handleAddToTrigger = useCallback(
    (line: string) => {
      leavePanel('triggers', () => {
        setTriggerPrefill({ pattern: line.trim() });
        setActivePanel('triggers');
      });
    },
    [setTriggerPrefill]
  );

  const handleGagLine = useCallback(
    (line: string) => {
      // Without the spaces around it, which patterns never keep
      const pattern = line.trim();
      if (!pattern) return;
      putTrigger(
        { ...newTrigger(), id: newId(), pattern, matchMode: 'substring', group: 'Gags', gag: true },
        'global'
      );
      writeToTerm(`\x1b[90m[Gag trigger created for: ${pattern}]\x1b[0m\r\n`);
    },
    [putTrigger, writeToTerm]
  );

  // Context menu → notes panel integration
  const { appendToNotes } = useNotesContext();
  const handleOpenInNotes = useCallback(
    (text: string) => {
      appendToNotes(text);
      leavePanel('notes', () => setActivePanel('notes'));
    },
    [appendToNotes]
  );

  // Signature mapping system
  const signatureState = useSignatureMappings(dataStore, activeCharacter);

  // Who title mapping system
  const whoTitleState = useWhoTitleMappings(dataStore, activeCharacter);
  const { resolveSignature } = signatureState;

  // Names in chat take the color they have on the who list
  const nameColors = useNameColors(dataStore);
  const { learnWho } = nameColors;
  useEffect(() => {
    if (whoSnapshot) learnWho(whoSnapshot.players);
  }, [whoSnapshot, learnWho]);
  const resolveSignatureRef = useLatestRef(resolveSignature);

  // Castles, guilds and the people in them
  const social = useSocial(dataStore, whoSnapshot, whoTitleState.resolveTitle);
  socialFeedLineRef.current = social.feedLine;

  // What the tellers say of the player's money
  const {
    banks,
    feedLine: bankFeedLine,
    feedRoom: bankFeedRoom,
  } = useBank(dataStore, activeCharacter);
  bankFeedLineRef.current = bankFeedLine;

  // Each powercast, and whether spell casting improved
  const {
    journal: powercastJournal,
    noteSent: notePowercast,
    feedLine: powercastFeedLine,
  } = usePowercasts(dataStore, activeCharacter);
  powercastFeedLineRef.current = powercastFeedLine;
  const powercastJournalRef = useLatestRef(powercastJournal);

  const {
    stats,
    feedLine: statsFeedLine,
    setUsual: setUsualStats,
  } = useStats(dataStore, activeCharacter);
  const [personToShow, setPersonToShow] = useState<string | null>(null);
  const socialValue = useMemo(
    () => ({ book: social.book, change: social.change, forget: social.forget }),
    [social.book, social.change, social.forget]
  );

  // Map tracker — hex wilderness automapper
  const mapSendDirection = useCallback(async (dir: string) => {
    await triggerRunnerRef.current.send(dir);
  }, []);
  const mapEcho = useCallback(
    (message: string) => {
      // Map events fire mid-chunk (while the output filter is still processing
      // the incoming data), so a direct write would land BEFORE the chunk's
      // own text — e.g. "[Map] Arrived." printing inside the hex art. Defer
      // one macrotask so the echo prints after the survey block fully renders.
      setTimeout(() => {
        writeToTermRef.current(`\x1b[38;5;179m${message}\x1b[0m\r\n`);
      }, 0);
    },
    [writeToTermRef]
  );
  // Walks hold their steps while the action blocker holds sends (a cast)
  const mapSendsHeld = useCallback(
    () => actionBlockingEnabledRef.current && actionBlockerRef.current.blocked,
    [actionBlockingEnabledRef, actionBlockerRef]
  );
  const mapTracker = useMapTracker(
    dataStore,
    activeCharacter,
    mapSendDirection,
    mapEcho,
    appSettings.doorKeys,
    appSettings.townMapperEnabled,
    mapSendsHeld
  );
  const mapFeedLineRef = useLatestRef(mapTracker.feedLine);
  const mapTrackCommandRef = useLatestRef(mapTracker.trackCommand);
  const doorAheadRef = useLatestRef(mapTracker.doorAhead);
  const withDoorWordRef = useLatestRef(mapTracker.withDoorWord);
  const mapBeginCharacterRef = useLatestRef(mapTracker.beginCharacter);
  const mapNoteLoginRef = useLatestRef(mapTracker.noteLogin);
  const mapFeedGmcpRef = useLatestRef(mapTracker.feedGmcp);

  // Loadout tracker — hands/worn state from output + outgoing commands.
  // refreshEquipRef is filled in after useTimerEngines mounts; the tracker
  // uses it to auto-verify hands (silent gagged eq) after delta events.
  const refreshEquipRef = useRef<(() => void) | null>(null);
  const loadout = useLoadout(dataStore, activeCharacter, sendCommandRef, refreshEquipRef);
  const loadoutFeedLineRef = useLatestRef(loadout.feedLine);
  const loadoutTrackCommandRef = useLatestRef(loadout.trackCommand);

  // Allocation tracker
  const allocState = useAllocations(allocSendRef, dataStore, activeCharacter, (text) =>
    writeToTermRef.current?.(`\x1b[31m[${text}]\x1b[0m\r\n`)
  );
  const setupLog = useSetupLog(dataStore, activeCharacter, allocState.held);
  const allocStateRef = useLatestRef(allocState);
  const handleAllocParseRef = useLatestRef(allocState.handleAllocParse);
  const handleMagicParseRef = useLatestRef(allocState.handleMagicParse);
  const allocParserRef = useRef<AllocLineParser | null>(null);
  if (!allocParserRef.current) {
    allocParserRef.current = new AllocLineParser();
  }
  const magicParserRef = useRef<MagicLineParser | null>(null);
  if (!magicParserRef.current) {
    magicParserRef.current = new MagicLineParser();
  }

  // Wire up deferred flush so the parser can fire handleAllocParse via timeout.
  useEffect(() => {
    allocParserRef.current?.setFlushCallback((result) => {
      handleAllocParseRef.current(result);
    });
  }, [handleAllocParseRef]);

  // Keep OutputFilter's activeCharacter in sync for chat own-message detection
  useEffect(() => {
    if (outputFilterRef.current) {
      outputFilterRef.current.activeCharacter = activeCharacter;
    }
  }, [activeCharacter]);

  // Keep OutputFilter's signature resolver in sync
  useEffect(() => {
    if (outputFilterRef.current) {
      outputFilterRef.current.signatureResolver = (msg) => resolveSignatureRef.current(msg);
    }
  }, [resolveSignatureRef]);

  // Session logging ref (populated after useMudConnection provides passwordMode)
  const logOutputRef = useRef<((data: string) => void) | null>(null);
  const logCommandRef = useRef<((cmd: string) => void) | null>(null);
  const logSentRef = useRef<((cmd: string) => void) | null>(null);
  const logGmcpRef = useRef<((p: GmcpPayload) => void) | null>(null);

  // The GMCP login vitals in place of hp and score: the status bar
  // takes the first Char.Vitals after login. If none comes, hp and score go
  // out after all.
  const gmcpVitalsWaitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastGmcpVitalsRef = useRef<{ data: string; at: number } | null>(null);
  /** Health levels whose color `hp` was sent for, this connection */
  const healthColorAskedRef = useRef(new Set<string>());
  /**
   * GMCP's health, in the game's words but without its color. When no line
   * has shown the color yet, a hidden `hp` gets it (once per level).
   */
  const applyGmcpHealth = useCallback(
    (match: HealthMatch) => {
      const asked = healthColorAskedRef.current;
      if (updateHealthRef.current(match) || asked.has(match.level.key)) return;
      asked.add(match.level.key);
      backgroundChecksRef.current.request('hp', () => {
        outputFilterRef.current?.startVitalsSync({ score: false });
        sendCommandRef.current?.('hp');
      });
    },
    [updateHealthRef]
  );
  const applyGmcpVitals = useCallback(
    (data: string): boolean => {
      const v = parseGmcpVitals(data);
      if (!v) return false;
      if (v.health) applyGmcpHealth(v.health);
      if (v.concentration) updateConcentrationRef.current(v.concentration);
      if (v.aura) updateAuraRef.current(v.aura);
      if (v.hunger) updateHungerRef.current(v.hunger);
      if (v.thirst) updateThirstRef.current(v.thirst);
      if (v.movement) updateMovementRef.current(v.movement);
      if (v.encumbrance) updateEncumbranceRef.current(v.encumbrance);
      return true;
    },
    [
      applyGmcpHealth,
      updateConcentrationRef,
      updateAuraRef,
      updateHungerRef,
      updateThirstRef,
      updateMovementRef,
      updateEncumbranceRef,
    ]
  );
  const stopGmcpVitalsWait = useCallback(() => {
    if (gmcpVitalsWaitRef.current) clearTimeout(gmcpVitalsWaitRef.current);
    gmcpVitalsWaitRef.current = null;
  }, []);
  const awaitGmcpLoginVitals = useCallback(() => {
    stopGmcpVitalsWait();
    const last = lastGmcpVitalsRef.current;
    if (last && Date.now() - last.at < GMCP_LOGIN_VITALS_FRESH_MS && applyGmcpVitals(last.data)) {
      return;
    }
    gmcpVitalsWaitRef.current = setTimeout(() => {
      gmcpVitalsWaitRef.current = null;
      backgroundChecksRef.current.request('score', () => {
        // The login sync's gag has run out by now
        outputFilterRef.current?.startVitalsSync({ score: true });
        for (const cmd of LOGIN_VITALS_COMMANDS) sendCommandRef.current?.(cmd);
      });
    }, GMCP_LOGIN_VITALS_WAIT_MS);
  }, [stopGmcpVitalsWait, applyGmcpVitals]);
  useEffect(() => stopGmcpVitalsWait, [stopGmcpVitalsWait]);

  // Each body part's condition, as the game reports it (lib/gmcpBody.ts)
  const [body, setBody] = useState<BodyState | null>(null);
  const bodyPollRef = useRef<BodyPoll | null>(null);
  /** The character this connection is for, from Char.Base */
  const gmcpNameRef = useRef<string | null>(null);
  /** Own improvements come as text and as GMCP (Char.Improve): each once */
  const improveTwinsRef = useRef(new TwinFilter());

  const onGmcp = useCallback(
    (p: GmcpPayload) => {
      logGmcpRef.current?.(p);
      // Room.Info: both mappers (it follows its room's text in the stream)
      mapFeedGmcpRef.current(p);
      bodyPollRef.current?.received(p.package);
      bodyFight.feedGmcp(p.package, p.data);
      if (p.package === 'Char.Body') {
        const next = parseBody(p.data);
        if (next) setBody(keepIfEqual(next));
      } else if (p.package === 'Room.Info') {
        bankFeedRoom(p.data);
      } else if (p.package === 'Char.Base') {
        gmcpNameRef.current = parseCharName(p.data);
      } else if (p.package === 'Char.Skills.List') {
        receiveSkillList(gmcpNameRef.current, parseSkillList(p.data));
      } else if (p.package === 'Comm.Channel.Text') {
        outputFilterRef.current?.gmcpChat(p.data);
      } else if (p.package === 'Char.Improve') {
        const improve = parseImprove(p.data, gmcpNameRef.current);
        if (improve) {
          const { skill, rank } = improve;
          if (!improveTwinsRef.current.isTwin('gmcp', skill)) {
            babelRunRef.current?.improved(skill);
            handleSkillMatch({ type: 'self-improve', skill });
            handleCounterMatchRef.current({ type: 'self-improve', skill });
          }
          if (rank) handleSkillMatch({ type: 'shown-skill', skill, level: rank.toLowerCase() });
        }
      }
      if (p.package !== 'Char.Vitals') return;
      lastGmcpVitalsRef.current = { data: p.data, at: Date.now() };
      if (gmcpVitalsWaitRef.current) {
        if (applyGmcpVitals(p.data)) stopGmcpVitalsWait();
      } else if (loggedInRef.current) {
        // Health and aura keep following it: the game doesn't print every
        // change (an aura that comes back is often not told)
        const v = parseGmcpVitals(p.data);
        if (v?.health) applyGmcpHealth(v.health);
        if (v?.aura) {
          updateAuraRef.current(v.aura);
          autoInscriberRef.current.vitalsChanged();
          autoPowercastRef.current.vitalsChanged();
          autoChannelRef.current.vitalsChanged();
        }
      }
    },
    [
      bodyFight,
      applyGmcpVitals,
      applyGmcpHealth,
      updateAuraRef,
      autoInscriberRef,
      autoPowercastRef,
      autoChannelRef,
      loggedInRef,
      stopGmcpVitalsWait,
      mapFeedGmcpRef,
      bankFeedRoom,
      receiveSkillList,
      handleSkillMatch,
      handleCounterMatchRef,
    ]
  );
  /**
   * Where a command goes out to the MUD past the action blocker: the direct
   * path and every release of commands the blocker held (its automatic
   * flush, /unblock). The mapper and the loadout tracker track it here
   * (after the movement mode: "lead n"), and the session log records it as
   * sent, so a replay tracks the commands the live mapper tracked: walk
   * steps and door sequences, trigger and timer sends, the login sync —
   * none of which the typed-input log line shows. (A few built-ins send raw
   * past all of this — ctx.sendCommand: the auto-inscribe / auto-cast /
   * auto-conc loops' own commands, /show — none a move: untracked and
   * unlogged, as before.)
   */
  const sendReleasedRef = useRef<(cmd: string) => Promise<boolean>>(async () => false);

  // Process output chunks through the skill detection pipeline + buffer for tab completion
  const onOutputChunk = useCallback(
    (data: string) => {
      logOutputRef.current?.(data);

      const matches = processorRef.current?.processChunk(data);
      if (!matches) return;
      for (const match of matches) {
        if (match.type === 'self-improve' && improveTwinsRef.current.isTwin('text', match.skill)) {
          continue;
        }
        if (match.type === 'self-improve') babelRunRef.current?.improved(match.skill);
        improveLineRef.current = match.line;
        handleSkillMatch(match);
        improveLineRef.current = null;
        handleCounterMatchRef.current(match);
      }

      // Buffer recent lines for tab completion. Mutate the existing array in
      // place (newest-first, capped) rather than allocating a fresh array on
      // every output chunk — same contents/order, far less GC churn under spam.
      const stripped = stripAnsi(data);
      const lines = stripped.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length > 0) {
        const recent = recentLinesRef.current;
        recent.unshift(...lines);
        if (recent.length > MAX_RECENT_LINES) recent.length = MAX_RECENT_LINES;
      }
    },
    [handleSkillMatch, handleCounterMatchRef]
  );

  const onCharacterName = useCallback(
    (name: string, late?: boolean) => {
      // Synchronous, from the login line, before the rest of the login chunk
      // is filtered: the map stores switch to this character now. Waiting for
      // setActiveCharacter (a settings write, then a render, then the map
      // read) let the login burst's first room block land in the previous
      // character's map.
      setNamed(true);
      if (late && name.toLowerCase() === activeCharacterRef.current?.toLowerCase()) return;
      mapBeginCharacterRef.current(name);
      setActiveCharacter(name);
      if (late) mapNoteLoginRef.current(false);
    },
    [mapBeginCharacterRef, mapNoteLoginRef, activeCharacterRef, setActiveCharacter]
  );

  const statsCheckEnabledRef = useLatestRef(appSettings.statsCheckEnabled);
  const autoLoginActiveSlotRef = useLatestRef(autoLoginActiveSlot);
  const transport = useTransport();
  const onLogin = useCallback(
    (restored: boolean, resumed?: boolean) => {
      // A new server session: the town map's localizer starts over (a webview
      // reload that picked the live session back up is no new session)
      if (!restored) mapNoteLoginRef.current(resumed ?? false);
      else setNamed(true);
      stillInRef.current = restored || !!resumed;
      const sendLoginCommands = (gmcpVitals: boolean) => {
        const stats = statsCheckEnabledRef.current;
        outputFilterRef.current?.startSync({ vitals: !gmcpVitals, stats, login: !restored });
        for (const cmd of LOGIN_COMMANDS) {
          if (!stats && cmd === STATS_COMMAND) continue;
          if (gmcpVitals && LOGIN_VITALS_COMMANDS.has(cmd)) continue;
          sendCommandRef.current?.(cmd);
        }
        if (gmcpVitals) awaitGmcpLoginVitals();
      };
      // With GMCP on, the vitals come by themselves at login. (A reload
      // that picked the session back up gets no login vitals.)
      if (!restored && transport.gmcpStatus) {
        transport
          .gmcpStatus()
          .catch(() => false)
          .then(sendLoginCommands);
      } else {
        sendLoginCommands(false);
      }
      setLoggedIn(true);
      // A full login gets the body and the skill list by itself. One the game
      // resumed may not, nor get updates; a reload lost what came before.
      if ((resumed || restored) && transport.sendGmcp) {
        const send = (message: string) => void transport.sendGmcp?.(message).catch(() => {});
        send('Char.Skills.Get');
        bodyPollRef.current?.stop();
        bodyPollRef.current = new BodyPoll(
          () => send('Char.Body.Get'),
          () => setBody(null)
        );
        bodyPollRef.current.start();
      }
      // A reload that picked the live session back up isn't a new login, so
      // it doesn't move the character switch cooldown.
      if (restored) return;
      // Someone just connected: a script's idle time counts from here, not from
      // the last command before (the day before, say)
      stampUserInput();
      // Record login timestamp for character switch cooldown
      appSettings.updateLastLoginTimestamp(Date.now());
      appSettings.updateLastLoginSlot(autoLoginActiveSlotRef.current);
    },
    [
      appSettings,
      autoLoginActiveSlotRef,
      statsCheckEnabledRef,
      mapNoteLoginRef,
      transport,
      awaitGmcpLoginVitals,
    ]
  );

  // Broadcast post-gag output to companion WebSocket clients
  const onFilteredOutput = useCallback((data: string) => {
    tauriInvoke?.('broadcast_companion_output', { data });
  }, []);

  const {
    connected,
    passwordMode,
    skipHistory,
    sendCommand,
    reconnect,
    disconnect,
    statusMessage,
    loginWait,
  } = useMudConnection(
    terminalRef,
    debugModeRef,
    transport,
    onOutputChunk,
    onCharacterName,
    outputFilterRef,
    onLogin,
    autoLoginRef,
    onFilteredOutput,
    onGmcp
  );

  // Session logger
  const { logOutput, logCommand, logSent, logGmcp, currentLog } = useSessionLogger(
    appSettings.sessionLoggingEnabled,
    passwordMode,
    appSettings.timestampFormat,
    connected
  );
  logOutputRef.current = logOutput;
  logCommandRef.current = logCommand;
  logSentRef.current = logSent;
  logGmcpRef.current = logGmcp;

  const connectedRef = useLatestRef(connected);
  /** Another number after every connect and disconnect (CommandRunner.connection) */
  const connectionRef = useRef(0);

  const noteAutoKeepSent = useAutoKeep({
    character: connected && loggedIn && named ? activeCharacter : null,
    engines: {
      '/autoinscribe': autoInscriberRef.current,
      '/autocast': autoCasterRef.current,
      '/autoconc': autoConcRef.current,
      '/autostudy': autoStudyRef.current,
      '/autorefresh': autoRefreshRef.current,
      '/autopowercast': autoPowercastRef.current,
      '/autochannel': autoChannelRef.current,
    },
    stillIn: stillInRef,
    run: (command) => dispatchBuiltinCommand(command, builtinCtxRef.current),
    say: (text) => writeToTerm(`\x1b[36m[${text}]\x1b[0m\r\n`),
  });

  sendReleasedRef.current = async (asSaid: string) => {
    // "open w door" where it is a gate
    const command = withDoorWordRef.current(asSaid);
    backgroundChecksRef.current.noteSent(command);
    // Automapper — track outgoing movement commands (post movement-mode)
    mapTrackCommandRef.current(command);
    // Loadout — arm block captures / hold pairing for equipment commands
    loadoutTrackCommandRef.current(command);
    // Equip reply attribution — record equip sends in true send order so
    // the filter can tell background re-sync replies from the player's own
    outputFilterRef.current?.noteEquipCommand(command);
    // Session log: the command as sent (the typed line shows only the input)
    logSentRef.current?.(command);
    noteAutoKeepSent(command);
    autoChannelRef.current.noteSent(command);
    notePowercast(command, skillDataRef.current.skills['spell casting']?.count ?? 0);
    const sent = await sendCommand(command);
    if (sent) allocStateRef.current.followCommand(command);
    return sent;
  };

  // Wrap sendCommand with action blocker — all senders (timers, triggers,
  // skill tracker, allocations, user commands) go through this ref.
  // Commands the blocker held go out through sendReleasedRef when released.
  allocSendRef.current = async (command: string) => {
    const blocker = actionBlockerRef.current;
    // (Nobody is in to be busy: a wait begun here would hold back the login)
    const blocks = actionBlockingEnabledRef.current && loggedInRef.current;
    if (blocks && blocker.blocked) {
      // A bare Enter (sent as '') is no command: queued, every press piled
      // up another blank send to fire when the block ended
      if (!command.trim()) return;
      blocker.enqueue(command);
      writeToTerm(`\x1b[33mQUEUED: ${command}\x1b[0m\r\n`);
      return 'queued';
    }
    if (blocks) {
      const cat = blocker.shouldBlock(command);
      if (cat) blocker.block(cat);
    }
    return (await sendReleasedRef.current(command)) ? 'sent' : 'failed';
  };
  sendCommandRef.current = async (command: string) => {
    await allocSendRef.current?.(command);
  };

  // Keep trigger runner in sync for use in the output filter closure
  triggerRunnerRef.current = {
    send: async (text) => {
      // Dispatch built-in slash commands produced by triggers/aliases
      if (text.startsWith('/') && (await dispatchBuiltinCommand(text, builtinCtxRef.current)))
        return;
      // Apply movement mode to any bare direction commands (from triggers/aliases)
      const finalText =
        movementModeRef.current !== 'normal'
          ? applyMovementMode(text, movementModeRef.current)
          : text;
      await sendCommandRef.current?.(finalText);
    },
    echo: (text) => {
      writeToTerm(`\x1b[36m${text}\x1b[0m\r\n`);
    },
    expand: expandLine,
    runAlias: (alias, args, exclude, self) =>
      runAliasScript(
        alias,
        args,
        exclude,
        self,
        activeCharacterRef.current,
        globalScriptRef.current
      ),
    setVar: (name, value, scope) => {
      setVarRef.current(name, value, scope);
    },
    convert: (args) => {
      const parsed = parseConvertCommand(`/convert ${args}`);
      if (typeof parsed === 'string') {
        writeToTerm(`\x1b[31m[Convert] ${parsed}\x1b[0m\r\n`);
      } else {
        writeToTerm(`${formatMultiConversion(parsed)}\r\n`);
      }
    },
    getVariables: () => mergedVariablesRef.current,
    connection: () => connectionRef.current,
    getSkillCount: (name: string) => {
      const record = skillDataRef.current.skills[name.toLowerCase()];
      return record?.count ?? 0;
    },
    findSkill: (nickname) =>
      lookUpSkill(nickname, Object.keys(skillDataRef.current.skills)).name ?? '',
    readFile: async (path: string) => {
      if (!('__TAURI_INTERNALS__' in window)) {
        throw new Error('readFile is only available in the desktop app');
      }
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<string>('read_system_file', { path });
    },
    writeFile: async (path: string, content: string) => {
      if (!('__TAURI_INTERNALS__' in window)) {
        throw new Error('writeFile is only available in the desktop app');
      }
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('write_system_file', { path, content });
    },
    playSound: (id: number | string) => {
      soundLibraryRef.current.play(id);
    },
    enableTimer: (name) => switchByName(timerStateRef.current, name, true),
    disableTimer: (name) => switchByName(timerStateRef.current, name, false),
    enableTimerGroup: (group) => switchGroupByName(timerStateRef.current, group, true),
    disableTimerGroup: (group) => switchGroupByName(timerStateRef.current, group, false),
    enableTrigger: (name) => switchByName(triggerStateRef.current, name, true),
    disableTrigger: (name) => switchByName(triggerStateRef.current, name, false),
    enableTriggerGroup: (group) => switchGroupByName(triggerStateRef.current, group, true),
    disableTriggerGroup: (group) => switchGroupByName(triggerStateRef.current, group, false),
    enableAlias: (name) => switchByName(aliasStateRef.current, name, true),
    disableAlias: (name) => switchByName(aliasStateRef.current, name, false),
    enableAliasGroup: (group) => switchGroupByName(aliasStateRef.current, group, true),
    disableAliasGroup: (group) => switchGroupByName(aliasStateRef.current, group, false),
    getGameTime: () => {
      const hour = queryHour();
      return {
        hour,
        timeOfDay: getTimeOfDay(hour),
        date: formatDate(null, Reckoning.Common),
        holiday: getHoliday(null, Reckoning.Common),
      };
    },
    getCounter: (name: string) => {
      const ic = improveCountersRef.current;
      const lower = name.toLowerCase();
      const named = ic.newest().counters.filter((c) => c.name.toLowerCase() === lower);
      const counter = named.find((c) => !c.archived) ?? named[0];
      if (!counter) return null;
      return {
        status: counter.status,
        totalImps: counter.totalImps,
        elapsedMs: ic.getElapsedMs(counter),
        perMinute: ic.getPerMinuteRate(counter),
        perHour: ic.getPerHourRate(counter),
        skills: ic.getSkillsSorted(counter),
      };
    },
    getMovementMode: () => movementModeRef.current,
    isMuted: (name: string) => {
      const lower = name.trim().toLowerCase();
      return [...mutedSendersRef.current, ...chatGaggedNpcsRef.current].some(
        (n) => n.toLowerCase() === lower
      );
    },
    setMovementMode: (mode: string) => {
      const named = movementModeNamed(mode);
      if (named) chooseMovementMode(named);
    },
  };

  // What "Try it" in the automation panel may ask of the app: it only looks
  const triggerReads = useMemo<Reads>(() => {
    const runner = () => triggerRunnerRef.current;
    return {
      getVariables: () => runner().getVariables(),
      getSkillCount: (name) => runner().getSkillCount(name),
      findSkill: (nickname) => runner().findSkill(nickname),
      getGameTime: () => runner().getGameTime(),
      getCounter: (name) => runner().getCounter(name),
      getMovementMode: () => runner().getMovementMode(),
      isMuted: (name) => runner().isMuted(name),
      readFile: (path) => runner().readFile(path),
    };
  }, []);
  const playSoundByName = useCallback(
    (name: string) => soundLibraryRef.current.play(name),
    [soundLibraryRef]
  );

  // Post-sync commands — fire user-configured commands after login sync completes
  const postSyncEnabledRef = useLatestRef(postSyncEnabled);
  const postSyncCommandsRef = useLatestRef(postSyncCommands);
  useEffect(() => {
    if (!outputFilterRef.current) return;
    outputFilterRef.current.onLoginSynced = () => {
      if (!postSyncEnabledRef.current) return;
      const raw = postSyncCommandsRef.current.trim();
      if (!raw) return;
      writeToTerm('\x1b[90m[login commands]\x1b[0m\r\n');
      executeCommands(expandLine(raw), triggerRunnerRef.current);
    };
    return () => {
      if (outputFilterRef.current) outputFilterRef.current.onLoginSynced = null;
    };
  }, [postSyncEnabledRef, postSyncCommandsRef, writeToTerm, expandLine]);

  const keypadDoorsRef = useLatestRef(appSettings.keypadDoors);
  const doorKeysRef = useLatestRef(appSettings.doorKeys);
  // Command echo ref (used in handleSend callback)
  const commandEchoRef = useLatestRef(appSettings.commandEchoEnabled);
  const promptCharRef = useLatestRef(display.promptChar);
  const passwordModeRef = useLatestRef(passwordMode);
  const skipHistoryRef = useLatestRef(skipHistory);

  // What "/autocast on" and the like start again: with the power it has come to
  const autoLastRef = useRef(keepAutoLast(() => activeCharacterRef.current));
  useEffect(() => {
    const { active, spell, power, args } = casterState;
    if (active) autoLastRef.current.set('autocast', [spell, power, args].filter(Boolean).join(' '));
  }, [casterState]);
  useEffect(() => {
    const { active, spell, power, language } = inscriberState;
    const written = language ? ` in ${language}` : '';
    if (active) autoLastRef.current.set('autoinscribe', `${spell} ${power}${written}`);
  }, [inscriberState]);

  // Built-in command context (filled in below)
  const builtinCtxRef = useRef<BuiltinContext>(null!);

  // Built-in command context — avoids closing over dozens of refs in handleSend
  builtinCtxRef.current = {
    writeToTerm,
    sendCommand,
    gmcpTransport: transport,
    sendCommandViaRef: async () => sendCommandRef.current!,
    sendReleased: (cmd) => sendReleasedRef.current(cmd),
    runBackgroundChecks: () => backgroundChecksRef.current.runDue(),
    actionBlocker: actionBlockerRef.current,
    actionBlockingEnabled: () => actionBlockingEnabledRef.current,
    autoInscriber: autoInscriberRef.current,
    autoCaster: autoCasterRef.current,
    autoConc: autoConcRef.current,
    autoStudy: autoStudyRef.current,
    autoRefresh: autoRefreshRef.current,
    autoPowercast: autoPowercastRef.current,
    autoChannel: autoChannelRef.current,
    powercasts: () => powercastJournalRef.current,
    autoLast: autoLastRef.current,
    cycleMovementMode,
    setMovementMode: chooseMovementMode,
    movementMode: () => movementModeRef.current,
    doorAhead: (dir) => doorAheadRef.current(dir),
    appSettings: {
      announceMode: appSettings.announceMode,
      announcePetMode: appSettings.announcePetMode,
      autoConcAction: appSettings.autoConcAction,
      doorKeys: appSettings.doorKeys,
      updateAnnounceMode: (mode) => {
        appSettings.updateAnnounceMode(mode);
        doneByRef.current(`/announce ${mode}`);
      },
      updateAnnouncePetMode: appSettings.updateAnnouncePetMode,
      updateAutoConcAction: appSettings.updateAutoConcAction,
    },
    mergedVariables: () => mergedVariablesRef.current,
    setVar: (name, value, scope) => setVarRef.current(name, value, scope),
    deleteVariableByName: (name) => deleteVariableByNameRef.current(name),
    skillData: () => skillDataRef.current,
    vitals: () => ({ conc: concentrationRef.current, aura: auraRef.current }),
    improveCounters: () => improveCountersRef.current,
    counterValue: () => counterValueRef.current,
    alloc: () => allocStateRef.current,
    expandAndExecute: async (action) => {
      await executeCommands(expandLine(action), triggerRunnerRef.current);
    },
  };

  /** The door a step is going through: what is sent next waits for its commands to be out */
  const doorStepRef = useRef<Promise<void> | null>(null);
  /** A command of the player's: through the door, when it is a step and one is closed that way */
  const sendThroughDoors = useCallback(
    async (command: string) => {
      while (doorStepRef.current) await doorStepRef.current;
      const door = doorAheadRef.current(command);
      if (!door || door.open) return sendCommandRef.current?.(command);
      doorStepRef.current = (async () => {
        try {
          for (const cmd of throughDoor(door, command, doorKeysRef.current))
            await sendCommandRef.current?.(cmd);
        } finally {
          doorStepRef.current = null;
        }
      })();
      return doorStepRef.current;
    },
    [doorAheadRef, doorKeysRef]
  );

  // Alias-expanded send: preprocesses input through the alias engine
  const handleSend = useCallback(
    async (rawInput: string) => {
      const trimmed = rawInput.trim();

      // Command echo — write dimmed line to terminal before processing
      if (commandEchoRef.current && trimmed) {
        const pc = promptCharRef.current ?? '>';
        if (passwordModeRef.current) {
          writeToTerm(`\x1b[90m${pc} ******\x1b[0m\r\n`);
        } else {
          writeToTerm(`\x1b[90m${pc} ${rawInput}\x1b[0m\r\n`);
        }
      }

      // Session logging — log sent command
      if (trimmed) logCommandRef.current?.(rawInput);

      // Idle tracking — stamp on any keypress-driven send (even empty Enter)
      stampUserInput();

      // A name or a password is sent as typed: no alias, no ";;", no walking,
      // and not in the session log. (The name prompt still takes "/gmcp")
      if (passwordModeRef.current || (skipHistoryRef.current && !trimmed.startsWith('/'))) {
        await sendCommand(rawInput);
        return;
      }

      // Capture outgoing chat commands for the Outgoing tab
      // say/shout/ooc are direct commands; tell and sz are spells (cast tell, cast sz, cast skrydin's_zephyr)
      if (
        /^(say|'|shout|ooc)\b/i.test(trimmed) ||
        /^cast\s+(tell|t|sz|skyrdin'?s?_?zephyr)\b/i.test(trimmed)
      ) {
        addOutgoingMessageRef.current?.(trimmed);
      }

      // Dispatch built-in slash commands (/block, /autocast, /var, etc.)
      if (await dispatchBuiltinCommand(trimmed, builtinCtxRef.current)) return;

      // Movement mode — prepend direction prefix if active
      const effectiveInput =
        movementModeRef.current !== 'normal'
          ? applyMovementMode(rawInput, movementModeRef.current)
          : rawInput;

      const commands = expandLine(effectiveInput);
      const throughDoors =
        keypadDoorsRef.current && !commands.some((c) => c.type === 'send' && seesToDoor(c.text));
      await executeCommands(commands, {
        ...triggerRunnerRef.current,
        send: async (text) => {
          // Dispatch built-in slash commands produced by alias expansion
          if (text.startsWith('/') && (await dispatchBuiltinCommand(text, builtinCtxRef.current)))
            return;
          // Apply movement mode to any bare direction commands produced by alias expansion
          const finalText =
            movementModeRef.current !== 'normal'
              ? applyMovementMode(text, movementModeRef.current)
              : text;
          if (throughDoors) await sendThroughDoors(finalText);
          else await sendCommandRef.current?.(finalText);
        },
      });
    },
    [
      writeToTerm,
      commandEchoRef,
      promptCharRef,
      passwordModeRef,
      skipHistoryRef,
      sendCommand,
      movementModeRef,
      expandLine,
      keypadDoorsRef,
      sendThroughDoors,
    ]
  );

  useEffect(() => {
    connectionRef.current++;
  }, [connected]);

  // Turned off while something waits: nothing would ever let it go
  const { actionBlockingEnabled } = appSettings;
  useEffect(() => {
    if (!actionBlockingEnabled && actionBlockerRef.current.blocked)
      void dispatchBuiltinCommand('/unblock', builtinCtxRef.current);
  }, [actionBlockingEnabled, actionBlockerRef, builtinCtxRef]);

  // Clear logged-in state, reset trigger cooldowns, action blocker, and movement mode on disconnect
  useEffect(() => {
    if (!connected) {
      setLoggedIn(false);
      setNamed(false);
      dropRankChecks();
      resetTriggerCooldowns();
      sayNotSent(actionBlockerRef.current.getState().queue);
      actionBlockerRef.current.reset();
      backgroundChecksRef.current.reset();
      healthColorAskedRef.current.clear();
      autoInscriberRef.current.reset();
      autoCasterRef.current.reset();
      autoConcRef.current.reset();
      autoStudyRef.current.reset();
      autoRefreshRef.current.reset();
      autoPowercastRef.current.reset();
      autoChannelRef.current.reset();
      npcGagTrackerRef.current.reset();
      setMovementMode('normal');
      setWhoSnapshot(null);
      bodyPollRef.current?.stop();
      gmcpNameRef.current = null;
      setBody(null);
      bankFeedRoom('');
      bodyFight.reset();
      // The next character has vitals of its own
      stopGmcpVitalsWait();
      lastGmcpVitalsRef.current = null;
      clearHealth();
      clearConcentration();
      clearNeeds();
      clearAura();
      clearEncumbrance();
      clearMovement();
      clearAlignment();
    }
  }, [
    connected,
    dropRankChecks,
    sayNotSent,
    stopGmcpVitalsWait,
    clearHealth,
    clearConcentration,
    clearNeeds,
    clearAura,
    clearEncumbrance,
    clearMovement,
    clearAlignment,
    bankFeedRoom,
    bodyFight,
    actionBlockerRef,
    autoInscriberRef,
    autoCasterRef,
    autoConcRef,
    autoStudyRef,
    autoRefreshRef,
    autoPowercastRef,
    autoChannelRef,
  ]);

  const toggleDebug = useCallback(() => {
    debugModeRef.current = !debugModeRef.current;
    setDebugMode(debugModeRef.current);
  }, []);
  const look = useMemo(
    () => ({
      theme,
      onColor: updateColor,
      onAllColorsBack: resetColors,
      display,
      onDisplay: updateDisplay,
      colorNames: debugMode,
      onColorNames: toggleDebug,
    }),
    [theme, updateColor, resetColors, display, updateDisplay, debugMode, toggleDebug]
  );

  const toggleCompactClock = useCallback(
    () => toggleCompactReadout('clock'),
    [toggleCompactReadout]
  );

  const toggleFilter = useCallback((key: keyof FilterFlags) => {
    setFilterFlags((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const reorderStatusBar = useCallback(
    (newOrder: StatusReadoutKey[]) => {
      setStatusBarOrder(newOrder);
      dataStore.set('settings.json', 'statusBarOrder', newOrder).catch(console.error);
    },
    [dataStore]
  );

  // Quick buttons and macros CRUD managed by usePersistedCRUD hooks (declared above)

  const setCharacterVariable = useCallback(
    (name: string, value: string) => setVarRef.current(name, value, 'character'),
    [setVarRef]
  );
  /** Toggles whose commands wait: dropped, they go back to the step before */
  const heldTogglesRef = useRef<HeldToggle[]>([]);
  useEffect(() => {
    const blocker = actionBlockerRef.current;
    blocker.onDropped = (commands) => {
      allocStateRef.current.commandsDropped(commands);
      const { back, left } = droppedToggles(heldTogglesRef.current, commands);
      heldTogglesRef.current = left;
      /** What was put back here: the variables themselves follow later */
      const values = new Map<string, string>();
      for (const t of back) {
        const name = t.variable.toLowerCase();
        const now =
          values.get(name) ??
          mergedVariablesRef.current.find((v) => v.enabled && v.name.toLowerCase() === name)?.value;
        // (Unless it moved on by itself since)
        if (now !== t.to) continue;
        setVarRef.current(t.variable, t.from, 'character');
        values.set(name, t.from);
      }
    };
    return () => {
      blocker.onDropped = null;
    };
  }, [actionBlockerRef, mergedVariablesRef, setVarRef, allocStateRef]);
  useEffect(() => {
    if (blockerState.queue.length === 0) heldTogglesRef.current = [];
  }, [blockerState]);

  const fireQuickButton = useCallback(
    async (
      body: string,
      bodyMode: 'commands' | 'script',
      toggleBtn?: QuickButton,
      toStep?: number,
      macro?: string
    ) => {
      // Quick button clicks are user activity — stamp idle tracker
      stampUserInput();
      const blocker = actionBlockerRef.current;
      let held: HeldToggle | null = null;

      // Toggle buttons: go to the next step (or the one asked for) and run its body
      if (toggleBtn?.toggle) {
        const t = toggleBtn.toggle;
        const currentVal = mergedVariablesRef.current.find(
          (v) => v.name.toLowerCase() === t.variable.toLowerCase() && v.enabled
        );
        const step = toStep ?? nextStep(t, currentVal?.value ?? '');
        ({ body, bodyMode } = toggleSteps(t)[step]);
        if (!connectedRef.current && bodyMode === 'commands' && goesToGame(body)) {
          writeToTerm(`\x1b[31m[Not connected: ${toggleBtn.label} stays as it is]\x1b[0m\r\n`);
          return;
        }
        held = {
          variable: t.variable,
          from: String(currentStep(t, currentVal?.value ?? '')),
          to: String(step),
          commands: [],
        };
        setVarRef.current(t.variable, String(step), 'character');
      }

      const waiting = blocker.queueLength;
      if (bodyMode === 'script') {
        await runScript(
          macro !== undefined
            ? { kind: 'macro', name: macro }
            : { kind: 'button', name: toggleBtn?.label ?? '' },
          body,
          aliasWords([], activeCharacterRef.current),
          triggerRunnerRef.current,
          globalScriptRef.current
        );
      } else {
        // Send each line through handleSend (gets alias expansion)
        for (const line of body.split('\n')) {
          const trimmed = line.trim();
          if (trimmed) await handleSend(trimmed);
        }
      }
      // (One that could not start leaves its button off)
      if (toggleBtn?.toggle) followAutosRef.current();
      if (held) {
        held.commands = blocker.getState().queue.slice(waiting);
        if (held.commands.length > 0) heldTogglesRef.current.push(held);
      }
    },
    [
      handleSend,
      writeToTerm,
      actionBlockerRef,
      connectedRef,
      activeCharacterRef,
      globalScriptRef,
      mergedVariablesRef,
      setVarRef,
      followAutosRef,
    ]
  );

  showPanelRef.current = (panel) => {
    const docked = (['left', 'right'] as const).find((side) =>
      (panelLayout[side] as Panel[]).includes(panel)
    );
    if (!docked) {
      togglePanel(panel);
      return;
    }
    if (foldedPanels.includes(panel as PinnablePanel)) toggleFold(panel as PinnablePanel);
    if (docked === 'left' ? leftIsCollapsed : rightIsCollapsed)
      (docked === 'left' ? expandLeft : expandRight)();
    // (An open slide-out lies over the right dock)
    if (docked === 'right') closePanel();
    requestAnimationFrame(() => pointOut(panel));
  };

  // Panel shortcuts: Ctrl+digit for the Panels group, Alt+letter for the rest
  // (see lib/panelShortcuts). User macro hotkeys run in the capture phase and win.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented) return;
      const panel = panelForKeyEvent(e);
      if (!panel) return;
      e.preventDefault();
      showPanel(panel);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [showPanel]);

  // Escape closes the open slide-out from anywhere and hands focus back to
  // the command input. A popover menu that is open takes the Escape instead.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (!activePanelRef.current) return;
      if (document.querySelector('[data-popover-menu]')) return;
      if (closePanel()) requestAnimationFrame(() => inputRef.current?.focus());
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [closePanel, activePanelRef]);

  // How many phones are on the Mobile Companion right now
  const [companionClients, setCompanionClients] = useState(0);
  useEffect(() => {
    if (!tauriListen) return;
    let unlisten: (() => void) | null = null;
    tauriListen('companion:clients', (e: { payload: unknown }) => {
      const count = (e.payload as { count?: number })?.count;
      setCompanionClients(typeof count === 'number' ? count : 0);
    }).then((fn) => {
      unlisten = fn;
    });
    tauriInvoke?.('get_companion_clients')
      .then((n) => {
        if (typeof n === 'number') setCompanionClients(n);
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  // Ctrl+Q — toggle companion QR code dialog
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'q') {
        e.preventDefault();
        setShowCompanionQR((v) => !v);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Companion command listener — route commands from mobile companion through the full pipeline
  const handleSendRef = useLatestRef(handleSend);
  const commandHistoryRef = useLatestRef(commandHistory);
  const historySizeRef = useLatestRef(appSettings.commandHistorySize);
  const handleHistoryChangeRef = useLatestRef(handleHistoryChange);
  const companionSkipHistoryRef = useLatestRef(passwordMode || skipHistory);
  useEffect(() => {
    if (!tauriListen) return;
    let unlisten: (() => void) | null = null;
    tauriListen('companion:command', (e: { payload: unknown }) => {
      const payload = e.payload as { command?: string };
      if (payload?.command != null) {
        handleSendRef.current(payload.command);
        // Add companion commands to client history, except at the name and
        // password prompts (the same rule the desktop input follows)
        const cmd = payload.command.trim();
        if (cmd && !companionSkipHistoryRef.current) {
          const current = commandHistoryRef.current;
          handleHistoryChangeRef.current(
            [cmd, ...current.filter((h) => h !== cmd)].slice(0, historySizeRef.current)
          );
        }
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [
    handleSendRef,
    commandHistoryRef,
    historySizeRef,
    companionSkipHistoryRef,
    handleHistoryChangeRef,
  ]);

  // Companion reconnect/disconnect listeners
  const reconnectRef = useLatestRef(reconnect);
  const disconnectRef = useLatestRef(disconnect);
  useEffect(() => {
    if (!tauriListen) return;
    let unlistenReconnect: (() => void) | null = null;
    let unlistenDisconnect: (() => void) | null = null;
    tauriListen('companion:reconnect', () => {
      reconnectRef.current();
    }).then((fn) => {
      unlistenReconnect = fn;
    });
    tauriListen('companion:disconnect', () => {
      disconnectRef.current();
    }).then((fn) => {
      unlistenDisconnect = fn;
    });
    return () => {
      unlistenReconnect?.();
      unlistenDisconnect?.();
    };
  }, [reconnectRef, disconnectRef]);

  // Global macro hotkey listener
  const macrosRef = useLatestRef(macrosCRUD.items);
  const fireQuickButtonRef = useLatestRef(fireQuickButton);
  const runMacroRef = useLatestRef((macro: Macro) =>
    fireQuickButton(macro.body, macro.bodyMode, undefined, undefined, macroTitle(macro))
  );

  // Companion quick-button fire listener — the companion sends the button id,
  // the desktop runs the same fire logic (commands/script/toggle) as a click.
  const quickButtonItemsRef = useLatestRef(quickButtonsCRUD.items);
  useEffect(() => {
    if (!tauriListen) return;
    let unlisten: (() => void) | null = null;
    tauriListen('companion:quickbutton', (e: { payload: unknown }) => {
      const id = (e.payload as { id?: string })?.id;
      if (!id) return;
      const btn = quickButtonItemsRef.current.find((b) => b.id === id);
      if (!btn || !btn.enabled) return;
      if (btn.toggle) fireQuickButtonRef.current('', 'commands', btn);
      else fireQuickButtonRef.current(btn.body, btn.bodyMode);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [fireQuickButtonRef, quickButtonItemsRef]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // The town map editor's own keys (Esc, arrow nudges, Ctrl+Z) are its
      // own: a macro on an arrow would walk the character instead
      if (target?.closest?.('[data-map-editor]') && isMapEditorKey(e)) return;
      // (A button that was clicked keeps the focus: macros work from there too)
      if (target && (/^(INPUT|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      // In another text box a letter is a letter, also with Shift
      const types = e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey;
      if (types && target?.tagName === 'TEXTAREA' && target !== inputRef.current) return;
      // Where a macro's keys are being chosen
      if (target?.closest?.('[data-key-catcher]')) return;

      const combo = hotkeyFromEvent(e);
      if (!combo) return;
      if (isNumpadKey(combo.key)) return; // numpad handled by CommandInput

      const key = hotkeyToString(combo);
      const macro = macrosRef.current.find((m) => m.enabled && hotkeyToString(m.hotkey) === key);
      if (!macro) return;

      e.preventDefault();
      e.stopPropagation();
      runMacroRef.current(macro);
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [macrosRef, runMacroRef]);

  const { babelLine, babelPhrases, updateBabelEnabled } = appSettings;
  const babelLines = useMemo(
    () => (babelLine ? [babelLine] : babelPhrases),
    [babelLine, babelPhrases]
  );
  const babelRun = useBabel({
    enabled: appSettings.babelEnabled,
    language: appSettings.babelLanguage,
    character: activeCharacter,
    count: skillData.skills[`language#${appSettings.babelLanguage}`]?.count,
    stopAtFluent: appSettings.babelStopAtFluent,
    stop: () => updateBabelEnabled(false),
    echo: mapEcho,
  });
  babelRunRef.current = babelRun;

  // Timer engines (anti-idle, alignment tracking, who refresh, babel, custom timers)
  const {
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
  } = useTimerEngines({
    connected,
    loggedIn,
    antiIdleEnabled,
    antiIdleCommand,
    antiIdleMinutes,
    alignmentTrackingEnabled,
    alignmentTrackingMinutes,
    whoAutoRefreshEnabled: appSettings.whoAutoRefreshEnabled,
    whoRefreshMinutes: appSettings.whoRefreshMinutes,
    equipAutoRefreshEnabled: appSettings.equipAutoRefreshEnabled,
    equipRefreshMinutes: appSettings.equipRefreshMinutes,
    statsCheckEnabled: appSettings.statsCheckEnabled,
    statsCheckMinutes: appSettings.statsCheckMinutes,
    babelEnabled: appSettings.babelEnabled,
    babelLanguage: appSettings.babelLanguage,
    babelIntervalSeconds: appSettings.babelIntervalSeconds,
    babelPhrases: babelLines,
    blocked: () => actionBlockingEnabledRef.current && actionBlockerRef.current.blocked,
    mergedTimers,
    timerState,
    sendCommandRef,
    writeToTermRef,
    outputFilterRef,
    backgroundChecksRef,
    activeCharacterRef,
    triggerRunnerRef,
    globalScriptRef,
  });
  // Loadout auto-verify — after hand-affecting events, the tracker fires
  // this gagged eq refresher to replace its heuristic guess with truth
  refreshEquipRef.current = refreshEquip;
  statsFeedLineRef.current = (line) => {
    statsFeedLine(line);
    if (mayChangeStats(line)) statsSoon();
  };

  // First-launch: auto-open Guide panel
  useEffect(() => {
    if (!appSettings.settingsLoaded || appSettings.hasSeenGuide) return;
    const timer = setTimeout(() => setActivePanel('help'), 500);
    return () => clearTimeout(timer);
  }, [appSettings.settingsLoaded, appSettings.hasSeenGuide]);

  const readoutConfigs: ReadoutConfig[] = useMemo(
    () => [
      { ...READOUTS.health, data: health },
      { ...READOUTS.body, data: bodyReading(body) },
      { ...READOUTS.concentration, data: concentration },
      {
        ...READOUTS.aura,
        data: aura ? { ...aura, mudColor: auraMudColor, mudColors: auraMudColors } : null,
      },
      { ...READOUTS.hunger, data: hunger },
      { ...READOUTS.thirst, data: thirst },
      { ...READOUTS.encumbrance, data: encumbrance },
      { ...READOUTS.movement, data: movement },
      {
        ...READOUTS.alignment,
        data: alignment,
        belief: alignment && beliefOf(alignment.alignment),
      },
    ],
    [
      health,
      body,
      concentration,
      aura,
      auraMudColor,
      auraMudColors,
      hunger,
      thirst,
      encumbrance,
      movement,
      alignment,
    ]
  );

  // Push parsed character vitals to Mobile Companion clients whenever a readout
  // changes. The desktop resolves each readout to its final display color so the
  // companion can render the status bar without re-running any parsing.
  useEffect(() => {
    const byId = new Map(readoutConfigs.map((c) => [c.id, c]));
    const ordered: StatusReadoutKey[] = [];
    const seen = new Set<StatusReadoutKey>();
    for (const id of statusBarOrder) {
      if (byId.has(id)) {
        ordered.push(id);
        seen.add(id);
      }
    }
    for (const c of readoutConfigs) {
      if (!seen.has(c.id)) ordered.push(c.id);
    }
    const readouts = ordered
      .map((id) => byId.get(id))
      .filter((c): c is ReadoutConfig => !!c && c.data != null)
      .map((c) => {
        const d = c.data!;
        const color = mudColorToCss(d.mudColor, theme) ?? d.color ?? theme[d.themeColor];
        return {
          key: c.id,
          label: d.label,
          color,
          severity: d.severity,
          danger: d.severity >= c.dangerThreshold,
          belief: c.belief ?? null,
          small: !!compactReadouts[c.id],
          hidden: !!c.filterKey && filterFlags[c.filterKey],
        };
      });
    tauriInvoke?.('broadcast_companion_vitals', { readouts });
  }, [readoutConfigs, statusBarOrder, theme, compactReadouts, filterFlags]);

  // How the phone's walking pad walks
  useEffect(() => {
    tauriInvoke?.('broadcast_companion_state', { key: 'walk', data: { mode: movementMode } });
  }, [movementMode]);

  // What the phone's commands wait for
  useEffect(() => {
    const { blocked, blockLabel, queue } = blockerState;
    const data: PhoneWaiting | null = blocked
      ? {
          label: blockLabel ?? 'Blocked',
          next: queue.slice(0, PHONE_WAITING_SHOWN),
          count: queue.length,
        }
      : null;
    tauriInvoke?.('broadcast_companion_state', { key: 'waiting', data });
  }, [blockerState]);

  // The phone masks its input and keeps the password out of history
  useEffect(() => {
    const data = { passwordMode, atPrompt: passwordMode || skipHistory };
    tauriInvoke?.('broadcast_companion_state', { key: 'input', data });
  }, [passwordMode, skipHistory]);

  // The page on a laptop has a keyboard: the keys of the macros work there too
  const phoneMacroKeys = useMemo(() => phoneMacros(macrosCRUD.items), [macrosCRUD.items]);
  useEffect(() => {
    tauriInvoke?.('broadcast_companion_state', { key: 'macros', data: phoneMacroKeys });
  }, [phoneMacroKeys]);

  // Mirror the user's customizable numpad mappings and terminal color theme to
  // companion clients so the companion's keypad movement and output/who colors
  // match the desktop client (including any custom bindings or theme).
  useEffect(() => {
    tauriInvoke?.('broadcast_companion_config', {
      config: { numpadMappings: appSettings.numpadMappings, theme },
    });
  }, [appSettings.numpadMappings, theme]);

  // Mirror the in-game clock to companion clients (header display).
  useEffect(() => {
    tauriInvoke?.('broadcast_companion_state', {
      key: 'clock',
      data: {
        hour: companionGameClock.hour,
        timeOfDay: companionGameClock.timeOfDay,
        date: companionGameClock.formattedDate,
        holiday: companionGameClock.holiday,
        reckoning: companionGameClock.reckoningLabel,
      },
    });
  }, [
    companionGameClock.hour,
    companionGameClock.timeOfDay,
    companionGameClock.formattedDate,
    companionGameClock.holiday,
    companionGameClock.reckoningLabel,
  ]);

  const counterValue = useMemo(
    () => tellingCounters(improveCounters, writeToTerm),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callbacks are stable (useCallback), only state values change
    [
      improveCounters.counters,
      improveCounters.activeCounterId,
      improveCounters.periodLengthMinutes,
      writeToTerm,
    ]
  );
  const counterValueRef = useLatestRef(counterValue);

  // Chat, map, aliases and triggers on the phone
  const phoneChatColors = useMemo(() => fixedNameColors(nameColors, theme), [nameColors, theme]);
  const phoneMuted = useMemo(
    () => [...mutedSenders, ...appSettings.gaggedNpcs],
    [mutedSenders, appSettings.gaggedNpcs]
  );
  const phoneCounterAct = useCallback(
    (id: string, act: 'toggle' | 'clear' | 'undo') => {
      const counters = counterValueRef.current;
      const counter = counters.newest().counters.find((c) => c.id === id);
      if (!counter) return;
      if (act === 'clear') counters.clearCounter(id);
      else if (act === 'undo') counters.undoClearCounter(id);
      else if (act !== 'toggle') return;
      else if (counter.status === 'running') counters.pauseCounter(id);
      else if (counter.status === 'paused') counters.resumeCounter(id);
      else counters.startCounter(id);
    },
    [counterValueRef]
  );
  const phoneMacroRun = useCallback(
    (id: string) => {
      const macro = macrosRef.current.find((m) => m.enabled && m.id === id);
      if (macro) runMacroRef.current(macro);
    },
    [macrosRef, runMacroRef]
  );
  /** What runs by itself now, as the chips show it */
  const runningRef = useRef<RunningThing[]>([]);
  const runningToldRef = useRef({ text: '', hellos: 0 });
  const phoneHellos = useCompanionPage({
    invoke: tauriInvoke,
    listen: tauriListen,
    clients: companionClients,
    character: activeCharacter,
    chat: {
      messages: chatMessages,
      filters: chatFilters,
      hideOwn: chatHideOwnMessages,
      muted: phoneMuted,
      hiddenLanguages: chatHiddenLanguages,
      hour12: appSettings.timestampFormat === '12h',
      fixedColors: phoneChatColors,
      colorsReady: nameColors.ready,
    },
    map: mapTracker,
    mapLook: {
      terrainArt: appSettings.mapShowTerrainArt,
      fog: appSettings.mapShowFog,
      roomLabels: appSettings.mapShowLabels,
    },
    aliases: aliasState,
    triggers: triggerState,
    separator: appSettings.commandSeparator,
    onCounter: phoneCounterAct,
    // (Stopped meanwhile: nothing, since some of these would start it again)
    onRunning: (id) => runningRef.current.find((r) => r.id === id)?.run(),
    onMacro: phoneMacroRun,
  });

  // Mirror the Who snapshot to companion clients (online players list).
  const { resolveTitle } = whoTitleState;
  useEffect(() => {
    /** Who is behind a title, and the flag of someone who flies none */
    const behind = (listed: string, flown: string | null) => {
      const real = readWhoName(listed);
      const mapping = real ? null : resolveTitle(listed);
      const name = real?.name ?? mapping?.playerName;
      return {
        knownAs: mapping && `${mapping.playerName}${mapping.confirmed ? '' : '?'}`,
        likelyFlag: flown || !name ? null : likelyFlag(social.book, name),
      };
    };
    const data = whoSnapshot
      ? {
          players: whoSnapshot.players.map((p) => ({
            name: p.name,
            guild: p.guild,
            ...behind(p.name, p.guild),
            flag:
              p.flag?.map((part) => ({
                text: part.text,
                color: mudColorToCss(part.color ?? 'foreground', theme),
                bg: mudColorToCss(part.bg, theme) ?? null,
              })) ?? null,
            state: p.state,
            color: mudColorToCss(p.nameColor, theme) ?? null,
            isTitle: p.isTitle,
            drawn: p.isTitle ? titleParts(p, theme) : null,
          })),
          totalEstimated: whoSnapshot.totalEstimated,
          activeThisMonth: whoSnapshot.activeThisMonth,
          activeToday: whoSnapshot.activeToday,
        }
      : null;
    tauriInvoke?.('broadcast_companion_state', { key: 'who', data });
  }, [whoSnapshot, theme, resolveTitle, social.book]);

  // Mirror improve counters to companion clients (active counter + rates).
  const { counters: allCounters, activeCounterId, periodLengthMinutes } = improveCounters;
  useEffect(() => {
    const now = Date.now();
    const data = allCounters
      .filter((c) => !c.archived)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((c) =>
        phoneCounter(c, activeElapsed(c, now), periodLengthMinutes, c.id === activeCounterId)
      );
    tauriInvoke?.('broadcast_companion_state', { key: 'counters', data });
  }, [allCounters, activeCounterId, periodLengthMinutes, phoneHellos]);

  // Mirror the Allocations panel to companion clients, so a script on the
  // socket can read what is set on each limb and what each profile holds.
  // The phone page ignores it; it is for automation.
  const allocData = allocState.data;
  const magicAllocData = allocState.magicData;
  useEffect(() => {
    const withNull = (limbs: Record<string, LimbAllocation>) =>
      Object.fromEntries(
        Object.entries(limbs).map(([limb, a]) => [limb, { ...a, null: calcNull(a) }])
      );
    const magicLive = magicAllocData.liveAllocation;
    tauriInvoke?.('broadcast_companion_state', {
      key: 'alloc',
      data: {
        character: activeCharacter,
        limbs: allocData.detectedLimbs,
        live: withNull(allocData.liveAllocations),
        activeProfile: allocData.profiles.find((p) => p.isActive)?.name ?? null,
        selectedProfile: allocData.profiles[allocData.currentProfileIndex]?.name ?? null,
        profiles: allocData.profiles.map((p) => ({
          name: p.name,
          active: p.isActive,
          limbs: withNull(p.limbs),
        })),
        magic: {
          live: { ...magicLive, arcane: calcArcane(magicLive) },
          activeProfile: magicAllocData.profiles.find((p) => p.isActive)?.name ?? null,
        },
      },
    });
  }, [allocData, magicAllocData, activeCharacter]);

  // Mirror quick buttons (with resolved toggle state) to companion clients.
  useEffect(() => {
    const data = quickButtonsCRUD.items.map((btn) => phoneButton(btn, getVariableByName));
    tauriInvoke?.('broadcast_companion_state', { key: 'quickbuttons', data });
  }, [quickButtonsCRUD.items, getVariableByName]);

  const skillTrackerValue = useMemo(
    () => ({
      activeCharacter,
      skillData,
      showInlineImproves,
      toggleInlineImproves,
      addSkill,
      updateSkillCount,
      deleteSkill,
    }),
    [
      activeCharacter,
      skillData,
      showInlineImproves,
      toggleInlineImproves,
      addSkill,
      updateSkillCount,
      deleteSkill,
    ]
  );

  const chatValue = useMemo(
    () => ({
      nameColors,
      pickNameColor: nameColors.pick,
      personToShow,
      showPerson: setPersonToShow,
      messages: chatMessages,
      filters: chatFilters,
      mutedSenders,
      soundAlerts: chatSoundAlerts,
      newestFirst: chatNewestFirst,
      hideOwnMessages: chatHideOwnMessages,
      outgoingMessages,
      pingEvery: chatPingEvery,
      pingLanguages: chatPingLanguages,
      hiddenLanguages: chatHiddenLanguages,
      setPingEveryLanguage,
      togglePingLanguage,
      addPingLanguage,
      toggleHiddenLanguage,
      forgetLanguage,
      setAllFilters: setAllChatFilters,
      toggleSoundAlert: toggleChatSoundAlert,
      toggleNewestFirst: toggleChatNewestFirst,
      toggleHideOwnMessages: toggleChatHideOwnMessages,
      muteSender,
      unmuteSender,
      updateSender,
      deleteMessage,
      addOutgoingMessage,
      deleteOutgoingMessage,
    }),
    [
      nameColors,
      personToShow,
      chatMessages,
      chatFilters,
      mutedSenders,
      chatSoundAlerts,
      chatNewestFirst,
      chatHideOwnMessages,
      outgoingMessages,
      chatPingEvery,
      chatPingLanguages,
      chatHiddenLanguages,
      setPingEveryLanguage,
      togglePingLanguage,
      addPingLanguage,
      toggleHiddenLanguage,
      forgetLanguage,
      setAllChatFilters,
      toggleChatSoundAlert,
      toggleChatNewestFirst,
      toggleChatHideOwnMessages,
      muteSender,
      unmuteSender,
      updateSender,
      deleteMessage,
      addOutgoingMessage,
      deleteOutgoingMessage,
    ]
  );

  // Toggle active counter: stopped→running, running→paused, paused→running
  const toggleActiveCounter = useCallback(() => {
    const now = counterValueRef.current;
    const { activeCounterId, counters } = now;
    if (!activeCounterId) return;
    const counter = counters.find((c) => c.id === activeCounterId);
    if (!counter) return;
    if (counter.status === 'running') now.pauseCounter(activeCounterId);
    else if (counter.status === 'paused') now.resumeCounter(activeCounterId);
    else now.startCounter(activeCounterId);
  }, [counterValueRef]);

  // Who list context value
  const whoValue = useMemo(
    () => ({ snapshot: whoSnapshot, refresh: refreshWho }),
    [whoSnapshot, refreshWho]
  );

  // Loadout context value. The hands re-sync routes through the gagged
  // refresher (same as the Who panel's), so it never spams the terminal.
  const loadoutValue = useMemo(
    () => ({
      state: loadout.state,
      body,
      healthColors,
      refreshHands: refreshEquip,
      refreshFull: loadout.refreshFull,
      stats,
      refreshStats,
      setUsualStats,
    }),
    [
      loadout.state,
      body,
      healthColors,
      refreshEquip,
      loadout.refreshFull,
      stats,
      refreshStats,
      setUsualStats,
    ]
  );

  // CommandInput context value
  const commandInputValue = useMemo(
    () => ({
      connected,
      loggedIn,
      passwordMode,
      skipHistory,
      recentLinesRef,
      onToggleCounter: toggleActiveCounter,
      antiIdleEnabled,
      antiIdleCommand,
      antiIdleMinutes,
      antiIdleNextAt,
      onToggleAntiIdle: () => appSettings.updateAntiIdleEnabled(false),
      alignmentTrackingEnabled,
      alignmentTrackingMinutes,
      alignmentNextAt,
      onToggleAlignmentTracking: () => appSettings.updateAlignmentTrackingEnabled(false),
      whoAutoRefreshEnabled: appSettings.whoAutoRefreshEnabled,
      whoRefreshMinutes: appSettings.whoRefreshMinutes,
      whoNextAt,
      onToggleWhoAutoRefresh: () => appSettings.updateWhoAutoRefreshEnabled(false),
      equipAutoRefreshEnabled: appSettings.equipAutoRefreshEnabled,
      equipRefreshMinutes: appSettings.equipRefreshMinutes,
      equipNextAt,
      onToggleEquipAutoRefresh: () => appSettings.updateEquipAutoRefreshEnabled(false),
      statsCheckEnabled: appSettings.statsCheckEnabled,
      statsCheckMinutes: appSettings.statsCheckMinutes,
      statsNextAt,
      onToggleStatsCheck: () => appSettings.updateStatsCheckEnabled(false),
      activeTimers: activeTimerBadges,
      timerNextFires,
      onToggleTimer: handleToggleTimer,
      initialHistory: commandHistory,
      onHistoryChange: handleHistoryChange,
      pinnedCommands,
      onTogglePinned: togglePinned,
      actionBlocked: blockerState.blocked,
      actionBlockLabel: blockerState.blockLabel,
      actionQueue: blockerState.queue,
      onDropQueued: (index: number, command: string) => {
        actionBlockerRef.current.remove(index, command);
        sayNotSent([command]);
      },
      onClearQueue: () => {
        sayNotSent(actionBlockerRef.current.getState().queue);
        actionBlockerRef.current.clearQueue();
      },
      onReleaseQueue: () => void dispatchBuiltinCommand('/unblock', builtinCtxRef.current),
      movementMode,
      onToggleMovementMode: cycleMovementMode,
      babelEnabled: appSettings.babelEnabled,
      babelLanguage: appSettings.babelLanguage,
      babelNextAt,
      onToggleBabel: () => appSettings.updateBabelEnabled(false),
      inscriberActive: inscriberState.active,
      inscriberSpell: inscriberState.spell,
      inscriberAwaits: inscriberState.waitingForAura ? autoInscriberRef.current.auraWords : null,
      inscriberCycleCount: inscriberState.cycleCount,
      onStopInscriber: () =>
        autoInscriberRef.current.stop((msg) => writeToTerm(`\x1b[36m${msg}\x1b[0m\r\n`)),
      casterActive: casterState.active,
      casterSpell: casterState.spell,
      casterPower: casterState.power,
      casterCycleCount: casterState.cycleCount,
      casterWeightMode: casterState.weightMode,
      casterCarriedWeight: casterState.carriedWeight,
      casterWeightItem: casterState.weightItem,
      onStopCaster: () =>
        autoCasterRef.current.stop((msg) => writeToTerm(`\x1b[36m${msg}\x1b[0m\r\n`)),
      concActive: concState.active,
      concAction: concState.action,
      concCycleCount: concState.cycleCount,
      onStopConc: () => autoConcRef.current.stop((msg) => writeToTerm(`\x1b[36m${msg}\x1b[0m\r\n`)),
      studyActive: studyState.active,
      studyLabel: studyState.label,
      studyCycleCount: studyState.cycleCount,
      studyDelaySeconds: studyState.delaySeconds,
      onStopStudy: () =>
        autoStudyRef.current.stop((msg) => writeToTerm(`\x1b[36m${msg}\x1b[0m\r\n`)),
      refreshActive: refreshState.active,
      refreshTargets: refreshState.targets.map((t) => t.name),
      refreshCurrentTarget: refreshState.currentTarget,
      refreshCycleCount: refreshState.cycleCount,
      onStopRefresh: () =>
        autoRefreshRef.current.stop((msg) => writeToTerm(`\x1b[36m${msg}\x1b[0m\r\n`)),
      powercastActive: powercastState.active,
      powercastPaused: powercastState.paused,
      powercastPhase: powercastState.phase,
      powercastWaitingFor: powercastState.waitingFor,
      powercastAuraLabel: autoPowercastRef.current.auraLevel?.label ?? null,
      powercastChannelsDone: powercastState.channelsDone,
      powercastChannelCount: powercastState.channelCount,
      powercastCycleCount: powercastState.cycleCount,
      onStopPowercast: () =>
        autoPowercastRef.current.stop((msg) => writeToTerm(`\x1b[36m${msg}\x1b[0m\r\n`)),
      channelState,
      castCost: skillData.skills['spell casting']?.count ?? 0,
      onStopChannel: () =>
        autoChannelRef.current.stop((msg) => writeToTerm(`\x1b[36m${msg}\x1b[0m\r\n`)),
      announceMode: appSettings.announceMode,
      onStopAnnounce: () => {
        appSettings.updateAnnounceMode('off');
        appSettings.updateAnnouncePetMode('off');
        writeToTerm('\x1b[36m[Announce: off]\x1b[0m\r\n');
      },
      onDoneBy: (command: string) => doneByRef.current(command),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- appSettings' update callbacks are stable (useCallback); only the settings values listed change
    [
      actionBlockerRef,
      builtinCtxRef,
      autoInscriberRef,
      autoCasterRef,
      autoConcRef,
      autoStudyRef,
      autoRefreshRef,
      autoPowercastRef,
      autoChannelRef,
      channelState,
      skillData,
      sayNotSent,
      connected,
      loggedIn,
      passwordMode,
      skipHistory,
      recentLinesRef,
      toggleActiveCounter,
      antiIdleEnabled,
      antiIdleCommand,
      antiIdleMinutes,
      antiIdleNextAt,
      alignmentTrackingEnabled,
      alignmentTrackingMinutes,
      alignmentNextAt,
      appSettings.whoAutoRefreshEnabled,
      appSettings.whoRefreshMinutes,
      whoNextAt,
      appSettings.updateWhoAutoRefreshEnabled,
      appSettings.equipAutoRefreshEnabled,
      appSettings.equipRefreshMinutes,
      equipNextAt,
      appSettings.updateEquipAutoRefreshEnabled,
      appSettings.statsCheckEnabled,
      appSettings.statsCheckMinutes,
      statsNextAt,
      appSettings.updateStatsCheckEnabled,
      activeTimerBadges,
      timerNextFires,
      handleToggleTimer,
      commandHistory,
      handleHistoryChange,
      pinnedCommands,
      togglePinned,
      appSettings.updateAntiIdleEnabled,
      appSettings.updateAlignmentTrackingEnabled,
      blockerState,
      movementMode,
      cycleMovementMode,
      appSettings.babelEnabled,
      appSettings.babelLanguage,
      babelNextAt,
      appSettings.updateBabelEnabled,
      inscriberState,
      casterState,
      concState,
      studyState,
      refreshState,
      powercastState,
      appSettings.announceMode,
      appSettings.updateAnnounceMode,
      appSettings.updateAnnouncePetMode,
      writeToTerm,
    ]
  );

  // Mirror what runs by itself to companion clients, as the chips show it
  const automationStopped = useStopped();
  const { showTimerBadges, hiddenTimerBadges } = appSettings;
  useEffect(() => {
    runningRef.current = runningThings(
      commandInputValue,
      (kind) => showTimerBadges && !hiddenTimerBadges.includes(kind),
      automationStopped
    );
    const text = JSON.stringify(runningRef.current);
    // (Most of what is in there changes nothing of this)
    if (text === runningToldRef.current.text && phoneHellos === runningToldRef.current.hellos)
      return;
    runningToldRef.current = { text, hellos: phoneHellos };
    const now = Date.now();
    const data = runningRef.current.map((r) => phoneRunning(r, now));
    tauriInvoke?.('broadcast_companion_state', { key: 'running', data });
  }, [commandInputValue, showTimerBadges, hiddenTimerBadges, automationStopped, phoneHellos]);

  // Character switch: swap the active slot and repoint every per-character
  // store (counters, timers, skills, notes, map, …) at the new character. The
  // connection is only bounced when one exists — switching while offline just
  // changes who you are, it does not drag you online.
  const { updateAutoLoginActiveSlot } = appSettings;
  const switchCharacter = useCallback(() => {
    const newSlot = (autoLoginActiveSlot === 0 ? 1 : 0) as 0 | 1;
    updateAutoLoginActiveSlot(newSlot);
    const target = autoLoginCharacters[newSlot];
    if (target?.name) void setActiveCharacter(target.name);
    if (connected) {
      disconnect();
      setTimeout(() => reconnect(), 300);
    }
  }, [
    autoLoginActiveSlot,
    autoLoginCharacters,
    updateAutoLoginActiveSlot,
    setActiveCharacter,
    connected,
    disconnect,
    reconnect,
  ]);

  // Memoized toolbar callbacks to avoid re-renders
  const handleReconnect = useCallback(() => {
    reconnect();
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [reconnect]);
  const handleDisconnect = useCallback(() => {
    disconnect();
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [disconnect]);

  const screenshotOf = useCallback(
    async (term: XTerm | null) => {
      if (!term?.element) return;
      try {
        await captureTerminalScreenshot(term.element, xtermTheme.background ?? '#000000');
        smartWrite(term, '\r\n\x1b[90m[Screenshot copied to clipboard]\x1b[0m\r\n');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('Screenshot failed:', err);
        smartWrite(term, `\r\n\x1b[31m[Screenshot failed: ${msg}]\x1b[0m\r\n`);
      }
    },
    [xtermTheme.background]
  );
  const handleScreenshot = useCallback(() => screenshotOf(terminalRef.current), [screenshotOf]);

  // Turning portrait mode off takes the right column back to three panels:
  // the rest move to the left side while it has room, or are unpinned
  const { updatePortraitMode } = appSettings;
  const setPortraitMode = useCallback(
    (on: boolean) => {
      updatePortraitMode(on);
      setPanelLayout((prev) => fitLayoutToMode(prev, on));
    },
    [updatePortraitMode]
  );

  const appSettingsWithExtras = useMemo(
    () => ({
      ...appSettings,
      updatePortraitMode: setPortraitMode,
      onSwitchCharacter: switchCharacter,
      connected,
    }),
    [appSettings, setPortraitMode, switchCharacter, connected]
  );

  return (
    <TerminalThemeProvider value={theme}>
      <AppSettingsProvider value={appSettingsWithExtras}>
        <CommandInputProvider value={commandInputValue}>
          <VariableProvider value={variableState}>
            <AliasProvider value={aliasState}>
              <TriggerProvider value={triggerState}>
                <TimerProvider value={timerState}>
                  <SignatureProvider value={signatureState}>
                    <SkillTrackerProvider value={skillTrackerValue}>
                      <ChatProvider value={chatValue}>
                        <ImproveCounterProvider value={counterValue}>
                          <MapProvider value={mapTracker}>
                            <AllocProvider value={allocState}>
                              <LoadoutProvider value={loadoutValue}>
                                <BodyFightSource fight={bodyFight}>
                                  <WhoProvider value={whoValue}>
                                    <WhoTitleProvider value={whoTitleState}>
                                      <SocialProvider value={socialValue}>
                                        <BankProvider value={banks}>
                                          <SetupLogProvider value={setupLog}>
                                            <PowercastProvider value={powercastJournal}>
                                              <BabelSource run={babelRun} nextAt={babelNextAt}>
                                                <PanelProvider
                                                  layout={panelLayout}
                                                  activePanel={activePanel}
                                                  togglePanel={showPanel}
                                                  closePanel={closePanel}
                                                  pinPanel={pinPanel}
                                                  portrait={portrait}
                                                >
                                                  <SpotlightProvider>
                                                    <div className="flex flex-col h-dvh bg-bg-canvas text-text-primary relative p-1 gap-1 overflow-clip">
                                                      <Toolbar
                                                        connected={connected}
                                                        character={
                                                          loggedIn ? activeCharacter : null
                                                        }
                                                        statusMessage={statusMessage}
                                                        companionClients={companionClients}
                                                        onReconnect={handleReconnect}
                                                        onDisconnect={handleDisconnect}
                                                        onScreenshot={handleScreenshot}
                                                      />
                                                      {/* clip, not hidden: closed slide-outs lie off its edge, and
                                                      something in one that is scrolled to would pull all of it over */}
                                                      <div
                                                        className={cn(
                                                          'flex-1 min-w-0 min-h-0 overflow-clip flex gap-1 relative',
                                                          portrait ? 'flex-col' : 'flex-row'
                                                        )}
                                                      >
                                                        {/* Left pinned region: beside the game screen, or a full-width row
                                                above it (and above the right dock). Full, collapsed strip, or hidden */}
                                                        {effectiveLeftSize > 0 ? (
                                                          <>
                                                            <PinnedRegion
                                                              side="left"
                                                              panels={panelLayout.left}
                                                              size={effectiveLeftSize}
                                                              otherSidePanels={panelLayout.right}
                                                              onUnpin={unpinPanel}
                                                              onSwapSide={swapPanelSide}
                                                              onSwapWith={swapPanelsWith}
                                                              onMovePanel={movePanel}
                                                              folded={foldedPanels}
                                                              onToggleFold={toggleFold}
                                                              heightRatios={panelHeights.left}
                                                              onHeightRatiosChange={
                                                                onLeftHeightRatiosChange
                                                              }
                                                            />
                                                            {panelLayout.left.length > 0 && (
                                                              <ResizeHandle
                                                                side="left"
                                                                axis={portrait ? 'y' : 'x'}
                                                                onMouseDown={
                                                                  leftResize.handleMouseDown
                                                                }
                                                                isDragging={leftResize.isDragging}
                                                                constrained={
                                                                  effectiveLeftSize <
                                                                  pinnedSizes.left
                                                                }
                                                                onCollapse={collapseLeft}
                                                              />
                                                            )}
                                                          </>
                                                        ) : leftIsCollapsed &&
                                                          panelLayout.left.length > 0 ? (
                                                          <CollapsedPanelStrip
                                                            side="left"
                                                            panels={panelLayout.left}
                                                            panelSize={pinnedSizes.left}
                                                            otherSidePanels={panelLayout.right}
                                                            onUnpin={unpinPanel}
                                                            onSwapSide={swapPanelSide}
                                                            onSwapWith={swapPanelsWith}
                                                            onMovePanel={movePanel}
                                                            onExpand={
                                                              collapsedSides.left &&
                                                              !budget.leftCollapsed
                                                                ? expandLeft
                                                                : undefined
                                                            }
                                                          />
                                                        ) : null}

                                                        {/* The game screen and the right dock beside it. Always rendered,
                                                so turning portrait mode on or off never remounts the game
                                                screen. */}
                                                        <div className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-row gap-1">
                                                          {/* Center: Terminal + bottom controls */}
                                                          <div
                                                            className="flex-1 overflow-hidden flex flex-col"
                                                            style={{ minWidth: MIN_TERMINAL_WIDTH }}
                                                          >
                                                            <div className="flex-1 overflow-hidden rounded-lg flex flex-col">
                                                              <Terminal
                                                                terminalRef={terminalRef}
                                                                inputRef={inputRef}
                                                                theme={xtermTheme}
                                                                display={display}
                                                                onUpdateDisplay={updateDisplay}
                                                                onAddToTrigger={handleAddToTrigger}
                                                                onGagLine={handleGagLine}
                                                                onOpenInNotes={handleOpenInNotes}
                                                                onScreenshot={handleScreenshot}
                                                              />
                                                            </div>
                                                            {/* Quick buttons, vitals and command input, in one box */}
                                                            <div
                                                              onMouseDown={keepCommandFocus}
                                                              className="relative mt-1 rounded-lg bg-bg-primary overflow-hidden shrink-0"
                                                            >
                                                              <QuickButtonBar
                                                                buttons={quickButtonsCRUD.items}
                                                                onFire={fireQuickButton}
                                                                onAdd={quickButtonsCRUD.add}
                                                                onUpdate={quickButtonsCRUD.update}
                                                                onDelete={quickButtonsCRUD.remove}
                                                                onReorder={quickButtonsCRUD.reorder}
                                                                getVariable={getVariableByName}
                                                                onSetVariable={setCharacterVariable}
                                                              >
                                                                {RUNNING_CHIPS}
                                                              </QuickButtonBar>
                                                              <div
                                                                ref={statusBarRef}
                                                                data-help-id="status-bar"
                                                                className="status-bar flex items-center gap-0.5 px-1 py-[3px] min-h-[26px]"
                                                              >
                                                                {loggedIn && (
                                                                  <SortableStatusBar
                                                                    items={readoutConfigs}
                                                                    order={statusBarOrder}
                                                                    onReorder={reorderStatusBar}
                                                                    theme={theme}
                                                                    autoCompact={autoCompact}
                                                                    compactReadouts={
                                                                      compactReadouts
                                                                    }
                                                                    filterFlags={filterFlags}
                                                                    toggleFilter={toggleFilter}
                                                                    toggleCompactReadout={
                                                                      toggleCompactReadout
                                                                    }
                                                                  />
                                                                )}
                                                                {loginWait && (
                                                                  <LoginWaitNotice
                                                                    wait={loginWait}
                                                                    statusMessage={statusMessage}
                                                                  />
                                                                )}
                                                                <div className="ml-auto">
                                                                  <GameClock
                                                                    compact={
                                                                      autoCompact ||
                                                                      !!compactReadouts.clock
                                                                    }
                                                                    onToggleCompact={
                                                                      toggleCompactClock
                                                                    }
                                                                  />
                                                                </div>
                                                              </div>
                                                              <CommandInput
                                                                ref={inputRef}
                                                                onSend={handleSend}
                                                                onReconnect={reconnect}
                                                                promptChar={display.promptChar}
                                                                promptColor={display.promptColor}
                                                              />
                                                            </div>
                                                          </div>

                                                          {/* Right pinned region: beside the game screen (under the top row in
                                                portrait mode). Full, collapsed strip, or hidden */}
                                                          {effectiveRightSize > 0 ? (
                                                            <>
                                                              {panelLayout.right.length > 0 && (
                                                                <ResizeHandle
                                                                  side="right"
                                                                  axis="x"
                                                                  onMouseDown={
                                                                    rightResize.handleMouseDown
                                                                  }
                                                                  isDragging={
                                                                    rightResize.isDragging
                                                                  }
                                                                  constrained={
                                                                    effectiveRightSize <
                                                                    pinnedSizes.right
                                                                  }
                                                                  onCollapse={collapseRight}
                                                                />
                                                              )}
                                                              <PinnedRegion
                                                                side="right"
                                                                panels={panelLayout.right}
                                                                size={effectiveRightSize}
                                                                otherSidePanels={panelLayout.left}
                                                                onUnpin={unpinPanel}
                                                                onSwapSide={swapPanelSide}
                                                                onSwapWith={swapPanelsWith}
                                                                onMovePanel={movePanel}
                                                                folded={foldedPanels}
                                                                onToggleFold={toggleFold}
                                                                heightRatios={panelHeights.right}
                                                                onHeightRatiosChange={
                                                                  onRightHeightRatiosChange
                                                                }
                                                              />
                                                            </>
                                                          ) : rightIsCollapsed &&
                                                            panelLayout.right.length > 0 ? (
                                                            <CollapsedPanelStrip
                                                              side="right"
                                                              panels={panelLayout.right}
                                                              panelSize={pinnedSizes.right}
                                                              otherSidePanels={panelLayout.left}
                                                              onUnpin={unpinPanel}
                                                              onSwapSide={swapPanelSide}
                                                              onSwapWith={swapPanelsWith}
                                                              onMovePanel={movePanel}
                                                              onExpand={
                                                                collapsedSides.right &&
                                                                !budget.rightCollapsed
                                                                  ? expandRight
                                                                  : undefined
                                                              }
                                                            />
                                                          ) : null}
                                                        </div>

                                                        {/* Slide-out overlays */}
                                                        <SlideOut panel={SETTINGS_PANELS}>
                                                          <SettingsPanel
                                                            companionServer={companionServer}
                                                            look={look}
                                                          />
                                                        </SlideOut>
                                                        <SlideOut panel="skills" pinnable="skills">
                                                          <SkillPanel mode="slideout" />
                                                        </SlideOut>
                                                        <SlideOut panel="chat" pinnable="chat">
                                                          <ChatPanel mode="slideout" />
                                                        </SlideOut>
                                                        <SlideOut
                                                          panel="counter"
                                                          pinnable="counter"
                                                        >
                                                          <CounterPanel mode="slideout" />
                                                        </SlideOut>
                                                        <SlideOut
                                                          panel="notes"
                                                          pinnable="notes"
                                                          alwaysLive
                                                        >
                                                          <NotesPanel mode="slideout" />
                                                        </SlideOut>
                                                        <SlideOut panel={AUTOMATION_PANELS}>
                                                          <AutomationPanel
                                                            reads={triggerReads}
                                                            globalScript={globalScript}
                                                            playSound={playSoundByName}
                                                          />
                                                        </SlideOut>
                                                        <SlideOut panel={TOOLS_PANELS}>
                                                          <ToolsPanel
                                                            reads={triggerReads}
                                                            globalScript={globalScript}
                                                            playSound={playSoundByName}
                                                            macros={macrosCRUD.items}
                                                            onMacros={macrosCRUD.persist}
                                                            buttons={quickButtonsCRUD.items}
                                                            onSaveScript={saveGlobalScript}
                                                          />
                                                        </SlideOut>
                                                        <SlideOut panel="map" pinnable="map">
                                                          <MapPanel mode="slideout" />
                                                        </SlideOut>
                                                        <SlideOut panel="alloc" pinnable="alloc">
                                                          <AllocPanel mode="slideout" />
                                                        </SlideOut>
                                                        <SlideOut
                                                          panel="currency"
                                                          pinnable="currency"
                                                        >
                                                          <CurrencyPanel mode="slideout" />
                                                        </SlideOut>
                                                        <SlideOut panel="babel" pinnable="babel">
                                                          <BabelPanel mode="slideout" />
                                                        </SlideOut>
                                                        <SlideOut panel="who" pinnable="who">
                                                          <WhoPanel mode="slideout" />
                                                        </SlideOut>
                                                        <SlideOut panel="body" pinnable="body">
                                                          <BodyPanel mode="slideout" />
                                                        </SlideOut>
                                                        {activePanel === 'logs' && (
                                                          <SessionLogs
                                                            onClose={closePanel}
                                                            writing={currentLog()}
                                                          />
                                                        )}
                                                        <SlideOut panel="help">
                                                          <HelpPanel />
                                                        </SlideOut>
                                                      </div>
                                                    </div>
                                                    <SpotlightOverlay />
                                                    {showCompanionQR && (
                                                      <CompanionQRDialog
                                                        onClose={() => setShowCompanionQR(false)}
                                                      />
                                                    )}
                                                  </SpotlightProvider>
                                                </PanelProvider>
                                              </BabelSource>
                                            </PowercastProvider>
                                          </SetupLogProvider>
                                        </BankProvider>
                                      </SocialProvider>
                                    </WhoTitleProvider>
                                  </WhoProvider>
                                </BodyFightSource>
                              </LoadoutProvider>
                            </AllocProvider>
                          </MapProvider>
                        </ImproveCounterProvider>
                      </ChatProvider>
                    </SkillTrackerProvider>
                  </SignatureProvider>
                </TimerProvider>
              </TriggerProvider>
            </AliasProvider>
          </VariableProvider>
        </CommandInputProvider>
      </AppSettingsProvider>
    </TerminalThemeProvider>
  );
}

export default App;
