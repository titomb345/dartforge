/** The command line: what types into it, and what it sends */

import { useSyncExternalStore } from 'react';
import { typesNowhere } from '../lib/commandFocus';
import { hotkeyFromEvent, hotkeyToString } from '../types/macro';
import { link } from './link';
import { screen } from './screen';

/** A short buzz where the phone has one */
export function buzz(ms: number | number[] = 10): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Not allowed
  }
}

/** The field itself. Not held by React: a line that is being typed must not
 *  wait for anything, nor be touched by it */
let field: HTMLInputElement | null = null;
let wasPassword = false;
export const setField = (input: HTMLInputElement | null) => {
  field = input;
};
/** What is left of a password must not turn readable, nor be sent as a command */
link.subscribe(() => {
  const { password } = link.get();
  if (wasPassword && !password && field) field.value = '';
  wasPassword = password;
});
/** Right after the field turned into a password field: Chrome can leave the
 *  cursor stuck in front, and a password would go in backwards, unseen. Its
 *  text put in anew cures that (setting only the cursor does not) */
export function freshCursor(): void {
  if (!field) return;
  const text = field.value;
  field.value = `${text} `;
  field.value = text;
}
/** The same with several letters put in at once (pasted, say): now and then
 *  Chrome leaves the cursor in front of them, where nothing typed ever does */
export function cursorBehind(): void {
  if (!wasPassword || !field?.value || field.selectionStart !== 0) return;
  if (field.selectionEnd === 0) field.setSelectionRange(field.value.length, field.value.length);
}
export const focusLine = () => field?.focus({ preventScroll: true });

let historyIndex = -1;
/** What was typed before the first press of "up" */
let prefix = '';
export function forgetPlace(): void {
  historyIndex = -1;
  prefix = '';
}

/** Can't be sent: the text stays, the line shakes, the banner says why */
export function refuse(): void {
  link.refuse();
  buzz([40, 30, 40]);
  if (!field) return;
  field.classList.remove('ph-shake');
  void field.offsetWidth; // (starts it over)
  field.classList.add('ph-shake');
}

/** Sends this, or without it what is on the line */
export function send(command?: string): boolean {
  const typed = command === undefined;
  const text = typed ? (field?.value ?? '') : command;
  if (!link.canSend()) {
    refuse();
    return false;
  }
  link.command(text);
  forgetPlace();
  if (field && (typed || text === field.value || link.get().password)) field.value = '';
  // Whoever sends wants to see what comes next
  screen.toEnd();
  return true;
}

/** To the command before (or after) this one, of those that begin as typed */
export function throughHistory(up: boolean): void {
  if (!field) return;
  const { history } = link.get();
  if (historyIndex === -1 && up) prefix = field.value;
  const fitting = prefix ? history.filter((h) => h.startsWith(prefix)) : history;
  if (fitting.length === 0) return;
  const at = historyIndex >= 0 ? fitting.indexOf(history[historyIndex]) : -1;
  const next = up ? Math.min(at + 1, fitting.length - 1) : at - 1;
  if (next >= 0) {
    field.value = fitting[next];
    historyIndex = history.indexOf(fitting[next]);
  } else {
    field.value = prefix;
    historyIndex = -1;
  }
}

/** Puts a command on the line, to be changed or sent */
export function putOnLine(command: string): void {
  if (!field) return;
  field.value = command;
  forgetPlace();
  focusLine();
}

// ── The number pad of a real keyboard ───────────────────────────────

/** What its keys do where the player has not said */
const DEFAULT_NUMPAD: Record<string, string> = {
  Numpad7: 'nw',
  Numpad8: 'n',
  Numpad9: 'ne',
  Numpad4: 'w',
  Numpad5: 'd',
  Numpad6: 'e',
  Numpad1: 'sw',
  Numpad2: 's',
  Numpad3: 'se',
  Numpad0: 'u',
  NumpadAdd: 'back',
  NumpadDivide: '/counter info',
  NumpadMultiply: '/counter toggle',
  NumpadSubtract: '/movemode',
  NumpadDecimal: 'survey',
};
document.addEventListener(
  'keydown',
  (e) => {
    // (By `code`: the same with and without NumLock)
    if (!e.code?.startsWith('Numpad') || otherField(e.target)) return;
    if (link.get().atPrompt) return; // (digits of a password)
    const command = link.get().numpad[e.code] ?? DEFAULT_NUMPAD[e.code];
    if (!command) return;
    e.preventDefault();
    e.stopPropagation();
    send(command);
  },
  true
);

