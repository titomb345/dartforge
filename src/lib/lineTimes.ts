import type { Terminal } from '@xterm/xterm';

/**
 * When each line on a game screen arrived, for the time column that slides in
 * while Alt+W is held.
 *
 * Lines are counted the way the game sent them, one per line feed, not by
 * screen row: the screen splits a long line over several rows and re-splits
 * it when the window is resized, but the count of line feeds never changes.
 * A row's line is found by walking up from the cursor and counting the rows
 * that start a line (xterm's `isWrapped` marks the rest).
 *
 * xterm's own line markers would follow rows for us, but every new line
 * updates every marker, which costs about a millisecond per line once tens
 * of thousands are on screen. A list of times is cheap at any scrollback.
 *
 * Assumes nothing moves the cursor up or jumps it around, which holds for
 * the game's plain line output and for everything DartForge writes itself.
 */

interface LineClock {
  /** The line the cursor is on, counted from the first line ever written */
  cursorLine: number;
  /** Runs of lines: line `starts[i]` and the ones after it, up to the next
   *  run, arrived at `times[i]`. One run per second that had output. */
  starts: number[];
  times: number[];
  /** Run count at which to drop runs that have scrolled out of the buffer */
  pruneAt: number;
}

const clocks = new WeakMap<Terminal, LineClock>();

function clockFor(term: Terminal): LineClock {
  let clock = clocks.get(term);
  if (!clock) {
    clock = { cursorLine: 0, starts: [], times: [], pruneAt: 4096 };
    clocks.set(term, clock);
  }
  return clock;
}

/** Line feed, vertical tab and form feed all move xterm down a line */
function isLineFeed(code: number): boolean {
  return code === 10 || code === 11 || code === 12;
}

function countLineFeeds(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) if (isLineFeed(text.charCodeAt(i))) n++;
  return n;
}

const ESCAPE_SEQUENCE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-_])/g;

/**
 * Whether the text prints something before its first line feed. If it
 * doesn't (it opens with a line break, say), it adds nothing to the line the
 * cursor is on, so that line keeps the time it already had.
 */
function printsOnCursorLine(text: string): boolean {
  let end = 0;
  while (end < text.length && !isLineFeed(text.charCodeAt(end))) end++;
  const head = text.slice(0, end).replace(ESCAPE_SEQUENCE, '');
  for (let i = 0; i < head.length; i++) {
    const code = head.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) return true;
  }
  return false;
}

/** Index of the last run starting at or before `line`, or -1 */
function runFor(starts: number[], line: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= line) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

function stamp(term: Terminal, clock: LineClock, line: number, at: number): void {
  const { starts, times } = clock;
  const last = starts.length - 1;
  const second = Math.floor(at / 1000);
  // The run already open covers this line, and it says the same second
  if (last >= 0 && Math.floor(times[last] / 1000) === second) return;
  if (last >= 0 && starts[last] === line) {
    // A line finished in a later second than it started shows the later one
    times[last] = at;
    return;
  }
  starts.push(line);
  times.push(at);

  if (starts.length >= clock.pruneAt) {
    // Every line takes at least one row, so a line further back than the
    // buffer has rows is gone
    const oldest = clock.cursorLine - term.buffer.normal.length;
    const keep = runFor(starts, oldest);
    if (keep > 0) {
      starts.splice(0, keep);
      times.splice(0, keep);
    }
    clock.pruneAt = starts.length * 2 + 4096;
  }
}

/** Write to the screen and remember when the lines it touches arrived. */
export function writeWithTime(term: Terminal, text: string): void {
  const at = Date.now();
  const feeds = countLineFeeds(text);
  const printsFirst = printsOnCursorLine(text);
  // The callback runs right after xterm takes in this text, in the order
  // writes were made, so the cursor line is where this text started
  term.write(text, () => {
    const clock = clockFor(term);
    if (printsFirst) stamp(term, clock, clock.cursorLine, at);
    else if (feeds > 0) stamp(term, clock, clock.cursorLine + 1, at);
    clock.cursorLine += feeds;
  });
}

/**
 * Arrival time of each row in view, top to bottom. Null where there is
 * nothing to label: a blank row, the second and later rows of a long line,
 * or a row from before the screen started keeping times.
 */
export function visibleLineTimes(term: Terminal): (number | null)[] {
  const out: (number | null)[] = new Array(term.rows).fill(null);
  const clock = clocks.get(term);
  if (!clock || clock.starts.length === 0) return out;
  const buf = term.buffer.normal;
  const top = buf.viewportY;
  const cursorRow = buf.baseY + buf.cursorY;
  // Rows below the cursor haven't been written yet
  let row = Math.min(top + term.rows - 1, cursorRow);

  // Walk up from the cursor to the bottom row in view, counting line starts
  let line = clock.cursorLine;
  for (let r = cursorRow; r > row; r--) {
    if (!buf.getLine(r)?.isWrapped) line--;
  }

  let run = runFor(clock.starts, line);
  for (; row >= top && run >= 0; row--) {
    const rowLine = buf.getLine(row);
    if (!rowLine || rowLine.isWrapped) continue;
    while (run >= 0 && clock.starts[run] > line) run--;
    if (run >= 0 && rowLine.translateToString(true).length > 0) {
      out[row - top] = clock.times[run];
    }
    line--;
  }
  return out;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** `09:05:03 PM`, or `21:05:03` in 24-hour mode: always the same width */
export function formatLineTime(ms: number, hour12: boolean): string {
  const d = new Date(ms);
  const h = d.getHours();
  const rest = `${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  if (!hour12) return `${pad(h)}:${rest}`;
  return `${pad(h % 12 || 12)}:${rest} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Characters in a formatted time, for sizing the column */
export function lineTimeWidth(hour12: boolean): number {
  return hour12 ? 11 : 8;
}
