import type { Terminal } from '@xterm/xterm';
import { getWrapColumn, newWrapState, textWidth, wrapChunk, type WrapState } from './wordWrap';
import { writeWithTime } from './lineTimes';

/** Each game screen's place in its current line, for word wrap */
const wrapStates = new WeakMap<Terminal, WrapState>();

function wrapFor(term: Terminal, data: string, wrap: boolean): string {
  let state = wrapStates.get(term);
  if (!state) {
    state = newWrapState();
    wrapStates.set(term, state);
  }
  // With wrap off the column count still runs, so turning it on mid-line
  // starts from the right place
  const width = wrap && getWrapColumn() > 0 ? textWidth(term.cols) : 0;
  return wrapChunk(data, width, state);
}

/** How wide text on this screen can run: the screen, or the wrap column
 *  (Settings > Look > Break lines at) when that is narrower. Splash art centers in it. */
export function screenTextWidth(term: Terminal): number {
  return textWidth(term.cols);
}

/**
 * Write to the screen without word wrap (splash art, already laid out to
 * fit `screenTextWidth`), keeping the wrap's column count current.
 */
export function rawWrite(term: Terminal, data: string) {
  writeWithTime(term, wrapFor(term, data, false));
}

/**
 * Write game output to the screen, word-wrapped at the wrap column when one
 * is set.
 *
 * Scrolling is left to xterm: at the bottom the screen follows new output,
 * and once the player scrolls up the view holds still, even when the
 * scrollback is full and every new line drops the oldest one. Don't restore
 * the view by line number after a write: with a full scrollback the numbers
 * shift by one per new line, so the restore itself would drag the text.
 */
export function smartWrite(term: Terminal, data: string) {
  writeWithTime(term, wrapFor(term, data, true));
}