// ── The macros of the computer, by their keys ───────────────────────

document.addEventListener(
  'keydown',
  (e) => {
    if (otherField(e.target) || link.get().atPrompt) return;
    const combo = hotkeyFromEvent(e);
    const key = combo && hotkeyToString(combo);
    const macro = link.get().macros.find((m) => m.key === key);
    if (!macro) return;
    // (Else F1 opens the browser's own help)
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (!link.canSend()) return refuse();
    link.ask({ do: 'macro', id: macro.id });
    screen.toEnd();
  },
  true
);

// (After a click on a panel the line has the focus no more)
document.addEventListener('keydown', (e) => {
  if (!e.defaultPrevented && typesNowhere(e)) focusLine();
});

const FIELDS = 'input, textarea, select, [contenteditable]';
/** Another field than the command line: what is typed there is its own */
const otherField = (target: EventTarget | null) =>
  target instanceof Element && target !== field && target.matches(FIELDS);

// A tap anywhere on the game puts the cursor on the line, as on the computer.
// Not one on a panel or a button, nor one that marked text to copy.
document.addEventListener('click', (e) => {
  if (!(e.target instanceof Element)) return;
  if (e.target.closest(`button, a, label, [data-stay], ${FIELDS}`)) return;
  if (String(window.getSelection() ?? '')) return;
  if (document.activeElement !== field) focusLine();
});

// ── A mouse and a keyboard, or fingers ──────────────────────────────

const mouse = matchMedia('(pointer: fine)');
/** It is used with a mouse: a laptop, a computer */
export const useMouse = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      mouse.addEventListener('change', listener);
      return () => mouse.removeEventListener('change', listener);
    },
    () => mouse.matches
  );

/** The player has this page before them, not another tab or window. (Fingers
 *  need no focus: beside another app on a split screen it is looked at too) */
const isWatched = () =>
  document.visibilityState === 'visible' && (!mouse.matches || document.hasFocus());
export const useWatched = (): boolean =>
  useSyncExternalStore((listener) => {
    document.addEventListener('visibilitychange', listener);
    for (const event of ['focus', 'blur']) window.addEventListener(event, listener);
    return () => {
      document.removeEventListener('visibilitychange', listener);
      for (const event of ['focus', 'blur']) window.removeEventListener(event, listener);
    };
  }, isWatched);

// ── How much room there is ──────────────────────────────────────────

export interface Room {
  width: number;
  /** What the keyboard leaves */
  height: number;
  /** Without the keyboard */
  full: number;
  /** The phone's own keyboard is open */
  keyboard: boolean;
  /** For a field of a panel, not the command line */
  elsewhere: boolean;
}

/** A keyboard takes more than this; a browser's own bars less */
const KEYBOARD_PX = 140;
let room: Room = { width: 0, height: 0, full: 0, keyboard: false, elsewhere: false };
const listeners = new Set<() => void>();

function measure() {
  const view = window.visualViewport;
  // (A page pinched larger is not a smaller screen)
  const height = Math.round(view ? view.height * view.scale : window.innerHeight);
  const width = window.innerWidth;
  const active = document.activeElement;
  const typing = !!active?.matches('input, textarea');
  // The tallest it was at this width; another one is another fold or turn
  const full = room.width === width ? Math.max(room.full, height) : Math.max(height, outer(width));
  const keyboard = typing && full - height > KEYBOARD_PX;
  const next = { width, height, full, keyboard, elsewhere: keyboard && active !== field };
  if (Object.keys(next).every((k) => next[k as keyof Room] === room[k as keyof Room])) return;
  room = next;
  listeners.forEach((listener) => listener());
}
/** Turned or unfolded with the keyboard open: about what the screen has */
const outer = (width: number) =>
  Math.abs(window.screen.width - width) < 40 ? window.screen.height - 120 : 0;

measure();
for (const event of ['resize', 'orientationchange']) window.addEventListener(event, measure);
for (const event of ['focusin', 'focusout'])
  document.addEventListener(event, () => setTimeout(measure));
window.visualViewport?.addEventListener('resize', measure);
// A browser moves the whole page up to show the field: it fits as it is
window.visualViewport?.addEventListener('scroll', () => window.scrollTo(0, 0));

export const useRoom = (): Room =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => room
  );
