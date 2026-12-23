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
