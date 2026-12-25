/** Light of a color, 0 (black) to 1 (white), as the eye weighs it */
function light(rgb: readonly number[]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Enough to read small text on the panels (4.5 to 1 on #0d0d0d) */
const ENOUGH = 0.054 * 4.5 - 0.05;

/**
 * `color` for small text on a dark panel: as it is, or with just enough white
 * in it to be read. The game draws "terribly injured" in a dark red that
 * nearly vanishes, and that is the word one must not miss.
 */
export function readable(color: string): string {
  const hex = /^#([\da-f]{6})$/i.exec(color)?.[1];
  if (!hex) return color;
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (let white = 0; white <= 1; white += 0.05) {
    const mixed = rgb.map((v) => Math.round(v + (255 - v) * white));
    if (light(mixed) >= ENOUGH) {
      return white === 0 ? color : `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return color;
}
