export type MacroId = string;

export interface HotkeyCombo {
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

export interface Macro {
  id: MacroId;
  name: string;
  hotkey: HotkeyCombo;
  body: string;
  bodyMode: 'commands' | 'script';
  enabled: boolean;
}

/** The keys of a combo as they are printed on the keyboard */
export function hotkeyParts(h: HotkeyCombo): string[] {
  return [
    ...(h.ctrl ? ['Ctrl'] : []),
    ...(h.alt ? ['Alt'] : []),
    ...(h.shift ? ['Shift'] : []),
    prettyKeyName(h.key),
  ];
}

/** Format a hotkey combo for display, e.g. "Ctrl+Alt+F5" */
export const formatHotkey = (h: HotkeyCombo): string => hotkeyParts(h).join('+');

function prettyKeyName(key: string): string {
  // Function keys
  if (/^F\d+$/.test(key)) return key;
  // Single character
  if (key.length === 1) return key.toUpperCase();
  // Named keys
  const map: Record<string, string> = {
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Space: 'Space',
  };
  if (key in map) return map[key];
  // Strip "Key" / "Digit" prefix from event.code values
  if (key.startsWith('Key')) return key.slice(3);
  if (key.startsWith('Digit')) return key.slice(5);
  return key;
}

/** Build a canonical string key for lookup, e.g. "ctrl+alt+f5" */
export function hotkeyToString(h: HotkeyCombo): string {
  const parts: string[] = [];
  if (h.ctrl) parts.push('ctrl');
  if (h.alt) parts.push('alt');
  if (h.shift) parts.push('shift');
  parts.push(h.key.toLowerCase());
  return parts.join('+');
}

/** Build a HotkeyCombo from a keyboard event. Returns null for modifier-only keys. */
export function hotkeyFromEvent(e: KeyboardEvent): HotkeyCombo | null {
  // Ignore bare modifier presses
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return null;
  return {
    key: e.code || e.key,
    ctrl: e.ctrlKey,
    alt: e.altKey,
    shift: e.shiftKey,
  };
}

/** Check if a hotkey overlaps with numpad keys */
export function isNumpadKey(code: string): boolean {
  return code.startsWith('Numpad');
}
