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
export type DockSide = 'left' | 'right';
/** Where the pinned panels go: beside the game screen ('sides'), above and
 *  below it ('stacked'), above it and in a column on its right
 *  ('top-right'), or whichever fits the window's shape ('auto': above and
 *  below when the window is taller than wide) */
export type DockLayout = 'auto' | 'sides' | 'stacked' | 'top-right';
/** Which docks sit above or below the game screen (true) rather than beside
 *  it: the left dock goes on top, the right one below */
export type DockStacking = { left: boolean; right: boolean };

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
