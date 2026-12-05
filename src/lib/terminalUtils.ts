import type { Terminal } from '@xterm/xterm';
import { getWrapColumn, newWrapState, textWidth, wrapChunk, type WrapState } from './wordWrap';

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
 *  (Appearance > Wrap At) when that is narrower. Splash art centers in it. */
export function screenTextWidth(term: Terminal): number {
  return textWidth(term.cols);
}

/**
 * Write to the screen without word wrap (splash art, already laid out to
 * fit `screenTextWidth`), keeping the wrap's column count current.
 */
export function rawWrite(term: Terminal, data: string) {
  term.write(wrapFor(term, data, false));
}

/**
 * Write data to terminal with smart auto-scroll, word-wrapped at the wrap
 * column when one is set.
 * If user has scrolled up to read history, new output won't yank them back.
 * If user is at the bottom, it scrolls normally.
 */
export function smartWrite(term: Terminal, data: string) {
  const text = wrapFor(term, data, true);
  const buffer = term.buffer.active;
  const scrolledUp = buffer.baseY - buffer.viewportY;

  if (scrolledUp <= 0) {
    term.write(text);
  } else {
    const savedViewport = buffer.viewportY;
    term.write(text, () => {
      term.scrollToLine(savedViewport);
    });
  }
}
