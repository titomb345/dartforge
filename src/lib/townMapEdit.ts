/**
 * Town map editor geometry (TownMapCanvas edit mode): pure helpers over a
 * town's display layout. A move writes display cells only (Town.layout);
 * the store's grid, which the localizer works on, is never touched, so no
 * arrangement can make the mapping worse.
 */

import type { DisplayCell, LayoutRoom, TownDisplayLayout } from './townDisplayLayout';

export interface MovePlan {
  /** Every room of the town on its display cell after the move: the town's
   *  whole hand-made layout from then on (see Town.layout) */
  layout: Map<number, DisplayCell>;
  /** A room that is not moving and sits where a moved room would land (the
   *  move is refused; a single room dropped on its twin can merge) */
  blockedBy: number | null;
}

/**
 * Move rooms `ids` by (dx, dy) display cells. Rooms keep their floors; the
 * cells they leave are free for the others of the move (a whole street
 * shifts one cell along itself).
 */
export function planMove(
  rooms: readonly LayoutRoom[],
  layout: TownDisplayLayout,
  ids: ReadonlySet<number>,
  dx: number,
  dy: number
): MovePlan {
  const cells = new Map<number, DisplayCell>();
  for (const r of rooms) {
    const c = layout.pos(r.id);
    if (c) cells.set(r.id, { x: c.x, y: c.y });
  }
  let blockedBy: number | null = null;
  for (const r of rooms) {
    if (!ids.has(r.id)) continue;
    const c = cells.get(r.id);
    if (!c) continue;
    const to = { x: c.x + dx, y: c.y + dy };
    const occupant = layout.roomAt(to.x, to.y, r.z);
    if (blockedBy === null && occupant !== undefined && !ids.has(occupant)) blockedBy = occupant;
    cells.set(r.id, to);
  }
  return { layout: cells, blockedBy };
}

/**
 * The rooms joined to `startId` by street and diagonal links on its own
 * floor, followed either way (stairs and named exits left out): the piece
 * of map that moves as one when it sits in the wrong place.
 */
export function linkedOnFloor(rooms: readonly LayoutRoom[], startId: number): Set<number> {
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const start = byId.get(startId);
  if (!start) return new Set();
  const adjacent = new Map<number, number[]>();
  const join = (a: number, b: number) => {
    let list = adjacent.get(a);
    if (!list) adjacent.set(a, (list = []));
    list.push(b);
  };
  for (const r of rooms) {
    if (r.z !== start.z) continue;
    for (const [dir, id] of Object.entries(r.links)) {
      if (dir === 'u' || dir === 'd' || id === undefined || id === r.id) continue;
      if (byId.get(id)?.z !== r.z) continue;
      join(r.id, id);
      join(id, r.id);
    }
  }
  const seen = new Set<number>([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    for (const n of adjacent.get(queue.pop()!) ?? []) {
      if (seen.has(n)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return seen;
}

/** The rooms of floor `z` whose display cells lie inside the cell-space
 *  box spanned by two corners (any order, edges included) */
export function roomsInBox(
  rooms: readonly LayoutRoom[],
  layout: TownDisplayLayout,
  z: number,
  a: { x: number; y: number },
  b: { x: number; y: number }
): Set<number> {
  const [x0, x1] = a.x <= b.x ? [a.x, b.x] : [b.x, a.x];
  const [y0, y1] = a.y <= b.y ? [a.y, b.y] : [b.y, a.y];
  const out = new Set<number>();
  for (const r of rooms) {
    if (r.z !== z) continue;
    const c = layout.pos(r.id);
    if (c && c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1) out.add(r.id);
  }
  return out;
}
