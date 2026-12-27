/**
 * Word wrap for the game screen: break long lines between words at a set
 * column instead of letting them run to the screen edge, where the terminal
 * breaks them mid-word.
 *
 * The game already breaks most of its text at about 80 characters; this is
 * for the lines it doesn't (the welcome text, long messages, chat), and for
 * keeping the text in a readable column on a wide screen.
 *
 * Text reaches the screen in chunks that can end anywhere, so the wrapper
 * keeps a little state between them: the column the cursor is at, whether it
 * is inside an escape sequence, and whether it is inside a word. Escape
 * sequences (colors and the like) pass through and take no width. A word
 * split across two chunks can't be moved back once its first half is shown,
 * so in that rare case the break lands inside the word.
 */

const ESC = '\x1b';

type EscMode = 'none' | 'esc' | 'csi' | 'osc' | 'osc-esc';

export interface WrapState {
  /** Cursor column (0-based) on the current line */
  col: number;
  /** Inside an escape sequence that a chunk boundary cut */
  esc: EscMode;
  /** The last printed character was part of a word (not a space) */
  inWord: boolean;
  /** Just broke a line here: drop the spaces that would start the next one */
  skipSpaces: boolean;
}

export function newWrapState(): WrapState {
  return { col: 0, esc: 'none', inWord: false, skipSpaces: false };
}

/** Advance the escape-sequence state by one character; true while inside one */
function stepEscape(state: WrapState, ch: string): boolean {
  switch (state.esc) {
    case 'none':
      if (ch === ESC) {
        state.esc = 'esc';
        return true;
      }
      return false;
    case 'esc':
      state.esc = ch === '[' ? 'csi' : ch === ']' ? 'osc' : 'none';
      return true;
    case 'csi': {
      const code = ch.charCodeAt(0);
      if (code >= 0x40 && code <= 0x7e) state.esc = 'none';
      return true;
    }
    case 'osc':
      if (ch === '\x07') state.esc = 'none';
      else if (ch === ESC) state.esc = 'osc-esc';
      return true;
    case 'osc-esc':
      state.esc = ch === '\\' ? 'none' : 'osc';
      return true;
  }
}

function isPrintable(ch: string): boolean {
  return ch.charCodeAt(0) >= 0x20 && ch !== '\x7f';
}

/**
 * The printed width of the word starting at `start` (up to the next space,
 * control character or the end of the chunk), skipping escape sequences.
 */
function wordWidth(data: string, start: number): number {
  const probe: WrapState = newWrapState();
  let width = 0;
  for (let i = start; i < data.length; i++) {
    const ch = data[i];
    if (stepEscape(probe, ch)) continue;
    if (ch === ' ' || !isPrintable(ch)) break;
    width++;
  }
  return width;
}

/**
 * Wrap one chunk of screen text at `width` columns, updating `state` for the
 * next chunk. `width` of 0 (or less) wraps nothing and only keeps the column
 * count current, so turning wrap on mid-session starts from the right place.
 */
export function wrapChunk(data: string, width: number, state: WrapState): string {
  const wrapping = width > 0;
  // `data` is copied in runs, cut only where a break goes in or a space is
  // dropped: `from` is the start of the run not copied yet
  let out = '';
  let from = 0;
  for (let i = 0; i < data.length; i++) {
    const ch = data[i];
    if (stepEscape(state, ch)) continue;
    if (ch === '\n' || ch === '\r') {
      state.col = 0;
      state.inWord = false;
      state.skipSpaces = false;
      continue;
    }
    if (ch === '\t') {
      state.col = (Math.floor(state.col / 8) + 1) * 8;
      state.inWord = false;
      continue;
    }
    if (ch === '\b') {
      state.col = Math.max(0, state.col - 1);
      continue;
    }
    if (!isPrintable(ch)) continue;

    if (ch === ' ') {
      state.inWord = false;
      if (wrapping && state.skipSpaces) {
        out += data.slice(from, i);
        from = i + 1;
        continue;
      }
      if (wrapping && state.col >= width) {
        // A space at the wrap column ends the line rather than starting the next
        out += data.slice(from, i) + '\r\n';
        from = i + 1;
        state.col = 0;
        state.skipSpaces = true;
        continue;
      }
      state.col++;
      continue;
    }

    // A printable, non-space character
    state.skipSpaces = false;
    if (
      wrapping &&
      // A word longer than the whole line, or one split across chunks
      (state.col >= width ||
        // The word starting here won't fit: move it to the next line
        (!state.inWord && state.col > 0 && state.col + wordWidth(data, i) > width))
    ) {
      out += data.slice(from, i) + '\r\n';
      from = i;
      state.col = 0;
    }
    state.inWord = true;
    state.col++;
  }
  return out === '' && from === 0 ? data : out + data.slice(from);
}

/** The wrap column chosen in Settings, Look (0 = off): set by the app */
let wrapColumn = 0;

export function setWrapColumn(column: number): void {
  wrapColumn = column > 0 ? Math.floor(column) : 0;
}

export function getWrapColumn(): number {
  return wrapColumn;
}

/** The width text should wrap at on a screen `cols` wide: the wrap column
 *  when it is on and narrower than the screen, otherwise the screen itself */
export function textWidth(cols: number): number {
  return wrapColumn > 0 ? Math.min(wrapColumn, cols) : cols;
}
