/**
 * The game's colors as HTML. Slots 0-15 are classes, which follow the theme of
 * the computer (companion.css); the 256 and true colors are as they come.
 */

const SLOTS = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
const slotName = (idx: number) => (idx < 8 ? SLOTS[idx] : `bright-${SLOTS[idx - 8]}`);

/** 6x6x6 color cube levels used by xterm for 16-231 */
const CUBE_LEVELS = [0, 95, 135, 175, 215, 255];

const hex2 = (n: number) =>
  Math.max(0, Math.min(255, n | 0))
    .toString(16)
    .padStart(2, '0');

function paletteHex(idx: number): string {
  if (idx >= 232) return '#' + hex2(8 + (idx - 232) * 10).repeat(3);
  const n = idx - 16;
  return (
    '#' +
    hex2(CUBE_LEVELS[Math.floor(n / 36) % 6]) +
    hex2(CUBE_LEVELS[Math.floor(n / 6) % 6]) +
    hex2(CUBE_LEVELS[n % 6])
  );
}

type Color = { idx: number } | { hex: string };

function fromIndex(n: number | undefined): Color | null {
  if (typeof n !== 'number' || isNaN(n) || n < 0 || n > 255) return null;
  return n < 16 ? { idx: n } : { hex: paletteHex(n) };
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// CSI: ESC [ then parameter bytes 0x30-0x3F, intermediates 0x20-0x2F, one
// final byte 0x40-0x7E. OSC: ESC ] up to BEL or ESC \ (terminator optional, so
// an unterminated title at the end of a chunk still vanishes). Then ESC +
// intermediates + final (ESC ( B), and bare two-byte ESC x sequences.
const ESC_SPLIT_RE =
  // eslint-disable-next-line no-useless-escape
  /(\x1b\[[0-?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[ -\/]+[0-~]|\x1b[0-Z\\^-~])/;

export interface Pen {
  bold: boolean;
  inverse: boolean;
  fg: Color | null;
  bg: Color | null;
}
export const newPen = (): Pen => ({ bold: false, inverse: false, fg: null, bg: null });

/**
 * One span per run of text. Parameters are taken in order, so that the long
 * forms (`38;5;N`, `38;2;R;G;B`) don't leak into 30-37. Bold makes a normal
 * color its bright one, as in the terminal of the computer: DartMUD sends its
 * bright colors that way. Inverse swaps the two, which it uses for guild tags.
 * `pen` is the color the text before this one ended in; it is left as this one ends.
 */
export function ansiToHtml(text: string, pen: Pen = newPen()): string {
  let result = '';
  let spanOpen = false;
  let { bold, inverse, fg, bg } = pen;

  const reopenSpan = () => {
    if (spanOpen) result += '</span>';
    spanOpen = false;
    const cls: string[] = [];
    let style = '';
    let f: Color | 'inv' | null = fg;
    let b: Color | 'inv' | null = bg;
    if (f && 'idx' in f && bold && f.idx < 8) f = { idx: f.idx + 8 };
    if (bold) cls.push('ansi-bold');
    if (inverse) [f, b] = [b || 'inv', f || 'inv'];
    if (f === 'inv') cls.push('ansi-inv-fg');
    else if (f && 'hex' in f) style += `color:${f.hex};`;
    else if (f) cls.push(`ansi-${slotName(f.idx)}`);
    if (b === 'inv') cls.push('ansi-inv-bg');
    else if (b && 'hex' in b) style += `background-color:${b.hex};`;
    else if (b) cls.push(`ansi-bg-${slotName(b.idx)}`);
    if (cls.length === 0 && !style) return;
    result +=
      '<span' +
      (cls.length ? ` class="${cls.join(' ')}"` : '') +
      (style ? ` style="${style}"` : '') +
      '>';
    spanOpen = true;
  };

  if (bold || inverse || fg || bg) reopenSpan();
  // Only the "m" sequences change anything; every other escape is dropped
  for (const part of text.split(ESC_SPLIT_RE)) {
    if (!part) continue;
    const match = part.match(/^\x1b\[([0-9;]*)m$/);
    if (!match) {
      // (A lone ESC in there: a sequence cut in two between chunks)
      if (part.charCodeAt(0) !== 0x1b) result += escapeHtml(part.replace(/\x1b/g, ''));
      continue;
    }
    const codes = match[1].split(';').map((p) => (p === '' ? 0 : Number(p)));
    for (let j = 0; j < codes.length; j++) {
      const code = codes[j];
      if (code === 0) {
        bold = false;
        inverse = false;
        fg = null;
        bg = null;
      } else if (code === 1) bold = true;
      else if (code === 7) inverse = true;
      else if (code === 22) bold = false;
      else if (code === 27) inverse = false;
      else if (code === 39) fg = null;
      else if (code === 49) bg = null;
      else if (code >= 30 && code <= 37) fg = { idx: code - 30 };
      else if (code >= 90 && code <= 97) fg = { idx: code - 90 + 8 };
      else if (code >= 40 && code <= 47) bg = { idx: code - 40 };
      else if (code >= 100 && code <= 107) bg = { idx: code - 100 + 8 };
      else if (code === 38 || code === 48) {
        let color: Color | null = null;
        if (codes[j + 1] === 5) {
          color = fromIndex(codes[j + 2]);
          j += 2;
        } else if (codes[j + 1] === 2) {
          color = { hex: '#' + hex2(codes[j + 2]) + hex2(codes[j + 3]) + hex2(codes[j + 4]) };
          j += 4;
        } else j += 1; // a form not known: its first argument is no code of its own
        if (color && code === 38) fg = color;
        else if (color) bg = color;
      }
    }
    reopenSpan();
  }
  Object.assign(pen, { bold, inverse, fg, bg });
  return spanOpen ? result + '</span>' : result;
}
