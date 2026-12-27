import { createContext, useContext } from 'react';
import type { ChatFilters } from '../types/chat';
import type { TimerBadgeKind, TimestampFormat, CharacterProfile } from '../hooks/useAppSettings';
import type { GagGroupId, GagGroupSettings } from '../lib/gagPatterns';

export interface AppSettingsState {
  // Anti-idle
  antiIdleEnabled: boolean;
  antiIdleCommand: string;
  antiIdleMinutes: number;
  updateAntiIdleEnabled: (v: boolean) => void;
  updateAntiIdleCommand: (v: string) => void;
  updateAntiIdleMinutes: (v: number) => void;
  // Alignment tracking
  alignmentTrackingEnabled: boolean;
  alignmentTrackingMinutes: number;
  updateAlignmentTrackingEnabled: (v: boolean) => void;
  updateAlignmentTrackingMinutes: (v: number) => void;
  // Output transforms
  boardDatesEnabled: boolean;
  stripPromptsEnabled: boolean;
  antiSpamEnabled: boolean;
  antiSpamThreshold: number;
  updateBoardDatesEnabled: (v: boolean) => void;
  updateStripPromptsEnabled: (v: boolean) => void;
  updateAntiSpamEnabled: (v: boolean) => void;
  updateAntiSpamThreshold: (v: number) => void;
  // Buffer sizes
  terminalScrollback: number;
  commandHistorySize: number;
  chatHistorySize: number;
  updateTerminalScrollback: (v: number) => void;
  updateCommandHistorySize: (v: number) => void;
  updateChatHistorySize: (v: number) => void;
  // Timestamp
  timestampFormat: TimestampFormat;
  updateTimestampFormat: (v: TimestampFormat) => void;
  // Command echo
  commandEchoEnabled: boolean;
  updateCommandEchoEnabled: (v: boolean) => void;
  // Timer badges
  showTimerBadges: boolean;
  updateShowTimerBadges: (v: boolean) => void;
  /** Countdowns left out while the others show */
  hiddenTimerBadges: TimerBadgeKind[];
  updateHiddenTimerBadges: (v: TimerBadgeKind[]) => void;
  // Session logging
  sessionLoggingEnabled: boolean;
  updateSessionLoggingEnabled: (v: boolean) => void;
  // Numpad
  numpadMappings: Record<string, string>;
  updateNumpadMappings: (v: Record<string, string>) => void;
  // Backups
  autoBackupEnabled: boolean;
  updateAutoBackupEnabled: (v: boolean) => void;
  // Notifications
  chatNotifications: ChatFilters;
  updateChatNotifications: (v: ChatFilters) => void;
  toggleChatNotification: (type: keyof ChatFilters) => void;
  // Custom chimes / sound library
  customChime1: string | null;
  customChime2: string | null;
  customSounds: import('../hooks/useSoundLibrary').CustomSoundEntry[];
  updateCustomChime1: (v: string | null) => void;
  updateCustomChime2: (v: string | null) => void;
  updateCustomSounds: (v: import('../hooks/useSoundLibrary').CustomSoundEntry[]) => void;
  // Counter thresholds
  counterHotThreshold: number;
  counterColdThreshold: number;
  updateCounterHotThreshold: (v: number) => void;
  updateCounterColdThreshold: (v: number) => void;
  // Help guide
  hasSeenGuide: boolean;
  /** What was saved has been read: until then all are as they come */
  settingsLoaded: boolean;
  updateHasSeenGuide: (v: boolean) => void;
  // Action blocking
  actionBlockingEnabled: boolean;
  updateActionBlockingEnabled: (v: boolean) => void;
  /** Outline around the command input while an action is blocking commands */
  // Gag groups
  gagGroups: GagGroupSettings;
  updateGagGroups: (v: GagGroupSettings) => void;
  // NPC gags
  gaggedNpcs: string[];
  updateGaggedNpcs: (v: string[]) => void;
  // Babel language trainer
  babelEnabled: boolean;
  babelLanguage: string;
  babelIntervalSeconds: number;
  babelPhrases: string[];
  /** The one line Babel says; empty: any of its lines */
  babelLine: string;
  babelStopAtFluent: boolean;
  updateBabelEnabled: (v: boolean) => void;
  updateBabelLanguage: (v: string) => void;
  updateBabelIntervalSeconds: (v: number) => void;
  updateBabelPhrases: (v: string[]) => void;
  updateBabelLine: (v: string) => void;
  updateBabelStopAtFluent: (v: boolean) => void;
  // Post-sync commands
  postSyncEnabled: boolean;
  postSyncCommands: string;
  updatePostSyncEnabled: (v: boolean) => void;
  updatePostSyncCommands: (v: string) => void;
  // Panel font size (global default for all panels)
  panelFontSize: number;
  updatePanelFontSize: (v: number) => void;
  // Map panel view options
  mapShowFog: boolean;
  /** Room names on the town maps */
  mapShowLabels: boolean;
  /** Trees, peaks, waves on the world map */
  mapShowTerrainArt: boolean;
  updateMapShowFog: (v: boolean) => void;
  updateMapShowLabels: (v: boolean) => void;
  updateMapShowTerrainArt: (v: boolean) => void;
  // /door command — keyring slots to try when unlocking/locking
  doorKeys: number;
  updateDoorKeys: (v: number) => void;
  /** Directions, typed or from the number pad, go through closed doors */
  keypadDoors: boolean;
  updateKeypadDoors: (v: boolean) => void;
  // Town mapper kill switch (off = hex map only)
  townMapperEnabled: boolean;
  updateTownMapperEnabled: (v: boolean) => void;
  // Who list
  whoAutoRefreshEnabled: boolean;
  whoRefreshMinutes: number;
  whoFontSize: number | null;
  updateWhoAutoRefreshEnabled: (v: boolean) => void;
  updateWhoRefreshMinutes: (v: number) => void;
  updateWhoFontSize: (v: number | null) => void;
  // Loadout held-equipment refresh
  equipAutoRefreshEnabled: boolean;
  equipRefreshMinutes: number;
  updateEquipAutoRefreshEnabled: (v: boolean) => void;
  updateEquipRefreshMinutes: (v: number) => void;
  statsCheckEnabled: boolean;
  statsCheckMinutes: number;
  updateStatsCheckEnabled: (v: boolean) => void;
  updateStatsCheckMinutes: (v: number) => void;
  // Chat font size
  chatFontSize: number | null;
  updateChatFontSize: (v: number | null) => void;
  // Alloc font size
  allocFontSize: number | null;
  updateAllocFontSize: (v: number | null) => void;
  // Auto-login
  autoLoginEnabled: boolean;
  autoLoginActiveSlot: 0 | 1;
  autoLoginCharacters: [CharacterProfile | null, CharacterProfile | null];
  lastLoginTimestamp: number | null;
  lastLoginSlot: 0 | 1 | null;
  updateAutoLoginEnabled: (v: boolean) => void;
  updateAutoLoginActiveSlot: (v: 0 | 1) => void;
  updateAutoLoginCharacters: (v: [CharacterProfile | null, CharacterProfile | null]) => void;
  updateLastLoginTimestamp: (v: number | null) => void;
  updateLastLoginSlot: (v: 0 | 1 | null) => void;
  // Portrait mode: the left side's panels in a row above the game screen, and
  // six panels shared with the right column (at most three on top)
  portraitMode: boolean;
  updatePortraitMode: (v: boolean) => void;
  // Command separator
  commandSeparator: string;
  updateCommandSeparator: (v: string) => void;
  // Select-on-send
  selectOnSend: boolean;
  updateSelectOnSend: (v: boolean) => void;
  // Skill counts on readouts
  showSkillCounts: boolean;
  updateShowSkillCounts: (v: boolean) => void;
  // Collapsed panel groups
  collapsedTriggerGroups: string[];
  collapsedAliasGroups: string[];
  collapsedTimerGroups: string[];
  heldGagGroups: GagGroupId[];
  updateCollapsedTriggerGroups: (v: string[]) => void;
  updateCollapsedAliasGroups: (v: string[]) => void;
  updateCollapsedTimerGroups: (v: string[]) => void;
  updateHeldGagGroups: (v: GagGroupId[]) => void;
  // Mobile companion
  companionEnabled: boolean;
  companionPort: number;
  updateCompanionEnabled: (v: boolean) => void;
  updateCompanionPort: (v: number) => void;
  // Character switching (provided by App.tsx)
  onSwitchCharacter?: () => void;
  connected?: boolean;
}

const AppSettingsContext = createContext<AppSettingsState | null>(null);

export const AppSettingsProvider = AppSettingsContext.Provider;

export function useAppSettingsContext(): AppSettingsState {
  const ctx = useContext(AppSettingsContext);
  if (!ctx) throw new Error('useAppSettingsContext must be used within an AppSettingsProvider');
  return ctx;
}
