export type ClassMode = 'mage' | 'fighter' | 'multi';

export type AnnounceMode = 'off' | 'on' | 'brief' | 'verbose';

export type Panel =
  | 'appearance'
  | 'skills'
  | 'chat'
  | 'counter'
  | 'aliases'
  | 'triggers'
  | 'timers'
  | 'variables'
  | 'notes'
  | 'scripts'
  | 'settings'
  | 'map'
  | 'alloc'
  | 'currency'
  | 'who'
  | 'babel'
  | 'logs'
  | 'macros'
  | 'loadout'
  | 'help';

export type PinnablePanel =
  | 'skills'
  | 'chat'
  | 'counter'
  | 'notes'
  | 'map'
  | 'alloc'
  | 'currency'
  | 'who'
  | 'babel'
  | 'loadout';
/** A pinned-panel dock. 'left' is beside the game screen, or in portrait
 *  mode a full-width row above it; 'right' is always a column on its right. */
export type DockSide = 'left' | 'right';

export interface PanelLayout {
  left: PinnablePanel[];
  right: PinnablePanel[];
}

/** Shared props for panels that support pinning/docking. */
export interface PinnablePanelProps {
  mode?: 'slideout' | 'pinned';
}

export type { SkillTier, SkillRecord, CharacterSkillFile, SkillMatchResult } from './skills';
export type { QuickButtonId, QuickButton, QuickButtonToggle } from './quickButton';
export type { MacroId, Macro, HotkeyCombo } from './macro';
export {
  formatHotkey,
  hotkeyToString,
  hotkeyFromEvent,
  isReservedHotkey,
  isNumpadKey,
} from './macro';

export interface MudOutputPayload {
  data: string;
  ga: boolean;
}

export interface ConnectionStatusPayload {
  connected: boolean;
  message: string;
}

/**
 * One GMCP message from the game (beta only): structured data sent beside
 * the text. "Char.Vitals {...}" arrives as package "Char.Vitals" and data
 * "{...}", the JSON as sent (empty when the message has none).
 */
export interface GmcpPayload {
  package: string;
  data: string;
}

/**
 * Which DartMUD server to connect to: the real game, or the public test copy
 * at beta.dartmud.com (desktop only; the web proxy only reaches live).
 */
export type MudServer = 'live' | 'beta';
