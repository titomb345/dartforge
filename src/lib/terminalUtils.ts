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

/**
 * Whether the player has scrolled up from the newest line: `tell` is called when
 * that changes, and only then. xterm speaks up at every line, and React keeps
 * each update of a state (also one to the value it has) until the component
 * is next drawn, which for the game screen can be days away.
 */
export function watchScrolledUp(term: Terminal, tell: (up: boolean) => void): () => void {
  let was = false;
  const look = () => {
    const { baseY, viewportY } = term.buffer.active;
    const up = baseY > viewportY;
    if (up === was) return;
    was = up;
    tell(up);
  };
  const watches = [term.onScroll(look), term.onWriteParsed(look)];
  return () => watches.forEach((w) => w.dispose());
}
