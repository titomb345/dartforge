/**
 * How good a drawn town map looks, as numbers: for judging a change to the
 * automatic layout (scripts/town-layout.ts) and for its test. Counts each
 * passage once, floor by floor, as TownMapCanvas draws it.
 */
import {
  linkPolyline,
  linkShape,
  type DisplayCell,
  type LayoutRoom,
  type Point,
} from '../../src/lib/townDisplayLayout';
import { TOWN_REVERSE, type TownDir } from '../../src/lib/townParser';

export interface LayoutScore {
  rooms: number;
  links: number;
  /** Links whose far room is not on the exit's side at all (an east exit
   *  drawn to a room further north, south or west than east) */
  wrong: number;
  /** Links on the right side but off the exit's line, or through a room */
  bent: number;
  /** Cells beyond one, summed over all links */
  stretch: number;
  /** Rooms a link is drawn across */
  through: number;
  /** Pairs of links that cross */
  crossings: number;
  /** Rooms sharing a cell (must be 0) */
  overlaps: number;
  /** Staircases whose two ends are on different cells */
  stairs: number;
  /** Cells between the ends of named exits ("out", "stairs"), beyond one */
  named: number;
  /** Bounding boxes of the floors, in cells per room */
  area: number;
  /** One number, lower is better */
  total: number;
}

const VEC: Partial<Record<TownDir, readonly [number, number]>> = {
  n: [0, -1],
  s: [0, 1],
  e: [1, 0],
  w: [-1, 0],
  ne: [1, -1],
  nw: [-1, -1],
  se: [1, 1],
  sw: [-1, 1],
};

/** Pixel geometry of TownMapCanvas: pitch and half a room's box */
const CELL = 46;
const HALF = 14;

const side = (a: Point, b: Point, c: Point) =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const cross = (a: Point, b: Point, c: Point, d: Point) =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

/** Segment a-b passes through the box around c (a little smaller than drawn) */
function hitsBox(a: Point, b: Point, c: Point): boolean {
  const h = HALF - 2;
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, m] of [
    [a.x, b.x - a.x, c.x],
    [a.y, b.y - a.y, c.y],
  ]) {
    if (d === 0) {
      if (Math.abs(p - m) >= h) return false;
      continue;
    }
    const u = (m - h - p) / d;
    const v = (m + h - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 < t1;
}

export function scoreLayout(
  rooms: readonly (LayoutRoom & { namedLinks?: Record<string, number> })[],
  pos: (id: number) => DisplayCell
): LayoutScore {
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const s: LayoutScore = {
    rooms: rooms.length,
    links: 0,
    wrong: 0,
    bent: 0,
    stretch: 0,
    through: 0,
    crossings: 0,
    overlaps: 0,
    stairs: 0,
    named: 0,
    area: 0,
    total: 0,
  };
  for (const z of new Set(rooms.map((r) => r.z))) {
    const floor = rooms.filter((r) => r.z === z);
    const cells = new Map<string, number>();
    for (const r of floor) {
      const c = pos(r.id);
      const key = `${c.x},${c.y}`;
      if (cells.has(key)) s.overlaps++;
      cells.set(key, r.id);
    }
    const xs = floor.map((r) => pos(r.id).x);
    const ys = floor.map((r) => pos(r.id).y);
    s.area += (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1);
    const drawn: { a: number; b: number; path: Point[] }[] = [];
    for (const r of floor) {
      for (const [dir, id] of Object.entries(r.links) as [TownDir, number][]) {
        const dest = byId.get(id);
        if (!dest || id === r.id) continue;
        if (dest.id < r.id && dest.links[TOWN_REVERSE[dir]] === r.id) continue;
        const a = pos(r.id);
        const b = pos(id);
        const v = VEC[dir];
        if (!v) {
          if (a.x !== b.x || a.y !== b.y) s.stairs++;
          continue;
        }
        if (dest.z !== z) continue;
        s.links++;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const along = v[0] && v[1] ? Math.min(dx * v[0], dy * v[1]) : dx * v[0] + dy * v[1];
        const off = v[0] && v[1] ? Math.abs(Math.abs(dx) - Math.abs(dy)) : Math.abs(v[0] ? dy : dx);
        const shape = linkShape(a, b, dir, (x, y) => cells.has(`${x},${y}`));
        if (along < 1 || (!(v[0] && v[1]) && off > along)) s.wrong++;
        else if (shape === 'displaced') s.bent++;
        s.stretch += Math.max(Math.abs(dx), Math.abs(dy)) - 1;
        const path = linkPolyline(
          { x: a.x * CELL, y: a.y * CELL },
          { x: b.x * CELL, y: b.y * CELL },
          dir,
          shape === 'displaced',
          HALF
        );
        drawn.push({ a: r.id, b: id, path });
      }
      for (const id of Object.values(r.namedLinks ?? {})) {
        const dest = byId.get(id);
        if (!dest || dest.z !== z || id === r.id) continue;
        const a = pos(r.id);
        const b = pos(id);
        s.named += Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) - 1;
      }
    }
    for (const l of drawn) {
      for (const r of floor) {
        if (r.id === l.a || r.id === l.b) continue;
        const c = pos(r.id);
        const at = { x: c.x * CELL, y: c.y * CELL };
        if (l.path.some((p, i) => i > 0 && hitsBox(l.path[i - 1], p, at))) s.through++;
      }
    }
    for (let i = 0; i < drawn.length; i++) {
      for (let j = i + 1; j < drawn.length; j++) {
        const p = drawn[i].path;
        const q = drawn[j].path;
        let hit = false;
        for (let k = 1; k < p.length && !hit; k++) {
          for (let m = 1; m < q.length && !hit; m++) hit = cross(p[k - 1], p[k], q[m - 1], q[m]);
        }
        if (hit) s.crossings++;
      }
    }
  }
  s.area = Math.round((10 * s.area) / rooms.length) / 10;
  s.total =
    s.overlaps * 1000 +
    s.wrong * 10 +
    s.bent * 5 +
    s.stretch +
    s.through * 4 +
    s.crossings * 2 +
    s.stairs +
    s.named * 0.5;
  return s;
}
