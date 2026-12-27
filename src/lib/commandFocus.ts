/**
 * Hands the keys back to the command box after a mode that took them ends
 * (the town map editor). Clicking elsewhere leaves the focus on the page,
 * where typed commands go nowhere; the app registers its input here.
 */
let focusCommand: (() => void) | null = null;

export function registerCommandFocus(fn: (() => void) | null): void {
  focusCommand = fn;
}

export function focusCommandInput(): void {
  focusCommand?.();
}

const FIELD = 'input, textarea, select, [contenteditable="true"]';
/** These have keys of their own */
const OWN_KEYS = '[data-map-editor], [data-key-catcher]';

/** A letter (or an Enter) typed while nothing that takes text has the focus */
export function typesNowhere(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return false;
  const at = e.target instanceof Element ? e.target : document.body;
  if (at.closest(FIELD) || at.closest(OWN_KEYS)) return false;
  // Enter and Space press the button they are on
  const presses = at.closest('button, a, summary, [role="button"], [tabindex]') !== null;
  if (e.key === 'Enter' || e.key === ' ') return !presses;
  return e.key.length === 1;
}

/** For onMouseDown: a click on a button in here leaves the cursor where it is */
export function keepCommandFocus(e: React.MouseEvent): void {
  const at = e.target as Element;
  // (Menus and editors opened from here are elsewhere on the page)
  if (!e.currentTarget.contains(at) || at.closest(FIELD)) return;
  e.preventDefault();
}
