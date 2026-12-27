/**
 * Small drawings inside the hexes of the world map: trees for woods, peaks
 * for mountains, waves for water. Lines only, all hexes of a terrain in one
 * path, so a redraw while dragging stays cheap.
 */

import type { HexTerrainType } from './hexTerrainPatterns';

type Pen = Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'quadraticCurveTo'>;
type Sketch = (pen: Pen, x: number, y: number) => void;

const line =
  (...points: [number, number][]): Sketch =>
  (pen, x, y) =>
    points.forEach(([dx, dy], i) =>
      i === 0 ? pen.moveTo(x + dx, y + dy) : pen.lineTo(x + dx, y + dy)
    );

const tree: Sketch = (pen, x, y) => {
  line([-4, 1], [0, -8], [4, 1], [-4, 1])(pen, x, y);
  line([0, 1], [0, 4])(pen, x, y);
};
const peak: Sketch = (pen, x, y) => {
  line([-8, 5], [0, -8], [8, 5])(pen, x, y);
  line([0, -8], [1.5, -3], [-1, 0], [1, 4])(pen, x, y);
};
const hump: Sketch = (pen, x, y) => {
  pen.moveTo(x - 9, y + 3);
  pen.quadraticCurveTo(x, y - 8, x + 9, y + 3);
};
const wave: Sketch = (pen, x, y) => {
  pen.moveTo(x - 7, y);
  pen.quadraticCurveTo(x - 3.5, y - 4, x, y);
  pen.quadraticCurveTo(x + 3.5, y + 4, x + 7, y);
};
const grass: Sketch = (pen, x, y) => {
  line([-3, -4], [0, 2], [0, -6])(pen, x, y);
  line([0, 2], [3, -4])(pen, x, y);
};
const reeds: Sketch = (pen, x, y) => {
  line([-7, 3], [7, 3])(pen, x, y);
  for (const dx of [-3, 0, 3]) line([dx, 3], [dx * 1.5, dx === 0 ? -6 : -3])(pen, x, y);
};
const furrows: Sketch = (pen, x, y) => {
  for (const dx of [-6, -2, 2, 6]) line([dx - 2, 4], [dx + 2, -4])(pen, x, y);
};
const dune: Sketch = (pen, x, y) => {
  pen.moveTo(x - 9, y + 2);
  pen.quadraticCurveTo(x - 2, y - 6, x + 3, y + 1);
  pen.quadraticCurveTo(x + 6, y - 2, x + 9, y + 2);
};
const crack = line([-6, -4], [-2, -1], [-3, 2], [2, 4], [6, 2]);

/** What stands where in a hex (offsets from its middle; a hex is 64 wide, 55 tall) */
const ART: Record<HexTerrainType, [Sketch, ...[number, number][]] | null> = {
  woods: [tree, [-12, -5], [2, -12], [13, 1], [-3, 10], [-15, 13]],
  mountains: [peak, [-8, 6], [9, -4]],
  hills: [hump, [-9, -7], [9, 1], [-6, 13]],
  ocean: [wave, [-9, -9], [10, 0], [-7, 12]],
  water: [wave, [-9, -9], [10, 0], [-7, 12]],
  river: [wave, [-9, -9], [10, 0], [-7, 12]],
  plains: [grass, [-12, -6], [9, -8], [0, 12]],
  farmland: [furrows, [-9, -8], [10, 0], [-7, 12]],
  swamp: [reeds, [-9, -7], [9, 3], [-7, 14]],
  desert: [dune, [-7, -8], [9, 3], [-8, 13]],
  wasteland: [crack, [-9, -7], [10, 4], [-8, 13]],
  unknown: null,
};

/** A sign's size against the small drawings */
const LARGE = 2;

/** The hexes of one terrain, by their middles, into the open path; `large`:
 *  one big sign in the middle of each, for a map zoomed out */
export function sketchTerrain(
  pen: Pen,
  terrain: HexTerrainType,
  hexes: readonly { q: number; r: number; x: number; y: number }[],
  large = false
): void {
  const art = ART[terrain];
  if (!art) return;
  const [sketch, ...spots] = art;
  if (large) {
    const at: Pen = {
      moveTo: (x, y) => pen.moveTo(ox + x * LARGE, oy + y * LARGE),
      lineTo: (x, y) => pen.lineTo(ox + x * LARGE, oy + y * LARGE),
      quadraticCurveTo: (cx, cy, x, y) =>
        pen.quadraticCurveTo(ox + cx * LARGE, oy + cy * LARGE, ox + x * LARGE, oy + y * LARGE),
    };
    let ox = 0;
    let oy = 0;
    for (const { x, y } of hexes) {
      ox = x;
      oy = y;
      sketch(at, 0, 1);
    }
    return;
  }
  for (const { q, r, x, y } of hexes) {
    // Every other hex mirrored, so rows don't look stamped
    const side = (q * 5 + r * 3) & 1 ? -1 : 1;
    for (const [dx, dy] of spots) sketch(pen, x + dx * side, y + dy);
  }
}
