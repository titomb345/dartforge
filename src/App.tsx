import { useRef, useState, useEffect, useCallback, useLayoutEffect, useMemo } from 'react';
import { useLatestRef } from './hooks/useLatestRef';
import { parseGmcpVitals } from './lib/gmcpVitals';
import type { Terminal as XTerm } from '@xterm/xterm';
import { getPlatform, getAppVersion, setWindowTitle } from './lib/platform';
import { Terminal } from './components/Terminal';
import { CommandInput } from './components/CommandInput';
import { Toolbar } from './components/Toolbar';
import { ColorSettings } from './components/ColorSettings';
import { SettingsPanel } from './components/SettingsPanel';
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
import {
  HeartIcon,
  FocusIcon,
  FoodIcon,
  DropletIcon,
  AuraIcon,
  WeightIcon,
  BootIcon,
  AlignmentIcon,
} from './components/icons';
import { useMudConnection } from './hooks/useMudConnection';
import { useTransport } from './contexts/TransportContext';
import { useThemeColors } from './hooks/useThemeColors';
import { useSkillTracker } from './hooks/useSkillTracker';
import { useChatMessages } from './hooks/useChatMessages';
import { useImproveCounters, awakeMs } from './hooks/useImproveCounters';
import { useGameClock } from './hooks/useGameClock';
import { useAliases } from './hooks/useAliases';
import { useVariables } from './hooks/useVariables';
import { useConcentration } from './hooks/useConcentration';
import { useHealth } from './hooks/useHealth';
import { useNeeds } from './hooks/useNeeds';
import { useAura } from './hooks/useAura';
import { useEncumbrance } from './hooks/useEncumbrance';
import { useMovement } from './hooks/useMovement';
import { useAlignment } from './hooks/useAlignment';
import { useDataStore } from './contexts/DataStoreContext';
import { buildXtermTheme } from './lib/defaultTheme';
import { OutputProcessor } from './lib/outputProcessor';
import { expandInput, matchAlias } from './lib/aliasEngine';
import { executeCommands, type CommandRunner } from './lib/commandUtils';
import { OutputFilter, DEFAULT_FILTER_FLAGS, type FilterFlags } from './lib/outputFilter';
import { matchSkillLine } from './lib/skillPatterns';
import type { Panel, PanelLayout, PinnablePanel, DockSide, MudServer, GmcpPayload } from './types';
import { recordsName, readSessionServer, writeSessionServer } from './lib/mudServer';
import { PinnedRegion } from './components/PinnedRegion';
import { CollapsedPanelStrip } from './components/CollapsedPanelStrip';
import { SlideOut } from './components/SlideOut';
import { SkillTrackerProvider } from './contexts/SkillTrackerContext';
import { ChatProvider } from './contexts/ChatContext';
import { ImproveCounterProvider } from './contexts/ImproveCounterContext';
import { AliasProvider } from './contexts/AliasContext';
import { VariableProvider } from './contexts/VariableContext';
import { VariablePanel } from './components/VariablePanel';
import { AliasPanel } from './components/AliasPanel';
import { TriggerProvider } from './contexts/TriggerContext';
import { NotesProvider, useNotesContext } from './contexts/NotesContext';
import { TriggerPanel } from './components/TriggerPanel';
import { useTriggers } from './hooks/useTriggers';
import { useTimers } from './hooks/useTimers';
import { TimerProvider } from './contexts/TimerContext';
import { TimerPanel } from './components/TimerPanel';
import { useSignatureMappings } from './hooks/useSignatureMappings';
import { matchTriggers, resetTriggerCooldowns } from './lib/triggerEngine';
import { applyTriggerMatches } from './lib/applyTriggers';
import { cn } from './lib/cn';
import { useBetaSession } from './hooks/useBetaSession';
import { ScreenTabs, type ScreenTab } from './components/ScreenTabs';
import { executeAliasScript, stampUserInput } from './lib/scriptEngine';
import { useGlobalScript } from './hooks/useGlobalScript';
import { ScriptPanel } from './components/ScriptPanel';
import { smartWrite } from './lib/terminalUtils';
import { setWrapColumn } from './lib/wordWrap';
import { captureTerminalScreenshot } from './lib/screenshotCapture';
import { ActionBlocker } from './lib/actionBlocker';
import { AutoInscriber } from './lib/autoInscriber';
import { AutoCaster } from './lib/autoCaster';
import { useAutoCasterConfig } from './hooks/useAutoCasterConfig';
import { panelForKeyEvent } from './lib/panelShortcuts';
import type { CounterAutoToggle } from './hooks/useImproveCounters';
import { AutoConc } from './lib/autoConc';
import { AutoRefresh, sanitizeRefreshConfig } from './lib/autoRefresh';
import { AutoPowercast, sanitizePowercastConfig } from './lib/autoPowercast';
import { useEngineConfig } from './hooks/useEngineConfig';
import { useEngineRef } from './hooks/useEngineRef';
import {
  type MovementMode,
  getNextMode,
  applyMovementMode,
  movementModeLabel,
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
import { useAllocations } from './hooks/useAllocations';
import { AllocProvider } from './contexts/AllocContext';
import { AllocPanel } from './components/AllocPanel';
import { useLoadout } from './hooks/useLoadout';
import { LoadoutProvider } from './contexts/LoadoutContext';
import { LoadoutPanel } from './components/LoadoutPanel';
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
import { canMoveAcross, dockCapacity, fitLayoutToMode } from './lib/dockPlace';
import {
  AllocLineParser,
  parseAllocCommand,
  applyAllocUpdates,
  MagicLineParser,
  parseMagicAllocCommand,
  applyMagicAllocUpdates,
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
import { LogViewerModal } from './components/LogViewerModal';
import { CompanionQRDialog } from './components/CompanionQRDialog';
import { QuickButtonBar } from './components/QuickButtonBar';
import { MacroPanel } from './components/MacroPanel';
import type { QuickButton, Macro } from './types';
import { hotkeyToString, hotkeyFromEvent, isNumpadKey } from './types';
import { mudColorToCss } from './lib/ansiColorExtract';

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

/** Login commands that only read vitals. On beta, the GMCP Char.Vitals
 *  message beta sends at login gives every one of these readings. */
const LOGIN_VITALS_COMMANDS = new Set(['hp', 'score']);
/** How long to wait for beta's login vitals before asking with hp and score
 *  after all (ms) */
const GMCP_LOGIN_VITALS_WAIT_MS = 5000;
/** A Char.Vitals this recent when the wait starts is the login one (ms) */
const GMCP_LOGIN_VITALS_FRESH_MS = 3000;

/** Commands to send automatically after login */
const LOGIN_COMMANDS = [
  'hp',
  'score',
  'show combat allocation:all',
  'show magic allocation',
  'show alignment',
  'who',
  'equip held',
];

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
  const terminalRef = useRef<XTerm | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const recentLinesRef = useRef<string[]>([]);
  const debugModeRef = useRef(false);
  const [debugMode, setDebugMode] = useState(false);
  const [activePanel, setActivePanel] = useState<Panel | null>(null);
  const [showCompanionQR, setShowCompanionQR] = useState(false);
  const togglePanel = useCallback(
    (panel: Panel) => setActivePanel((v) => (v === panel ? null : panel)),
    []
  );
  const closePanel = useCallback(() => setActivePanel(null), []);
  const writeToTerm = useCallback((text: string) => {
    if (terminalRef.current) smartWrite(terminalRef.current, text);
    tauriInvoke?.('broadcast_companion_output', { data: text });
  }, []);
  const writeToTermRef = useLatestRef(writeToTerm);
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
  const panelLayoutLoadedRef = useRef(false);
  const [compactReadouts, setCompactReadouts] = useState<Record<string, boolean>>({});
  const [filterFlags, setFilterFlags] = useState<FilterFlags>({ ...DEFAULT_FILTER_FLAGS });
  const [statusBarOrder, setStatusBarOrder] = useState<StatusReadoutKey[]>([
    ...DEFAULT_STATUS_BAR_ORDER,
  ]);
  const [loggedIn, setLoggedIn] = useState(false);
  const statusBarRef = useRef<HTMLDivElement | null>(null);
  const [autoCompact, setAutoCompact] = useState(false);
  const appSettings = useAppSettings();
  // The server picked for the next connection. The web build only reaches
  // live through its proxy, whatever a synced desktop setting says.
  const mudServer: MudServer = getPlatform() === 'tauri' ? appSettings.mudServer : 'live';
  // The server the session is on: set as a connection starts (and kept
  // across a webview reload). Skill counts, improve counters and session
  // logs follow it, so beta play stays out of the live records.
  const [activeServer, setActiveServer] = useState<MudServer>(readSessionServer);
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
        setPanelLayout(savedLayout);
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

  // Panel docking helpers. Side by side each dock holds three panels; in
  // portrait mode the top row and right column share six, at most three on top.
  const portrait = appSettings.portraitMode;
  const pinPanel = useCallback(
    (panel: PinnablePanel, side: DockSide) => {
      setPanelLayout((prev) => {
        const left = prev.left.filter((p): p is PinnablePanel => p !== panel);
        const right = prev.right.filter((p): p is PinnablePanel => p !== panel);
        const next: PanelLayout = { left, right };
        const other = side === 'left' ? right : left;
        if (next[side].length < dockCapacity(side, portrait, other.length)) {
          next[side] = [...next[side], panel];
        }
        return next;
      });
      setActivePanel(null);
    },
    [portrait]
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
    dataStore.set('settings.json', 'panelLayout', panelLayout).catch(console.error);
    dataStore.set('settings.json', 'pinnedWidths', pinnedWidths).catch(console.error);
    dataStore.set('settings.json', 'pinnedHeights', pinnedHeights).catch(console.error);
    dataStore.set('settings.json', 'panelHeights', panelHeights).catch(console.error);
    dataStore.set('settings.json', 'collapsedSides', collapsedSides).catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist on layout changes only: dataStore.set is stable, and re-running on a data-dir switch would copy this session's layout over the new location's
  }, [panelLayout, pinnedWidths, pinnedHeights, panelHeights, collapsedSides]);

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

  const { theme, updateColor, resetColor, display, updateDisplay, resetDisplay, resetAll } =
    useThemeColors();
  const xtermTheme = useMemo(() => buildXtermTheme(theme), [theme]);
  // Word wrap column (Appearance > Wrap At) for everything written to the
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
  const chatGaggedNpcsRef = useRef(appSettings.gaggedNpcs);
  chatGaggedNpcsRef.current = appSettings.gaggedNpcs;
  const addOutgoingMessageRef = useRef<((command: string) => void) | null>(null);
  const handleChatMessageRef = useRef<((msg: ChatMessage) => void) | null>(null);

  // Status trackers
  const { concentration, concentrationRef, updateConcentration } = useConcentration();
  const updateConcentrationRef = useLatestRef(updateConcentration);

  const { health, updateHealth } = useHealth();
  const updateHealthRef = useLatestRef(updateHealth);

  const { hunger, thirst, updateHunger, updateThirst } = useNeeds();
  const updateHungerRef = useLatestRef(updateHunger);
  const updateThirstRef = useLatestRef(updateThirst);

  const { aura, auraRef, auraMudColor, auraMudColors, updateAura } = useAura();
  const updateAuraRef = useLatestRef(updateAura);

  const { encumbrance, updateEncumbrance } = useEncumbrance();
  const updateEncumbranceRef = useLatestRef(updateEncumbrance);

  const { movement, updateMovement } = useMovement();
  const updateMovementRef = useLatestRef(updateMovement);

  const { alignment, updateAlignment } = useAlignment();
  const updateAlignmentRef = useLatestRef(updateAlignment);

  const [whoSnapshot, setWhoSnapshot] = useState<WhoSnapshot | null>(null);
  const updateWhoSnapshotRef = useLatestRef(setWhoSnapshot);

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
        handleChatMessageRef.current?.(msg);
        // The phone can buzz or notify for a tell aimed at you
        if (msg.type === 'tell' && !msg.isOwn) {
          tauriInvoke?.('broadcast_companion_state', {
            key: 'tell',
            data: { from: msg.sender, text: msg.message, at: Date.now() },
          });
        }
      },
      onWho: (snapshot) => updateWhoSnapshotRef.current(snapshot),
      // Automapper feed — untrimmed lines (hex art needs its leading whitespace);
      // the raw line carries ANSI colors for river detection
      onMapLine: (line, raw) => mapFeedLineRef.current(line, raw),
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
          (async () => {
            for (const cmd of toSend) {
              await sendReleasedRef.current(cmd);
            }
          })();
        }

        // Auto-inscriber — watch for loop patterns
        autoInscriberRef.current.processServerLine(stripped);

        // Auto-caster — watch for cast loop patterns
        autoCasterRef.current.processServerLine(stripped);

        // Auto-conc — watch for BEBT to execute action
        autoConcRef.current.processServerLine(stripped);

        // Auto-refresh — watch for BEBT, then cast refresh_other down the list
        autoRefreshRef.current.processServerLine(stripped);

        // Auto-powercast — count channels, then discharge and powercast
        autoPowercastRef.current.processServerLine(stripped);

        // Feed to loadout tracker (hands/worn state)
        loadoutFeedLineRef.current(stripped);

        // Feed to allocation parser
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

        const { matches, blockGag } = matchTriggers(stripped, raw, mergedTriggersRef.current);
        if (matches.length === 0) {
          if (blockGag) return { gag: true, highlight: null };
          return replacement ? { gag: false, highlight: null, replacement } : undefined;
        }

        const effect = applyTriggerMatches(
          matches,
          {
            activeCharacter: activeCharacterRef.current,
            runner: triggerRunnerRef.current,
            globalScript: globalScriptRef.current,
            separator: commandSeparatorRef.current,
            playSound: (name) => soundLibraryRef.current.play(name),
          },
          replacement
        );
        return blockGag ? { ...effect, gag: true } : effect;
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
  useLayoutEffect(() => {
    const el = statusBarRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const width = el.clientWidth;
      if (!autoCompact && el.scrollWidth > width) {
        autoCompactThresholdRef.current = el.scrollWidth;
        setAutoCompact(true);
      } else if (autoCompact && width >= autoCompactThresholdRef.current) {
        setAutoCompact(false);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [autoCompact]);

  const toggleCompactReadout = useCallback((key: string) => {
    setCompactReadouts((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  // Action blocker — command queueing for channeled actions
  const [actionBlockerRef, blockerState] = useEngineRef(() => new ActionBlocker());
  const actionBlockingEnabledRef = useLatestRef(appSettings.actionBlockingEnabled);
  const gagGroupsRef = useLatestRef(appSettings.gagGroups);
  const npcGagTrackerRef = useRef(new NpcGagTracker());
  const showSkillCountsRef = useLatestRef(appSettings.showSkillCounts);

  // Auto-inscriber — automated inscription practice loop
  const [autoInscriberRef, inscriberState] = useEngineRef(() => new AutoInscriber());

  // Auto-caster — automated spell practice loop
  const [autoCasterRef, casterState] = useEngineRef(() => new AutoCaster());

  // Auto-conc — auto-execute on full concentration
  const [autoConcRef, concState] = useEngineRef(() => new AutoConc());

  // Auto-refresh — refresh_other a list of targets on full concentration
  const [autoRefreshRef, refreshState] = useEngineRef(() => new AutoRefresh());

  // Auto-powercast — charge a focus, discharge, powercast, repeat
  const [autoPowercastRef, powercastState] = useEngineRef(() => new AutoPowercast());

  // Sync persisted action to auto-conc when settings load
  useEffect(() => {
    autoConcRef.current.setAction(appSettings.autoConcAction);
  }, [autoConcRef, appSettings.autoConcAction]);

  // Movement mode — direction command prefixing (lead/row/sneak)
  const [movementMode, setMovementMode] = useState<MovementMode>('normal');
  const movementModeRef = useLatestRef(movementMode);

  // Skill tracker — needs sendCommand ref (set after useMudConnection)
  const sendCommandRef = useRef<((cmd: string) => Promise<void>) | null>(null);
  const {
    activeCharacter,
    skillData,
    setActiveCharacter,
    handleSkillMatch,
    showInlineImproves,
    toggleInlineImproves,
    addSkill,
    updateSkillCount,
    deleteSkill,
    announceModeRef,
    announcePetModeRef,
  } = useSkillTracker(
    sendCommandRef,
    processorRef,
    terminalRef,
    dataStore,
    writeToTermRef,
    activeServer
  );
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
    toggleFilter: toggleChatFilter,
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

  // Auto-caster tuning (power steps, weight item/container/steps) — per character
  useAutoCasterConfig(dataStore, activeCharacter, autoCasterRef.current);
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

  // Command history — also scoped to the active character
  const { commandHistory, handleHistoryChange: rawHistoryChange } = useCommandHistory(
    dataStore,
    activeCharacter
  );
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

  const cycleMovementMode = useCallback(() => {
    const hasSneaking = !!skillDataRef.current.skills['sneaking'];
    const next = getNextMode(movementModeRef.current, hasSneaking);
    setMovementMode(next);
    writeToTerm(`\x1b[36m[Movement mode: ${movementModeLabel(next)}]\x1b[0m\r\n`);
  }, [skillDataRef, movementModeRef, writeToTerm]);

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
  // On beta the counters are filed under <name>.beta, apart from live's
  const improveCounters = useImproveCounters(
    activeCharacter ? recordsName(activeCharacter, activeServer) : null,
    loggedIn,
    onCounterAutoToggle
  );
  const { handleCounterMatch } = improveCounters;

  // In-game clock (also pushed to the Mobile Companion header)
  const companionGameClock = useGameClock();
  const handleCounterMatchRef = useLatestRef(handleCounterMatch);
  const improveCountersRef = useLatestRef(improveCounters);

  // Alias system
  const aliasState = useAliases(dataStore, activeCharacter);
  const { mergedAliases, enableSpeedwalk } = aliasState;
  const mergedAliasesRef = useLatestRef(mergedAliases);
  const enableSpeedwalkRef = useLatestRef(enableSpeedwalk);
  // Fast flag: skip matchAlias pre-check when no script aliases exist (common case)
  const hasScriptAliases = useMemo(
    () => mergedAliases.some((a) => a.bodyMode === 'script' && a.enabled),
    [mergedAliases]
  );
  const hasScriptAliasesRef = useLatestRef(hasScriptAliases);
  const activeCharacterRef = useLatestRef(activeCharacter);
  const commandSeparatorRef = useLatestRef(appSettings.commandSeparator);

  // Variable system
  const variableState = useVariables(dataStore, activeCharacter);
  const { mergedVariables, setVariable: setVar, deleteVariableByName } = variableState;
  const mergedVariablesRef = useLatestRef(mergedVariables);
  const setVarRef = useLatestRef(setVar);
  const deleteVariableByNameRef = useLatestRef(deleteVariableByName);

  /** Look up a variable value by name (returns '' if not found or disabled). */
  const getVariableByName = useCallback(
    (name: string): string => {
      const found = mergedVariables.find(
        (v) => v.name.toLowerCase() === name.toLowerCase() && v.enabled
      );
      return found?.value ?? '';
    },
    [mergedVariables]
  );

  // Trigger system
  const triggerState = useTriggers(dataStore, activeCharacter);
  const { mergedTriggers } = triggerState;
  const mergedTriggersRef = useLatestRef(mergedTriggers);
  const triggerRunnerRef = useRef<CommandRunner>({
    send: async () => {},
    echo: () => {},
    expand: () => [],
    setVar: () => {},
    convert: () => {},
    getVariables: () => [],
    getSkillCount: () => 0,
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
  });

  // Global script system
  const { script: globalScript, saveScript: saveGlobalScript } = useGlobalScript(dataStore);
  const globalScriptRef = useLatestRef(globalScript);

  // Timer system
  const timerState = useTimers(dataStore, activeCharacter);
  const { mergedTimers } = timerState;
  const timerStateRef = useLatestRef(timerState);
  const triggerStateRef = useLatestRef(triggerState);
  const aliasStateRef = useLatestRef(aliasState);

  // Context menu → trigger panel integration
  const { setTriggerPrefill, createTrigger } = triggerState;
  const handleAddToTrigger = useCallback(
    (selectedText: string) => {
      setTriggerPrefill({
        pattern: selectedText,
        matchMode: 'substring',
        gag: false,
        body: '',
        group: 'General',
      });
      setActivePanel('triggers');
    },
    [setTriggerPrefill]
  );

  const handleGagLine = useCallback(
    (selectedText: string) => {
      createTrigger(
        {
          pattern: selectedText,
          matchMode: 'substring',
          body: '',
          group: 'Gags',
          gag: true,
        },
        'global'
      );
      writeToTerm(`\x1b[90m[Gag trigger created for: ${selectedText}]\x1b[0m\r\n`);
    },
    [createTrigger, writeToTerm]
  );

  // Context menu → notes panel integration
  const { appendToNotes } = useNotesContext();
  const handleOpenInNotes = useCallback(
    (text: string) => {
      appendToNotes(text);
      setActivePanel('notes');
    },
    [appendToNotes]
  );

  // Signature mapping system
  const signatureState = useSignatureMappings(dataStore, activeCharacter);

  // Who title mapping system
  const whoTitleState = useWhoTitleMappings(dataStore, activeCharacter);
  const { resolveSignature } = signatureState;
  const resolveSignatureRef = useLatestRef(resolveSignature);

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
  const mapBeginCharacterRef = useLatestRef(mapTracker.beginCharacter);
  const mapNoteLoginRef = useLatestRef(mapTracker.noteLogin);

  // Loadout tracker — hands/worn state from output + outgoing commands.
  // refreshEquipRef is filled in after useTimerEngines mounts; the tracker
  // uses it to auto-verify hands (silent gagged eq) after delta events.
  const refreshEquipRef = useRef<(() => void) | null>(null);
  const loadout = useLoadout(dataStore, activeCharacter, sendCommandRef, refreshEquipRef);
  const loadoutFeedLineRef = useLatestRef(loadout.feedLine);
  const loadoutTrackCommandRef = useLatestRef(loadout.trackCommand);

  // Allocation tracker
  const allocState = useAllocations(sendCommandRef, dataStore, activeCharacter);
  const allocStateRef = useLatestRef(allocState);
  const handleAllocParseRef = useLatestRef(allocState.handleAllocParse);
  const handleMagicParseRef = useLatestRef(allocState.handleMagicParse);
  const liveAllocationsRef = useLatestRef(allocState.data.liveAllocations);
  const liveMagicAllocRef = useLatestRef(allocState.magicData.liveAllocation);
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

  // Beta's login vitals (GMCP) in place of hp and score: the status bar
  // takes the first Char.Vitals after login. If none comes, hp and score go
  // out after all.
  const gmcpVitalsWaitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastGmcpVitalsRef = useRef<{ data: string; at: number } | null>(null);
  const applyGmcpVitals = useCallback(
    (data: string): boolean => {
      const v = parseGmcpVitals(data);
      if (!v) return false;
      if (v.health) updateHealthRef.current(v.health);
      if (v.concentration) updateConcentrationRef.current(v.concentration);
      if (v.aura) updateAuraRef.current(v.aura);
      if (v.hunger) updateHungerRef.current(v.hunger);
      if (v.thirst) updateThirstRef.current(v.thirst);
      if (v.movement) updateMovementRef.current(v.movement);
      if (v.encumbrance) updateEncumbranceRef.current(v.encumbrance);
      return true;
    },
    [
      updateHealthRef,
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
      for (const cmd of LOGIN_VITALS_COMMANDS) sendCommandRef.current?.(cmd);
    }, GMCP_LOGIN_VITALS_WAIT_MS);
  }, [stopGmcpVitalsWait, applyGmcpVitals]);
  useEffect(() => stopGmcpVitalsWait, [stopGmcpVitalsWait]);

  const onGmcp = useCallback(
    (p: GmcpPayload) => {
      logGmcpRef.current?.(p);
      if (p.package !== 'Char.Vitals') return;
      lastGmcpVitalsRef.current = { data: p.data, at: Date.now() };
      if (gmcpVitalsWaitRef.current && applyGmcpVitals(p.data)) stopGmcpVitalsWait();
    },
    [applyGmcpVitals, stopGmcpVitalsWait]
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
  const sendReleasedRef = useRef<(cmd: string) => Promise<void>>(async () => {});

  // Marks the Live tab when text arrives while the beta tab is showing
  const liveActivityRef = useRef<() => void>(() => {});

  // Process output chunks through the skill detection pipeline + buffer for tab completion
  const onOutputChunk = useCallback(
    (data: string) => {
      logOutputRef.current?.(data);
      liveActivityRef.current();

      const matches = processorRef.current?.processChunk(data);
      if (!matches) return;
      for (const match of matches) {
        handleSkillMatch(match);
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
    (name: string) => {
      // Synchronous, from the login line, before the rest of the login chunk
      // is filtered: the map stores switch to this character now. Waiting for
      // setActiveCharacter (a settings write, then a render, then the map
      // read) let the login burst's first room block land in the previous
      // character's map.
      mapBeginCharacterRef.current(name);
      setActiveCharacter(name);
    },
    [mapBeginCharacterRef, setActiveCharacter]
  );

  const autoLoginActiveSlotRef = useLatestRef(autoLoginActiveSlot);
  const activeServerRef = useLatestRef(activeServer);
  const transport = useTransport();
  const onLogin = useCallback(
    (restored: boolean) => {
      // A new server session: the town map's localizer starts over (a webview
      // reload that picked the live session back up is no new session)
      if (!restored) mapNoteLoginRef.current();
      const sendLoginCommands = (gmcpVitals: boolean) => {
        outputFilterRef.current?.startSync({ vitals: !gmcpVitals });
        for (const cmd of LOGIN_COMMANDS) {
          if (gmcpVitals && LOGIN_VITALS_COMMANDS.has(cmd)) continue;
          sendCommandRef.current?.(cmd);
        }
        if (gmcpVitals) awaitGmcpLoginVitals();
      };
      // On beta with GMCP on, the vitals come by themselves at login. (A
      // reload that picked the session back up gets no login vitals.)
      if (activeServerRef.current === 'beta' && !restored && transport.gmcpStatus) {
        transport
          .gmcpStatus()
          .catch(() => false)
          .then(sendLoginCommands);
      } else {
        sendLoginCommands(false);
      }
      setLoggedIn(true);
      // A reload that picked the live session back up isn't a new login, so
      // it doesn't move the character switch cooldown.
      if (restored) return;
      // Record login timestamp for character switch cooldown
      appSettings.updateLastLoginTimestamp(Date.now());
      appSettings.updateLastLoginSlot(autoLoginActiveSlotRef.current);
    },
    [
      appSettings,
      autoLoginActiveSlotRef,
      mapNoteLoginRef,
      activeServerRef,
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
    reconnect: reconnectTo,
    disconnect,
    statusMessage,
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

  // Every connection (Enter, the power button, a character switch, the
  // companion) goes to the server picked in Settings, and the session's
  // records follow it from here, before the server's first line arrives
  const reconnect = useCallback(() => {
    setActiveServer(mudServer);
    writeSessionServer(mudServer);
    return reconnectTo(mudServer);
  }, [mudServer, reconnectTo]);
  /** The main connection's server: the one it is on, or goes to next */
  const mainServerShown: MudServer = connected ? activeServer : mudServer;

  // Session logger
  const { logOutput, logCommand, logSent, logGmcp } = useSessionLogger(
    appSettings.sessionLoggingEnabled,
    passwordMode,
    appSettings.timestampFormat,
    connected,
    activeServer
  );
  logOutputRef.current = logOutput;
  logCommandRef.current = logCommand;
  logSentRef.current = logSent;
  logGmcpRef.current = logGmcp;

  sendReleasedRef.current = async (command: string) => {
    // Automapper — track outgoing movement commands (post movement-mode)
    mapTrackCommandRef.current(command);
    // Loadout — arm block captures / hold pairing for equipment commands
    loadoutTrackCommandRef.current(command);
    // Equip reply attribution — record equip sends in true send order so
    // the filter can tell background re-sync replies from the player's own
    outputFilterRef.current?.noteEquipCommand(command);
    // Session log: the command as sent (the typed line shows only the input)
    logSentRef.current?.(command);
    await sendCommand(command);
  };

  // Wrap sendCommand with action blocker — all senders (timers, triggers,
  // skill tracker, allocations, user commands) go through this ref.
  // Commands the blocker held go out through sendReleasedRef when released.
  sendCommandRef.current = async (command: string) => {
    const blocker = actionBlockerRef.current;
    if (actionBlockingEnabledRef.current && blocker.blocked) {
      // A bare Enter (sent as '') is no command: queued, every press piled
      // up another blank send to fire when the block ended
      if (!command.trim()) return;
      blocker.enqueue(command);
      writeToTerm(`\x1b[33mQUEUED: ${command}\x1b[0m\r\n`);
      return;
    }
    if (actionBlockingEnabledRef.current) {
      const cat = blocker.shouldBlock(command);
      if (cat) blocker.block(cat);
    }
    await sendReleasedRef.current(command);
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
    expand: (input) =>
      expandInput(input, mergedAliasesRef.current, {
        enableSpeedwalk: enableSpeedwalkRef.current,
        activeCharacter: activeCharacterRef.current,
        separator: commandSeparatorRef.current,
      }).commands,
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
    getSkillCount: (name: string) => {
      const record = skillDataRef.current.skills[name.toLowerCase()];
      return record?.count ?? 0;
    },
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
    enableTimer: (name: string) => {
      const ts = timerStateRef.current;
      const lower = name.toLowerCase();
      for (const t of ts.mergedTimers) {
        if (t.name.toLowerCase() === lower && !t.enabled) {
          const scope = ts.characterTimers[t.id] ? 'character' : 'global';
          ts.toggleTimer(t.id, scope as 'character' | 'global');
          return;
        }
      }
    },
    disableTimer: (name: string) => {
      const ts = timerStateRef.current;
      const lower = name.toLowerCase();
      for (const t of ts.mergedTimers) {
        if (t.name.toLowerCase() === lower && t.enabled) {
          const scope = ts.characterTimers[t.id] ? 'character' : 'global';
          ts.toggleTimer(t.id, scope as 'character' | 'global');
          return;
        }
      }
    },
    enableTrigger: (name: string) => {
      const ts = triggerStateRef.current;
      const lower = name.toLowerCase();
      for (const t of ts.mergedTriggers) {
        if ((t.name ?? '').toLowerCase() === lower && !t.enabled) {
          const scope = ts.characterTriggers[t.id] ? 'character' : 'global';
          ts.toggleTrigger(t.id, scope as 'character' | 'global');
          return;
        }
      }
    },
    disableTrigger: (name: string) => {
      const ts = triggerStateRef.current;
      const lower = name.toLowerCase();
      for (const t of ts.mergedTriggers) {
        if ((t.name ?? '').toLowerCase() === lower && t.enabled) {
          const scope = ts.characterTriggers[t.id] ? 'character' : 'global';
          ts.toggleTrigger(t.id, scope as 'character' | 'global');
          return;
        }
      }
    },
    enableAlias: (name: string) => {
      const as_ = aliasStateRef.current;
      const lower = name.toLowerCase();
      for (const a of as_.mergedAliases) {
        if ((a.name ?? '').toLowerCase() === lower && !a.enabled) {
          const scope = as_.characterAliases[a.id] ? 'character' : 'global';
          as_.toggleAlias(a.id, scope as 'character' | 'global');
          return;
        }
      }
    },
    disableAlias: (name: string) => {
      const as_ = aliasStateRef.current;
      const lower = name.toLowerCase();
      for (const a of as_.mergedAliases) {
        if ((a.name ?? '').toLowerCase() === lower && a.enabled) {
          const scope = as_.characterAliases[a.id] ? 'character' : 'global';
          as_.toggleAlias(a.id, scope as 'character' | 'global');
          return;
        }
      }
    },
    enableTriggerGroup: (group: string) => {
      const ts = triggerStateRef.current;
      const lower = group.toLowerCase();
      for (const t of ts.mergedTriggers) {
        if ((t.group ?? '').toLowerCase() === lower && !t.enabled) {
          const scope = ts.characterTriggers[t.id] ? 'character' : 'global';
          ts.toggleTrigger(t.id, scope as 'character' | 'global');
        }
      }
    },
    disableTriggerGroup: (group: string) => {
      const ts = triggerStateRef.current;
      const lower = group.toLowerCase();
      for (const t of ts.mergedTriggers) {
        if ((t.group ?? '').toLowerCase() === lower && t.enabled) {
          const scope = ts.characterTriggers[t.id] ? 'character' : 'global';
          ts.toggleTrigger(t.id, scope as 'character' | 'global');
        }
      }
    },
    enableAliasGroup: (group: string) => {
      const as_ = aliasStateRef.current;
      const lower = group.toLowerCase();
      for (const a of as_.mergedAliases) {
        if ((a.group ?? '').toLowerCase() === lower && !a.enabled) {
          const scope = as_.characterAliases[a.id] ? 'character' : 'global';
          as_.toggleAlias(a.id, scope as 'character' | 'global');
        }
      }
    },
    disableAliasGroup: (group: string) => {
      const as_ = aliasStateRef.current;
      const lower = group.toLowerCase();
      for (const a of as_.mergedAliases) {
        if ((a.group ?? '').toLowerCase() === lower && a.enabled) {
          const scope = as_.characterAliases[a.id] ? 'character' : 'global';
          as_.toggleAlias(a.id, scope as 'character' | 'global');
        }
      }
    },
    enableTimerGroup: (group: string) => {
      const ts = timerStateRef.current;
      const lower = group.toLowerCase();
      for (const t of ts.mergedTimers) {
        if ((t.group ?? '').toLowerCase() === lower && !t.enabled) {
          const scope = ts.characterTimers[t.id] ? 'character' : 'global';
          ts.toggleTimer(t.id, scope as 'character' | 'global');
        }
      }
    },
    disableTimerGroup: (group: string) => {
      const ts = timerStateRef.current;
      const lower = group.toLowerCase();
      for (const t of ts.mergedTimers) {
        if ((t.group ?? '').toLowerCase() === lower && t.enabled) {
          const scope = ts.characterTimers[t.id] ? 'character' : 'global';
          ts.toggleTimer(t.id, scope as 'character' | 'global');
        }
      }
    },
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
      const counter = ic.counters.find((c) => c.name.toLowerCase() === lower);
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
    setMovementMode: (mode: string) => {
      const valid: MovementMode[] = ['normal', 'leading', 'rowing', 'sneaking'];
      if (valid.includes(mode as MovementMode)) {
        setMovementMode(mode as MovementMode);
        writeToTerm(
          `\x1b[36m[Movement mode: ${movementModeLabel(mode as MovementMode)}]\x1b[0m\r\n`
        );
      }
    },
  };

  // Post-sync commands — fire user-configured commands after login sync completes
  const postSyncEnabledRef = useLatestRef(postSyncEnabled);
  const postSyncCommandsRef = useLatestRef(postSyncCommands);
  useEffect(() => {
    if (!outputFilterRef.current) return;
    outputFilterRef.current.onSyncEnd = () => {
      if (!postSyncEnabledRef.current) return;
      const raw = postSyncCommandsRef.current.trim();
      if (!raw) return;
      writeToTerm('\x1b[90m[login commands]\x1b[0m\r\n');
      const result = expandInput(raw, mergedAliasesRef.current, {
        enableSpeedwalk: enableSpeedwalkRef.current,
        activeCharacter: activeCharacterRef.current,
        separator: commandSeparatorRef.current,
      });
      executeCommands(result.commands, triggerRunnerRef.current);
    };
    return () => {
      if (outputFilterRef.current) outputFilterRef.current.onSyncEnd = null;
    };
  }, [
    postSyncEnabledRef,
    postSyncCommandsRef,
    writeToTerm,
    mergedAliasesRef,
    enableSpeedwalkRef,
    activeCharacterRef,
    commandSeparatorRef,
  ]);

  // Command echo ref (used in handleSend callback)
  const commandEchoRef = useLatestRef(appSettings.commandEchoEnabled);
  const promptCharRef = useLatestRef(display.promptChar);
  const passwordModeRef = useLatestRef(passwordMode);

  // Beta tab: a second game screen with its own connection to the beta
  // server, next to the main one. Aliases, triggers and macros only.
  const betaTabShown = getPlatform() === 'tauri' && appSettings.betaTabEnabled;
  const [screenTab, setScreenTab] = useState<ScreenTab>('live');
  const onBetaTab = betaTabShown && screenTab === 'beta';
  /** The game screen in view is (or connects next to) beta: the beta tab, or
   *  the main window set to beta. Outlines the game screen so beta and live
   *  can't be mixed up. */
  const viewingBeta = onBetaTab || mainServerShown === 'beta';
  const showBetaOutline = viewingBeta && appSettings.betaOutlineEnabled;
  const betaOutlineColor = appSettings.betaOutlineColor;
  const onBetaTabRef = useLatestRef(onBetaTab);
  const [unreadTabs, setUnreadTabs] = useState({ live: false, beta: false });
  const betaInputRef = useRef<HTMLTextAreaElement | null>(null);
  liveActivityRef.current = () => {
    if (onBetaTabRef.current) setUnreadTabs((u) => (u.live ? u : { ...u, live: true }));
  };
  const markBetaUnread = useCallback(() => {
    if (!onBetaTabRef.current) setUnreadTabs((u) => (u.beta ? u : { ...u, beta: true }));
  }, [onBetaTabRef]);
  const playSound = useCallback(
    (name: number | string) => soundLibraryRef.current.play(name),
    [soundLibraryRef]
  );
  // Built-in command context (filled in below; the beta tab borrows it)
  const builtinCtxRef = useRef<BuiltinContext>(null!);
  const beta = useBetaSession({
    debugModeRef,
    autoLoginRef,
    mergedAliasesRef,
    hasScriptAliasesRef,
    mergedTriggersRef,
    activeCharacterRef,
    enableSpeedwalkRef,
    commandSeparatorRef,
    globalScriptRef,
    liveRunnerRef: triggerRunnerRef,
    liveBuiltinCtxRef: builtinCtxRef,
    playSound,
    commandEchoRef,
    promptCharRef,
    sessionLoggingEnabled: appSettings.sessionLoggingEnabled,
    timestampFormat: appSettings.timestampFormat,
    stripPrompts: appSettings.stripPromptsEnabled,
    boardDates: appSettings.boardDatesEnabled,
    antiSpamEnabled: appSettings.antiSpamEnabled,
    antiSpamThreshold: appSettings.antiSpamThreshold,
    onActivity: markBetaUnread,
  });
  const betaRunMacroRef = useLatestRef(beta.runMacro);

  const selectScreenTab = useCallback((tab: ScreenTab) => {
    setScreenTab(tab);
    setUnreadTabs((u) => (u[tab] ? { ...u, [tab]: false } : u));
    // The tab's command line is hidden until this render lands
    requestAnimationFrame(() =>
      (tab === 'beta' ? betaInputRef : inputRef).current?.focus({ preventScroll: true })
    );
  }, []);

  // Turning the beta tab off closes its connection and goes back to Live.
  // Only on the switch from on to off: at startup the setting reads off until
  // it loads, and a reload must not hang up a beta session that is still up.
  const betaDisconnect = beta.disconnect;
  const prevBetaTabShownRef = useRef(betaTabShown);
  useEffect(() => {
    const wasShown = prevBetaTabShownRef.current;
    prevBetaTabShownRef.current = betaTabShown;
    if (!wasShown || betaTabShown) return;
    setScreenTab('live');
    setUnreadTabs({ live: false, beta: false });
    betaDisconnect();
  }, [betaTabShown, betaDisconnect]);

  // Ctrl+Tab (or Ctrl+Shift+Tab) flips between Live and Beta. Capture phase,
  // so the command line's Tab completion never sees it.
  const screenTabRef = useLatestRef(screenTab);
  useEffect(() => {
    if (!betaTabShown) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      selectScreenTab(screenTabRef.current === 'beta' ? 'live' : 'beta');
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [betaTabShown, selectScreenTab, screenTabRef]);

  // Built-in command context — avoids closing over dozens of refs in handleSend
  builtinCtxRef.current = {
    writeToTerm,
    sendCommand,
    gmcpTransport: transport,
    sendCommandViaRef: async () => sendCommandRef.current!,
    sendReleased: (cmd) => sendReleasedRef.current(cmd),
    actionBlocker: actionBlockerRef.current,
    actionBlockingEnabled: () => actionBlockingEnabledRef.current,
    autoInscriber: autoInscriberRef.current,
    autoCaster: autoCasterRef.current,
    autoConc: autoConcRef.current,
    autoRefresh: autoRefreshRef.current,
    autoPowercast: autoPowercastRef.current,
    cycleMovementMode,
    movementMode: () => movementModeRef.current,
    appSettings: {
      announceMode: appSettings.announceMode,
      announcePetMode: appSettings.announcePetMode,
      autoConcAction: appSettings.autoConcAction,
      doorKeys: appSettings.doorKeys,
      updateAnnounceMode: appSettings.updateAnnounceMode,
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
      const result = expandInput(action, mergedAliasesRef.current, {
        enableSpeedwalk: enableSpeedwalkRef.current,
        activeCharacter: activeCharacterRef.current,
        separator: commandSeparatorRef.current,
      });
      await executeCommands(result.commands, triggerRunnerRef.current);
    },
  };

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

      // Check for script-mode alias before text expansion (skip if no script aliases exist)
      if (hasScriptAliasesRef.current) {
        const aliasMatch = matchAlias(effectiveInput.trim(), mergedAliasesRef.current);
        if (aliasMatch?.alias.bodyMode === 'script') {
          // Exclude the matched alias from expansion within its own script
          // to prevent recursion (e.g., alias "e" calling send("door e") which
          // expands to ";;e;;" which would re-match alias "e")
          const excludeIds = new Set([aliasMatch.alias.id]);
          const runner: typeof triggerRunnerRef.current = {
            ...triggerRunnerRef.current,
            expand: (input) =>
              expandInput(input, mergedAliasesRef.current, {
                enableSpeedwalk: enableSpeedwalkRef.current,
                activeCharacter: activeCharacterRef.current,
                separator: commandSeparatorRef.current,
                excludeAliasIds: excludeIds,
              }).commands,
          };
          await executeAliasScript(
            aliasMatch.alias.body,
            aliasMatch.args,
            activeCharacterRef.current,
            runner,
            globalScriptRef.current
          );
          return;
        }
      }

      const result = expandInput(effectiveInput, mergedAliasesRef.current, {
        enableSpeedwalk: enableSpeedwalkRef.current,
        activeCharacter: activeCharacterRef.current,
        separator: commandSeparatorRef.current,
      });
      await executeCommands(result.commands, {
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
          await sendCommandRef.current?.(finalText);
          // Update live allocs directly from outgoing set commands
          const parsed = parseAllocCommand(text);
          if (parsed) {
            const base = liveAllocationsRef.current[parsed.limb] ?? {
              bonus: 0,
              daring: 0,
              speed: 0,
              aiming: 0,
              parry: 0,
              control: 0,
            };
            const updated = applyAllocUpdates(base, parsed.updates);
            handleAllocParseRef.current({
              limbs: [{ limb: parsed.limb, alloc: updated, null: 0 }],
            });
          }
          // Update live magic allocs from outgoing set magic allocation commands
          const parsedMagic = parseMagicAllocCommand(text);
          if (parsedMagic) {
            const base = liveMagicAllocRef.current;
            const updated = applyMagicAllocUpdates(base, parsedMagic.updates, parsedMagic.reset);
            handleMagicParseRef.current({ alloc: updated, arcane: 0 });
          }
        },
      });
    },
    [
      writeToTerm,
      commandEchoRef,
      promptCharRef,
      passwordModeRef,
      movementModeRef,
      hasScriptAliasesRef,
      mergedAliasesRef,
      enableSpeedwalkRef,
      activeCharacterRef,
      commandSeparatorRef,
      globalScriptRef,
      liveAllocationsRef,
      liveMagicAllocRef,
      handleAllocParseRef,
      handleMagicParseRef,
    ]
  );

  // Clear logged-in state, reset trigger cooldowns, action blocker, and movement mode on disconnect
  useEffect(() => {
    if (!connected) {
      setLoggedIn(false);
      resetTriggerCooldowns();
      actionBlockerRef.current.reset();
      autoInscriberRef.current.reset();
      autoCasterRef.current.reset();
      autoConcRef.current.reset();
      autoRefreshRef.current.reset();
      autoPowercastRef.current.reset();
      npcGagTrackerRef.current.reset();
      setMovementMode('normal');
      setWhoSnapshot(null);
    }
  }, [
    connected,
    actionBlockerRef,
    autoInscriberRef,
    autoCasterRef,
    autoConcRef,
    autoRefreshRef,
    autoPowercastRef,
  ]);

  const toggleDebug = () => {
    const next = !debugMode;
    debugModeRef.current = next;
    setDebugMode(next);
  };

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

  const fireQuickButton = useCallback(
    async (body: string, bodyMode: 'commands' | 'script', toggleBtn?: QuickButton) => {
      // Quick button clicks are user activity — stamp idle tracker
      stampUserInput();

      // Handle toggle buttons: read variable, flip state, execute the appropriate body
      if (toggleBtn?.toggle) {
        const t = toggleBtn.toggle;
        const currentVal = mergedVariablesRef.current.find(
          (v) => v.name.toLowerCase() === t.variable.toLowerCase() && v.enabled
        );
        const isOn = !!currentVal?.value && currentVal.value !== '0';

        // Toggle the variable
        setVarRef.current(t.variable, isOn ? '0' : '1', 'character');

        // Execute the appropriate body (turning ON if was off, turning OFF if was on)
        const execBody = isOn ? t.offBody : t.onBody;
        const execMode = isOn ? t.offBodyMode : t.onBodyMode;

        if (execMode === 'script') {
          await executeAliasScript(
            execBody,
            [],
            activeCharacterRef.current,
            triggerRunnerRef.current,
            globalScriptRef.current
          );
        } else {
          for (const line of execBody.split('\n')) {
            const trimmed = line.trim();
            if (trimmed) await handleSend(trimmed);
          }
        }
        return;
      }

      if (bodyMode === 'script') {
        await executeAliasScript(
          body,
          [],
          activeCharacterRef.current,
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
    },
    [handleSend, activeCharacterRef, globalScriptRef, mergedVariablesRef, setVarRef]
  );

  // Panel shortcuts: Ctrl+digit for the Panels group, Alt+letter for the rest
  // (see lib/panelShortcuts). A pinned panel has nothing to open, so its key
  // does nothing. User macro hotkeys run in the capture phase and win.
  const panelLayoutRef = useLatestRef(panelLayout);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented) return;
      const panel = panelForKeyEvent(e);
      if (!panel) return;
      const layout = panelLayoutRef.current;
      const docked = [...layout.left, ...layout.right] as string[];
      if (docked.includes(panel)) return;
      e.preventDefault();
      togglePanel(panel);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [togglePanel, panelLayoutRef]);

  // Escape closes the open slide-out from anywhere and hands focus back to
  // the command input. A popover menu that is open takes the Escape instead.
  const activePanelRef = useLatestRef(activePanel);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (!activePanelRef.current) return;
      if (document.querySelector('[data-popover-menu]')) return;
      closePanel();
      requestAnimationFrame(() =>
        (onBetaTabRef.current ? betaInputRef : inputRef).current?.focus()
      );
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [closePanel, activePanelRef, onBetaTabRef]);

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
          handleHistoryChangeRef.current([cmd, ...current.filter((h) => h !== cmd)].slice(0, 500));
        }
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [handleSendRef, commandHistoryRef, companionSkipHistoryRef, handleHistoryChangeRef]);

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
      // Don't intercept if a modal/editor input is focused (except the command textarea)
      const target = e.target as HTMLElement | null;
      if (
        target &&
        target.tagName !== 'BODY' &&
        target.tagName !== 'TEXTAREA' &&
        target.tagName !== 'CANVAS' &&
        !target.classList.contains('xterm-helper-textarea')
      ) {
        // Allow macros from the command input textarea
        const isCommandInput = target.closest('[data-help-id="command-input"]');
        if (!isCommandInput) return;
      }

      const combo = hotkeyFromEvent(e);
      if (!combo) return;
      if (isNumpadKey(combo.key)) return; // numpad handled by CommandInput

      const key = hotkeyToString(combo);
      const macro = macrosRef.current.find((m) => m.enabled && hotkeyToString(m.hotkey) === key);
      if (!macro) return;

      e.preventDefault();
      e.stopPropagation();
      // On the beta tab the macro goes to beta, never to the live game
      if (onBetaTabRef.current) betaRunMacroRef.current(macro.body, macro.bodyMode);
      else fireQuickButtonRef.current(macro.body, macro.bodyMode);
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [macrosRef, fireQuickButtonRef, onBetaTabRef, betaRunMacroRef]);

  // Timer engines (anti-idle, alignment tracking, who refresh, babel, custom timers)
  const {
    antiIdleNextAt,
    alignmentNextAt,
    whoNextAt,
    equipNextAt,
    babelNextAt,
    activeTimerBadges,
    handleToggleTimer,
    refreshWho,
    refreshEquip,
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
    babelEnabled: appSettings.babelEnabled,
    babelLanguage: appSettings.babelLanguage,
    babelIntervalSeconds: appSettings.babelIntervalSeconds,
    babelPhrases: appSettings.babelPhrases,
    mergedTimers,
    timerState,
    sendCommandRef,
    writeToTermRef,
    outputFilterRef,
    mergedAliasesRef,
    enableSpeedwalkRef,
    activeCharacterRef,
    triggerRunnerRef,
    globalScriptRef,
    commandSeparatorRef,
  });
  // Loadout auto-verify — after hand-affecting events, the tracker fires
  // this gagged eq refresher to replace its heuristic guess with truth
  refreshEquipRef.current = refreshEquip;

  // First-launch: auto-open Guide panel
  useEffect(() => {
    if (!settingsLoadedRef.current || appSettings.hasSeenGuide) return;
    const timer = setTimeout(() => setActivePanel('help'), 500);
    return () => clearTimeout(timer);
  }, [appSettings.hasSeenGuide]);

  const readoutConfigs: ReadoutConfig[] = useMemo(
    () => [
      {
        id: 'health',
        data: health,
        icon: <HeartIcon size={11} />,
        tooltip: (d) => d.message ?? '',
        dangerThreshold: 5,
      },
      {
        id: 'concentration',
        data: concentration,
        icon: <FocusIcon size={11} />,
        tooltip: (d) => d.message ?? '',
        filterKey: 'concentration',
        dangerThreshold: 6,
      },
      {
        id: 'aura',
        data: aura ? { ...aura, mudColor: auraMudColor, mudColors: auraMudColors } : null,
        icon: <AuraIcon size={11} />,
        tooltip: (d) =>
          d.key === 'none' ? 'You have no aura.' : `Your aura appears to be ${d.descriptor}.`,
        filterKey: 'aura',
        dangerThreshold: 99,
      },
      {
        id: 'hunger',
        data: hunger,
        icon: <FoodIcon size={11} />,
        tooltip: (d) => `You are ${d.descriptor}.`,
        filterKey: 'hunger',
        dangerThreshold: 7,
      },
      {
        id: 'thirst',
        data: thirst,
        icon: <DropletIcon size={11} />,
        tooltip: (d) => `You are ${d.descriptor}.`,
        filterKey: 'thirst',
        dangerThreshold: 7,
      },
      {
        id: 'encumbrance',
        data: encumbrance,
        icon: <WeightIcon size={11} />,
        tooltip: (d) => d.descriptor ?? '',
        filterKey: 'encumbrance',
        dangerThreshold: 5,
      },
      {
        id: 'movement',
        data: movement,
        icon: <BootIcon size={11} />,
        tooltip: (d) => d.descriptor ?? '',
        filterKey: 'movement',
        dangerThreshold: 6,
      },
      {
        id: 'alignment',
        data: alignment,
        icon: <AlignmentIcon size={11} />,
        tooltip: (d) =>
          d.key === 'none' ? "You don't feel strongly about anything." : `${d.label}`,
        filterKey: 'alignment',
        dangerThreshold: 99,
      },
    ],
    [
      health,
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
        };
      });
    tauriInvoke?.('broadcast_companion_vitals', { readouts });
  }, [readoutConfigs, statusBarOrder, theme]);

  // The phone masks its input and keeps the password out of history
  useEffect(() => {
    tauriInvoke?.('broadcast_companion_state', { key: 'input', data: { passwordMode } });
  }, [passwordMode]);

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

  // Mirror the Who snapshot to companion clients (online players list).
  useEffect(() => {
    const data = whoSnapshot
      ? {
          players: whoSnapshot.players.map((p) => ({
            name: p.name,
            guild: p.guild,
            state: p.state,
            color: mudColorToCss(p.nameColor, theme) ?? null,
            isTitle: p.isTitle,
          })),
          totalEstimated: whoSnapshot.totalEstimated,
          activeThisMonth: whoSnapshot.activeThisMonth,
          activeToday: whoSnapshot.activeToday,
        }
      : null;
    tauriInvoke?.('broadcast_companion_state', { key: 'who', data });
  }, [whoSnapshot, theme]);

  // Mirror improve counters to companion clients (active counter + rates).
  useEffect(() => {
    const now = Date.now();
    const data = improveCounters.counters
      .filter((c) => !c.archived)
      .slice()
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((c) => {
        const elapsed =
          c.accumulatedMs +
          (c.status === 'running' && c.lastResumedAt ? awakeMs(c.lastResumedAt, now) : 0);
        const perHour = elapsed > 0 ? c.totalImps / (elapsed / 3_600_000) : 0;
        return {
          id: c.id,
          name: c.name,
          status: c.status,
          totalImps: c.totalImps,
          perHour: Math.round(perHour * 10) / 10,
          active: c.id === improveCounters.activeCounterId,
        };
      });
    tauriInvoke?.('broadcast_companion_state', { key: 'counters', data });
  }, [improveCounters.counters, improveCounters.activeCounterId]);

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
    const data = quickButtonsCRUD.items.map((btn) => {
      const isToggle = !!btn.toggle;
      let on = false;
      if (isToggle) {
        const v = getVariableByName(btn.toggle!.variable);
        on = !!v && v !== '0';
      }
      return {
        id: btn.id,
        label: isToggle ? (on ? btn.toggle!.onLabel : btn.toggle!.offLabel) : btn.label,
        color: isToggle ? (on ? btn.toggle!.onColor : btn.toggle!.offColor) : btn.color,
        enabled: btn.enabled,
        toggle: isToggle,
        on,
      };
    });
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
      toggleFilter: toggleChatFilter,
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
      toggleChatFilter,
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

  const counterEcho = useCallback(
    (id: string, action: string) => {
      const c = improveCounters.counters.find((c) => c.id === id);
      if (c) writeToTerm(`\x1b[36m[Counter "${c.name}" ${action}]\x1b[0m\r\n`);
    },
    [improveCounters.counters, writeToTerm]
  );

  const counterValue = useMemo(
    () => ({
      ...improveCounters,
      startCounter: (id: string) => {
        counterEcho(id, 'started');
        improveCounters.startCounter(id);
      },
      pauseCounter: (id: string) => {
        counterEcho(id, 'paused');
        improveCounters.pauseCounter(id);
      },
      resumeCounter: (id: string) => {
        counterEcho(id, 'resumed');
        improveCounters.resumeCounter(id);
      },
      stopCounter: (id: string) => {
        counterEcho(id, 'stopped');
        improveCounters.stopCounter(id);
      },
      clearCounter: (id: string) => {
        counterEcho(id, 'cleared');
        improveCounters.clearCounter(id);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callbacks are stable (useCallback), only state values change
    [
      improveCounters.counters,
      improveCounters.activeCounterId,
      improveCounters.periodLengthMinutes,
      counterEcho,
    ]
  );
  const counterValueRef = useLatestRef(counterValue);

  // Toggle active counter: stopped→running, running→paused, paused→running
  const toggleActiveCounter = useCallback(() => {
    const { activeCounterId, counters } = improveCounters;
    if (!activeCounterId) return;
    const counter = counters.find((c) => c.id === activeCounterId);
    if (!counter) return;
    if (counter.status === 'running') counterValue.pauseCounter(activeCounterId);
    else if (counter.status === 'paused') counterValue.resumeCounter(activeCounterId);
    else counterValue.startCounter(activeCounterId);
  }, [improveCounters, counterValue]);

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
      refreshHands: refreshEquip,
      refreshFull: loadout.refreshFull,
    }),
    [loadout.state, refreshEquip, loadout.refreshFull]
  );

  // CommandInput context value
  const commandInputValue = useMemo(
    () => ({
      connected,
      disabled: !connected,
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
      activeTimers: activeTimerBadges,
      onToggleTimer: handleToggleTimer,
      initialHistory: commandHistory,
      onHistoryChange: handleHistoryChange,
      actionBlocked: blockerState.blocked,
      actionBlockLabel: blockerState.blockLabel,
      actionQueueLength: blockerState.queueLength,
      movementMode,
      onToggleMovementMode: cycleMovementMode,
      babelEnabled: appSettings.babelEnabled,
      babelLanguage: appSettings.babelLanguage,
      babelNextAt,
      onToggleBabel: () => appSettings.updateBabelEnabled(false),
      inscriberActive: inscriberState.active,
      inscriberSpell: inscriberState.spell,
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
      refreshActive: refreshState.active,
      refreshTargets: refreshState.targets.map((t) => t.name),
      refreshCurrentTarget: refreshState.currentTarget,
      refreshCycleCount: refreshState.cycleCount,
      onStopRefresh: () =>
        autoRefreshRef.current.stop((msg) => writeToTerm(`\x1b[36m${msg}\x1b[0m\r\n`)),
      powercastActive: powercastState.active,
      powercastPhase: powercastState.phase,
      powercastWaitingFor: powercastState.waitingFor,
      powercastAuraLabel: autoPowercastRef.current.auraLevel?.label ?? null,
      powercastChannelsDone: powercastState.channelsDone,
      powercastChannelCount: powercastState.channelCount,
      powercastCycleCount: powercastState.cycleCount,
      onStopPowercast: () =>
        autoPowercastRef.current.stop((msg) => writeToTerm(`\x1b[36m${msg}\x1b[0m\r\n`)),
      announceMode: appSettings.announceMode,
      onStopAnnounce: () => {
        appSettings.updateAnnounceMode('off');
        appSettings.updateAnnouncePetMode('off');
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- appSettings' update callbacks are stable (useCallback); only the settings values listed change
    [
      autoInscriberRef,
      autoCasterRef,
      autoConcRef,
      autoRefreshRef,
      autoPowercastRef,
      connected,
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
      activeTimerBadges,
      handleToggleTimer,
      commandHistory,
      handleHistoryChange,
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
      refreshState,
      powercastState,
      appSettings.announceMode,
      appSettings.updateAnnounceMode,
      appSettings.updateAnnouncePetMode,
      writeToTerm,
    ]
  );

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
  const handleBetaScreenshot = useCallback(
    () => screenshotOf(beta.terminalRef.current),
    [screenshotOf, beta.terminalRef]
  );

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
      activeServer,
    }),
    [appSettings, setPortraitMode, switchCharacter, connected, activeServer]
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
                                <WhoProvider value={whoValue}>
                                  <WhoTitleProvider value={whoTitleState}>
                                    <PanelProvider
                                      layout={panelLayout}
                                      activePanel={activePanel}
                                      togglePanel={togglePanel}
                                      closePanel={closePanel}
                                      pinPanel={pinPanel}
                                      portrait={portrait}
                                    >
                                      <SpotlightProvider>
                                        <div className="flex flex-col h-dvh bg-bg-canvas text-text-primary relative p-1 gap-1 overflow-hidden">
                                          <Toolbar
                                            connected={connected}
                                            beta={mainServerShown === 'beta'}
                                            statusMessage={statusMessage}
                                            companionClients={companionClients}
                                            onReconnect={handleReconnect}
                                            onDisconnect={handleDisconnect}
                                            onScreenshot={handleScreenshot}
                                          />
                                          <div
                                            className={cn(
                                              'flex-1 overflow-hidden flex gap-1 relative',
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
                                                  heightRatios={panelHeights.left}
                                                  onHeightRatiosChange={onLeftHeightRatiosChange}
                                                />
                                                {panelLayout.left.length > 0 && (
                                                  <ResizeHandle
                                                    side="left"
                                                    axis={portrait ? 'y' : 'x'}
                                                    onMouseDown={leftResize.handleMouseDown}
                                                    isDragging={leftResize.isDragging}
                                                    constrained={
                                                      effectiveLeftSize < pinnedSizes.left
                                                    }
                                                    onCollapse={collapseLeft}
                                                  />
                                                )}
                                              </>
                                            ) : leftIsCollapsed && panelLayout.left.length > 0 ? (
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
                                                  collapsedSides.left && !budget.leftCollapsed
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
                                                {betaTabShown && (
                                                  <ScreenTabs
                                                    active={screenTab}
                                                    live={{
                                                      label:
                                                        mainServerShown === 'beta'
                                                          ? 'Main'
                                                          : 'Live',
                                                      connected,
                                                      unread: unreadTabs.live,
                                                      status: statusMessage,
                                                      color:
                                                        mainServerShown === 'beta'
                                                          ? '#f59e0b'
                                                          : '#56b6c2',
                                                    }}
                                                    beta={{
                                                      label: 'Beta',
                                                      connected: beta.connected,
                                                      unread: unreadTabs.beta,
                                                      status: beta.statusMessage,
                                                      color: '#f59e0b',
                                                    }}
                                                    onSelect={selectScreenTab}
                                                    onBetaPower={
                                                      beta.connected
                                                        ? beta.disconnect
                                                        : beta.connect
                                                    }
                                                  />
                                                )}
                                                {/* Both screens stay laid out so each keeps its size; the one
                                                  in the background is just hidden */}
                                                <div className="flex-1 overflow-hidden rounded-lg flex flex-col relative">
                                                  <div
                                                    className={cn(
                                                      'absolute inset-0 flex flex-col',
                                                      onBetaTab && 'invisible pointer-events-none'
                                                    )}
                                                  >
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
                                                      active={!onBetaTab}
                                                    />
                                                  </div>
                                                  {betaTabShown && (
                                                    <div
                                                      className={cn(
                                                        'absolute inset-0 flex flex-col',
                                                        !onBetaTab &&
                                                          'invisible pointer-events-none'
                                                      )}
                                                    >
                                                      <Terminal
                                                        terminalRef={beta.terminalRef}
                                                        inputRef={betaInputRef}
                                                        theme={xtermTheme}
                                                        display={display}
                                                        onUpdateDisplay={updateDisplay}
                                                        onAddToTrigger={handleAddToTrigger}
                                                        onGagLine={handleGagLine}
                                                        onOpenInNotes={handleOpenInNotes}
                                                        onScreenshot={handleBetaScreenshot}
                                                        active={onBetaTab}
                                                      />
                                                    </div>
                                                  )}
                                                  {/* Beta outline: lies over the screen's own edge
                                                    padding, so it covers no text and never takes
                                                    a click */}
                                                  <div
                                                    aria-hidden="true"
                                                    className={cn(
                                                      'absolute inset-0 pointer-events-none z-10 rounded-lg border-2 transition-opacity duration-200',
                                                      showBetaOutline ? 'opacity-100' : 'opacity-0'
                                                    )}
                                                    style={{
                                                      // #rrggbb plus an alpha pair: a 70% line, an 18% glow
                                                      borderColor: `${betaOutlineColor}b3`,
                                                      boxShadow: `inset 0 0 10px ${betaOutlineColor}2e`,
                                                    }}
                                                  />
                                                </div>
                                                {/* Quick buttons (Live only: they drive the live game) */}
                                                <div className={onBetaTab ? 'hidden' : 'contents'}>
                                                  <QuickButtonBar
                                                    buttons={quickButtonsCRUD.items}
                                                    onFire={fireQuickButton}
                                                    onAdd={quickButtonsCRUD.add}
                                                    onUpdate={quickButtonsCRUD.update}
                                                    onDelete={quickButtonsCRUD.remove}
                                                    onReorder={quickButtonsCRUD.reorder}
                                                    getVariable={getVariableByName}
                                                  />
                                                </div>
                                                {/* Status bar + command input */}
                                                <div className="rounded-lg bg-bg-primary overflow-hidden shrink-0">
                                                  <div
                                                    ref={statusBarRef}
                                                    data-help-id="status-bar"
                                                    className={cn(
                                                      'flex items-center gap-1 px-1.5 py-0.5',
                                                      onBetaTab && 'hidden'
                                                    )}
                                                    style={{
                                                      background:
                                                        'linear-gradient(to bottom, #1e1e1e, #1a1a1a)',
                                                    }}
                                                  >
                                                    {loggedIn && (
                                                      <SortableStatusBar
                                                        items={readoutConfigs}
                                                        order={statusBarOrder}
                                                        onReorder={reorderStatusBar}
                                                        theme={theme}
                                                        autoCompact={autoCompact}
                                                        compactReadouts={compactReadouts}
                                                        filterFlags={filterFlags}
                                                        toggleFilter={toggleFilter}
                                                        toggleCompactReadout={toggleCompactReadout}
                                                      />
                                                    )}
                                                    <div className="ml-auto">
                                                      <GameClock
                                                        compact={
                                                          autoCompact || !!compactReadouts.clock
                                                        }
                                                        onToggleCompact={() =>
                                                          toggleCompactReadout('clock')
                                                        }
                                                      />
                                                    </div>
                                                  </div>
                                                  <div
                                                    className={onBetaTab ? 'hidden' : 'contents'}
                                                  >
                                                    <CommandInput
                                                      ref={inputRef}
                                                      onSend={handleSend}
                                                      onReconnect={reconnect}
                                                      promptChar={display.promptChar}
                                                      promptColor={display.promptColor}
                                                    />
                                                  </div>
                                                  {betaTabShown && (
                                                    <div
                                                      className={onBetaTab ? 'contents' : 'hidden'}
                                                    >
                                                      <CommandInputProvider value={beta.inputState}>
                                                        <CommandInput
                                                          ref={betaInputRef}
                                                          onSend={beta.send}
                                                          onReconnect={beta.connect}
                                                          promptChar={display.promptChar}
                                                          promptColor={display.promptColor}
                                                        />
                                                      </CommandInputProvider>
                                                    </div>
                                                  )}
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
                                                      onMouseDown={rightResize.handleMouseDown}
                                                      isDragging={rightResize.isDragging}
                                                      constrained={
                                                        effectiveRightSize < pinnedSizes.right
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
                                                    heightRatios={panelHeights.right}
                                                    onHeightRatiosChange={onRightHeightRatiosChange}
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
                                                    collapsedSides.right && !budget.rightCollapsed
                                                      ? expandRight
                                                      : undefined
                                                  }
                                                />
                                              ) : null}
                                            </div>

                                            {/* Slide-out overlays */}
                                            <SlideOut panel="appearance">
                                              <ColorSettings
                                                theme={theme}
                                                onUpdateColor={updateColor}
                                                onResetColor={resetColor}
                                                onReset={resetAll}
                                                display={display}
                                                onUpdateDisplay={updateDisplay}
                                                onResetDisplay={resetDisplay}
                                                debugMode={debugMode}
                                                onToggleDebug={toggleDebug}
                                                onClose={closePanel}
                                              />
                                            </SlideOut>
                                            <SlideOut panel="settings">
                                              <SettingsPanel onClose={closePanel} />
                                            </SlideOut>
                                            <SlideOut panel="skills" pinnable="skills">
                                              <SkillPanel mode="slideout" />
                                            </SlideOut>
                                            <SlideOut panel="chat" pinnable="chat">
                                              <ChatPanel mode="slideout" />
                                            </SlideOut>
                                            <SlideOut panel="counter" pinnable="counter">
                                              <CounterPanel mode="slideout" />
                                            </SlideOut>
                                            <SlideOut panel="notes" pinnable="notes">
                                              <NotesPanel mode="slideout" />
                                            </SlideOut>
                                            <SlideOut panel="aliases">
                                              <AliasPanel onClose={closePanel} />
                                            </SlideOut>
                                            <SlideOut panel="triggers">
                                              <TriggerPanel
                                                onClose={closePanel}
                                                onTestSound={(name) =>
                                                  soundLibraryRef.current.play(name)
                                                }
                                              />
                                            </SlideOut>
                                            <SlideOut panel="timers">
                                              <TimerPanel onClose={closePanel} />
                                            </SlideOut>
                                            <SlideOut panel="macros">
                                              <MacroPanel
                                                onClose={closePanel}
                                                macros={macrosCRUD.items}
                                                onAdd={macrosCRUD.add}
                                                onUpdate={macrosCRUD.update}
                                                onDelete={macrosCRUD.remove}
                                              />
                                            </SlideOut>
                                            <SlideOut panel="variables">
                                              <VariablePanel onClose={closePanel} />
                                            </SlideOut>
                                            <SlideOut panel="scripts">
                                              <ScriptPanel
                                                script={globalScript}
                                                onSave={saveGlobalScript}
                                                onClose={closePanel}
                                              />
                                            </SlideOut>
                                            <SlideOut panel="map" pinnable="map">
                                              <MapPanel mode="slideout" />
                                            </SlideOut>
                                            <SlideOut panel="alloc" pinnable="alloc">
                                              <AllocPanel mode="slideout" />
                                            </SlideOut>
                                            <SlideOut panel="currency" pinnable="currency">
                                              <CurrencyPanel mode="slideout" />
                                            </SlideOut>
                                            <SlideOut panel="babel" pinnable="babel">
                                              <BabelPanel mode="slideout" />
                                            </SlideOut>
                                            <SlideOut panel="who" pinnable="who">
                                              <WhoPanel mode="slideout" />
                                            </SlideOut>
                                            <SlideOut panel="loadout" pinnable="loadout">
                                              <LoadoutPanel mode="slideout" />
                                            </SlideOut>
                                            {activePanel === 'logs' && (
                                              <LogViewerModal onClose={closePanel} />
                                            )}
                                            <SlideOut panel="help">
                                              <HelpPanel onClose={closePanel} />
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
                                  </WhoTitleProvider>
                                </WhoProvider>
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
