/**
 * Where the names of places go on the world map: under their hex, else over
 * it, else beside it, wherever they cover neither another place nor another
 * name. The biggest places choose first; one that fits nowhere is left out
 * (the hex under the mouse shows its name anyway).
 */

export interface PlaceLabel<T> {
  place: T;
  /** Middle of its hex */
  x: number;
  y: number;
  rooms: number;
  width: number;
}

export interface Box {
  x: number;
  y: number;
  halfX: number;
  halfY: number;
}

export interface PlacedLabel<T> extends Box {
  place: T;
}

const touch = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < a.halfX + b.halfX && Math.abs(a.y - b.y) < a.halfY + b.halfY;

/**
 * `height`: of a line; `below`: from the middle of a hex to the top of a name
 * under it; `mark`: half the size of what must stay free around each place.
 */
export function placeLabels<T>(
  labels: readonly PlaceLabel<T>[],
  marks: readonly { x: number; y: number }[],
  { height, below, mark }: { height: number; below: number; mark: number }
): PlacedLabel<T>[] {
  const placed: PlacedLabel<T>[] = [];
  for (const { place, x, y, width } of [...labels].sort((a, b) => b.rooms - a.rooms)) {
    const [halfX, halfY] = [width / 2, height / 2];
    const side = mark + halfX + height * 0.3;
    const spots: [number, number][] = [
      [x, y + below + halfY],
      [x, y - below - halfY],
      [x + side, y],
      [x - side, y],
    ];
    for (const [atX, atY] of spots) {
      const box = { x: atX, y: atY, halfX, halfY };
      const covers = marks.some(
        (m) => (m.x !== x || m.y !== y) && touch(box, { ...m, halfX: mark, halfY: mark })
      );
      if (covers || placed.some((p) => touch(box, p))) continue;
      placed.push({ place, ...box });
      break;
    }
  }
  return placed;
}
