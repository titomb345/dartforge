import { createContext, useContext } from 'react';
import type { ActiveTimerBadge } from '../hooks/useTimerEngines';
import type { MovementMode } from '../lib/movementMode';
import type { AutoChannelState } from '../lib/autoChannel';
import type { AutoPowercastNext, AutoPowercastPhase } from '../lib/autoPowercast';
import type { AnnounceMode } from '../types';

export interface CommandInputState {
  // Connection
  connected: boolean;
  /** A character is in */
  loggedIn: boolean;
  passwordMode: boolean;
  skipHistory: boolean;
  // Refs
  recentLinesRef: React.RefObject<string[]>;
  // Counter
  onToggleCounter?: () => void;
  // Anti-idle
  antiIdleEnabled: boolean;
  antiIdleCommand: string;
  antiIdleMinutes: number;
  antiIdleNextAt: number | null;
  onToggleAntiIdle: () => void;
  // Alignment
  alignmentTrackingEnabled: boolean;
  alignmentTrackingMinutes: number;
  alignmentNextAt: number | null;
  onToggleAlignmentTracking: () => void;
  // Who auto-refresh
  whoAutoRefreshEnabled: boolean;
  whoRefreshMinutes: number;
  whoNextAt: number | null;
  onToggleWhoAutoRefresh: () => void;
  // Held-equipment auto-refresh (Loadout)
  equipAutoRefreshEnabled: boolean;
  equipRefreshMinutes: number;
  equipNextAt: number | null;
  onToggleEquipAutoRefresh: () => void;
  statsCheckEnabled: boolean;
  statsCheckMinutes: number;
  statsNextAt: number | null;
  onToggleStatsCheck: () => void;
  // Action blocking
  actionBlocked: boolean;
  actionBlockLabel: string | null;
  /** Commands waiting for it to end */
  actionQueue: readonly string[];
  /** Take one out (the command too: the queue may have moved on) */
  onDropQueued: (index: number, command: string) => void;
  onClearQueue: () => void;
  /** Send them now, like /unblock */
  onReleaseQueue: () => void;
  // Movement mode
  movementMode: MovementMode;
  onToggleMovementMode: () => void;
  // Babel
  babelEnabled: boolean;
  babelLanguage: string;
  babelNextAt: number | null;
  onToggleBabel: () => void;
  // Auto-inscriber
  inscriberActive: boolean;
  inscriberSpell: string | null;
  /** The aura it waits for, in words, while it does */
  inscriberAwaits: string | null;
  inscriberCycleCount: number;
  onStopInscriber: () => void;
  // Auto-caster
  casterActive: boolean;
  casterSpell: string | null;
  casterPower: number | null;
  casterCycleCount: number;
  casterWeightMode: boolean;
  casterCarriedWeight: number;
  casterWeightItem: string;
  onStopCaster: () => void;
  // Auto-conc
  concActive: boolean;
  concAction: string | null;
  concCycleCount: number;
  onStopConc: () => void;
  // Auto-study
  studyActive: boolean;
  studyLabel: string | null;
  studyCycleCount: number;
  studyDelaySeconds: number;
  onStopStudy: () => void;
  // Auto-refresh
  refreshActive: boolean;
  refreshTargets: string[];
  refreshCurrentTarget: string | null;
  refreshCycleCount: number;
  onStopRefresh: () => void;
  // Auto-powercast
  powercastActive: boolean;
  powercastPaused: boolean;
  powercastPhase: AutoPowercastPhase;
  powercastWaitingFor: AutoPowercastNext | null;
  powercastAuraLabel: string | null;
  powercastChannelsDone: number;
  powercastChannelCount: number;
  powercastCycleCount: number;
  onStopPowercast: () => void;
  // Auto-channel
  channelState: AutoChannelState;
  /** What a powercast costs: the spell casting count (0: not known) */
  castCost: number;
  onStopChannel: () => void;
  // Announce
  announceMode: AnnounceMode;
  onStopAnnounce: () => void;

  /** A chip did what this command does: toggle buttons with it go to that step */
  onDoneBy: (command: string) => void;
  // Custom timers
  activeTimers: ActiveTimerBadge[];
  /** When each running timer goes off next, by its id */
  timerNextFires: Readonly<Record<string, number>>;
  onToggleTimer: (id: string) => void;
  // History
  initialHistory: string[];
  onHistoryChange: (history: string[]) => void;
  /** Kept at the top of the history panel */
  pinnedCommands: readonly string[];
  onTogglePinned: (command: string) => void;
}

const CommandInputContext = createContext<CommandInputState | null>(null);

export const CommandInputProvider = CommandInputContext.Provider;

export function useCommandInputContext(): CommandInputState {
  const ctx = useContext(CommandInputContext);
  if (!ctx) throw new Error('useCommandInputContext must be used within a CommandInputProvider');
  return ctx;
}
