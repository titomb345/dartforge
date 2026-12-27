/** Which keys a macro can have, and which ones DartForge uses itself */

import {
  formatHotkey,
  hotkeyToString,
  isNumpadKey,
  type HotkeyCombo,
  type Macro,
} from '../types/macro';
import type { Panel } from '../types';
import { PANEL_SHORTCUTS } from './panelShortcuts';

export interface AppKey {
  /** As they are printed; several ways apart */
  keys: string[][];
  does: string;
  /** As hotkeyToString has them */
  combos: string[];
  /** No macro can have it */
  fixed?: true;
}

const PANEL_NAMES: Record<Panel, string> = {
  who: 'Social',
  chat: 'Chat',
  counter: 'Counters',
  skills: 'Skills',
  notes: 'Notes',
  map: 'Map',
  alloc: 'Allocations',
  body: 'Body',
  currency: 'Currency',
  babel: 'Babel',
  aliases: 'Aliases',
  triggers: 'Triggers',
  timers: 'Timers',
  macros: 'Macros',
  variables: 'Variables',
  scripts: 'Shared script',
  logs: 'Session logs',
  appearance: 'Look',
  settings: 'Settings',
  help: 'the Guide',
};

export const APP_KEYS: AppKey[] = [
  ...PANEL_SHORTCUTS.map(({ panel, mod, code, key }) => ({
    keys: [[mod === 'ctrl' ? 'Ctrl' : 'Alt', key]],
    does: `opens ${PANEL_NAMES[panel]}`,
    combos: [`${mod}+${code.toLowerCase()}`],
  })),
  { keys: [['Ctrl', 'H']], does: 'opens the command history', combos: ['ctrl+keyh'] },
  { keys: [['Ctrl', 'Q']], does: 'shows the code for your phone', combos: ['ctrl+keyq'] },
  { keys: [['Alt', 'W']], does: 'shows when each line came in', combos: ['alt+keyw'] },
  {
    keys: [
      ['Ctrl', 'V'],
      ['Ctrl', 'X'],
    ],
    does: 'pastes and cuts',
    combos: ['ctrl+keyv', 'ctrl+keyx'],
  },
  {
    keys: [
      ['Ctrl', 'A'],
      ['Ctrl', 'Z'],
    ],
    does: 'selects all, takes back what you typed',
    combos: ['ctrl+keya', 'ctrl+keyz'],
  },
  { keys: [['Ctrl', 'C']], does: 'copies', combos: ['ctrl+keyc'], fixed: true },
  { keys: [['Ctrl', 'F']], does: 'searches the game screen', combos: ['ctrl+keyf'], fixed: true },
  {
    keys: [['Ctrl', 'Shift', 'S']],
    does: 'copies a picture of the game screen',
    combos: ['ctrl+shift+keys'],
    fixed: true,
  },
  {
    keys: [
      ['Ctrl', '+'],
      ['Ctrl', '-'],
      ['Ctrl', '0'],
    ],
    does: 'makes the game text larger, smaller, normal',
    combos: ['ctrl+equal', 'ctrl+shift+equal', 'ctrl+minus', 'ctrl+digit0'],
    fixed: true,
  },
  { keys: [['Tab']], does: 'finishes the word you type', combos: ['tab'], fixed: true },
  { keys: [['Enter']], does: 'sends', combos: ['enter', 'shift+enter'], fixed: true },
  {
    keys: [['Esc']],
    does: 'closes a panel, clears what you type',
    combos: ['escape'],
    fixed: true,
  },
  {
    keys: [['↑'], ['↓']],
    does: 'goes through what you typed before',
    combos: ['arrowup', 'arrowdown'],
    fixed: true,
  },
];

export interface KeyVerdict {
  ok: boolean;
  /** Why not, or what it means to take it */
  note: string | null;
}

/** Can a macro have these keys? */
export function judgeKeys(combo: HotkeyCombo, macros: readonly Macro[], ownId: string): KeyVerdict {
  const said = formatHotkey(combo);
  const no = (note: string) => ({ ok: false, note });
  const id = hotkeyToString(combo);
  if (isNumpadKey(combo.key))
    return no('The number pad has its own keys: change them under your macros');
  const app = APP_KEYS.find((k) => k.combos.includes(id));
  if (app?.fixed) return no(`${said} is taken: it ${app.does}`);
  const bare = !combo.ctrl && !combo.alt;
  if (bare && !combo.shift && !/^F\d+$/.test(combo.key))
    return no('Hold Ctrl, Alt or Shift with it, or take one of F1 to F12');
  const other = macros.find((m) => m.id !== ownId && hotkeyToString(m.hotkey) === id);
  if (other) return no(`${said} is taken: your macro “${macroTitle(other)}” has it`);
  if (app) return { ok: true, note: `${said} ${app.does} now. Your macro goes first` };
  if (
    bare &&
    combo.shift &&
    /^(Key|Digit|Minus|Equal|Bracket|Back|Semi|Quote|Comma|Period|Slash|Space)/.test(combo.key)
  )
    return { ok: true, note: `You can no longer type what ${said} types` };
  return { ok: true, note: null };
}

/** What a macro is called: its name, else what it does */
export function macroTitle({ name, body, bodyMode }: Macro): string {
  return (
    name.trim() || (bodyMode === 'script' ? 'script' : body.trim().split('\n')[0]) || 'no name'
  );
}
