/** A trigger's highlight: ANSI codes, a part for the text and one for what is behind it */

export const TEXT_COLORS = [
  { label: 'Yellow', code: '33', hex: '#ffff55' },
  { label: 'Red', code: '31', hex: '#ff5555' },
  { label: 'Green', code: '32', hex: '#50fa7b' },
  { label: 'Cyan', code: '36', hex: '#8be9fd' },
  { label: 'Magenta', code: '35', hex: '#ff79c6' },
  { label: 'White', code: '1;37', hex: '#ffffff' },
] as const;

export interface Highlight {
  /** One of TEXT_COLORS' codes, "38;2;r;g;b", or null */
  text: string | null;
  /** "#rrggbb" or null */
  behind: string | null;
}

const BEHIND = /(?:^|;)48;2;(\d+);(\d+);(\d+)/;
const TEXT = /^38;2;(\d+);(\d+);(\d+)$/;

const toHex = (rgb: string[]) =>
  `#${rgb.map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`;
const toRgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(';');

export function readHighlight(code: string | null | undefined): Highlight {
  if (!code) return { text: null, behind: null };
  const behind = BEHIND.exec(code);
  const text = code.replace(BEHIND, '').replace(/^;/, '');
  return { text: text || null, behind: behind && toHex(behind.slice(1)) };
}

export function writeHighlight({ text, behind }: Highlight): string | null {
  return [text, behind && `48;2;${toRgb(behind)}`].filter(Boolean).join(';') || null;
}

export const textCode = (hex: string): string => `38;2;${toRgb(hex)}`;

/** The color to draw a text code in */
export function textHex(text: string | null): string | null {
  if (!text) return null;
  const known = TEXT_COLORS.find((c) => c.code === text);
  if (known) return known.hex;
  const own = TEXT.exec(text);
  return own && toHex(own.slice(1));
}
