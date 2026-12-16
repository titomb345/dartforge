/**
 * Town map editor geometry (TownMapCanvas edit mode): pure helpers over a
 * town's display layout. A move writes display cells only (Town.layout);
 * the store's grid, which the localizer works on, is never touched, so no
 * arrangement can make the mapping worse.
 */

import type { Town, TownMapStore, TownRoom } from './townMap';
import type { DisplayCell, LayoutRoom, ManualLayout, TownDisplayLayout } from './townDisplayLayout';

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
 * The room a dragged room would land on that is not part of the drag (the
 * one a drop onto a twin merges into), or null when its square is free or
 * holds another moving room. `room` is the one under the pointer, moving
 * with `ids` by (dx, dy).
 */
export function dropTarget(
  layout: TownDisplayLayout,
  room: Pick<LayoutRoom, 'id' | 'z'>,
  ids: ReadonlySet<number>,
  dx: number,
  dy: number
): number | null {
  const c = layout.pos(room.id);
  if (!c) return null;
  const occupant = layout.roomAt(c.x + dx, c.y + dy, room.z);
  return occupant === undefined || occupant === room.id || ids.has(occupant) ? null : occupant;
}

/**
 * Do `a` and `b` lead into each other, by a street, diagonal, stair or
 * named exit, either way? Then they are two real rooms that share a name
 * (three "Onyx Street" rooms in a row), never a copy and its original: a
 * copy is made when the mapper loses track, and the real map never links
 * to it from its twin.
 */
export function linkedDirectly(
  a: Pick<TownRoom, 'id' | 'links' | 'namedLinks'>,
  b: Pick<TownRoom, 'id' | 'links' | 'namedLinks'>
): boolean {
  const leads = (from: typeof a, to: typeof b) =>
    Object.values(from.links).includes(to.id) || Object.values(from.namedLinks).includes(to.id);
  return leads(a, b) || leads(b, a);
}

/** What merging one room into another by hand would do (planHandMerge) */
export type HandMerge =
  | {
      ok: true;
      /** copy id → keeper id, the chosen pair first (TownMapStore.fusePlan) */
      plan: Map<number, number>;
    }
  | {
      ok: false;
      /** `neighbors`: they lead into each other (two real rooms);
       *  `differ`: their names, exits, headlines or numbers say two rooms;
       *  `mapped`: it would also fold together two other rooms the map
       *  reaches, so this is not the room the copy copies */
      why: 'neighbors' | 'differ' | 'mapped';
    };

/**
 * Merge room `dupId` into `keepId` by hand (the editor's drop onto a twin)?
 * A merge folds the copy's copied neighbors along with it (fuseRooms walks
 * both rooms' links in lockstep). That is right for a copied street, but
 * on a street of identical rooms a copy dropped onto the wrong twin lines
 * the two streets up a room or more apart, and the lockstep then folds
 * real rooms into each other (copy onto Onyx Street 4 instead of 2: real
 * Onyx Street 3 into 5), which no undo brings back. So beside the chosen
 * pair, a fold must involve a room the map does not reach (a copy):
 * two rooms the map reaches are never folded together.
 */
export function planHandMerge(
  store: Pick<TownMapStore, 'fusePlan' | 'reachableRooms'>,
  town: Town,
  dupId: number,
  keepId: number
): HandMerge {
  const dup = town.rooms.get(dupId);
  const keep = town.rooms.get(keepId);
  if (!dup || !keep) return { ok: false, why: 'differ' };
  if (linkedDirectly(dup, keep)) return { ok: false, why: 'neighbors' };
  const plan = store.fusePlan(town, dupId, keepId);
  if (!plan) return { ok: false, why: 'differ' };
  if (plan.size > 1) {
    const reached = store.reachableRooms(town);
    for (const [a, b] of plan) {
      if (a !== dupId && reached.has(a) && reached.has(b)) return { ok: false, why: 'mapped' };
    }
  }
  return { ok: true, plan };
}

/** Keys the editing canvas keeps for itself (never a macro's): Escape, the
 *  arrows (nudge; Shift allowed) and Ctrl+Z / Cmd+Z (undo) */
export function isMapEditorKey(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  if (e.key === 'Escape') return true;
  if (e.key.toLowerCase() === 'z') return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;
  return e.key.startsWith('Arrow') && !e.ctrlKey && !e.altKey && !e.metaKey;
}

// ---------------------------------------------------------------------------
// Undo (Ctrl+Z): moves and Auto layout only; merges and deletes are final
// ---------------------------------------------------------------------------

/** A town's arrangement before one change */
export interface LayoutUndo {
  /** The hand-made layout before it (null: drawn automatically) */
  layout: ManualLayout | null;
  /** What the change was, for the notice: "moving 3 rooms", "Auto layout" */
  what: string;
  /** The floor it happened on (null: the whole town) */
  floor: number | null;
  /** A room of the town when it happened, the object itself: a map loaded
   *  since (another character's, whose town ids start over) holds a
   *  different object under that id, and its history is not this one's */
  witness: Pick<LayoutRoom, 'id'> | null;
}

/** Undo history by town id, kept for the session */
export type LayoutUndoStacks = Map<number, LayoutUndo[]>;

/** Remember a change; the oldest steps go past `max`. Returns the depth. */
export function pushUndo(
  stacks: LayoutUndoStacks,
  townId: number,
  step: LayoutUndo,
  max: number
): number {
  let stack = stacks.get(townId);
  if (!stack) stacks.set(townId, (stack = []));
  stack.push(step);
  if (stack.length > max) stack.splice(0, stack.length - max);
  return stack.length;
}

/**
 * The newest step back for a town, taken off its history; null when there
 * is none. A history written against another map (its witness room's id
 * now holds a different room object) is dropped whole.
 */
export function takeUndo(
  stacks: LayoutUndoStacks,
  townId: number,
  roomById: (id: number) => object | undefined
): LayoutUndo | null {
  const stack = stacks.get(townId);
  const step = stack?.pop();
  if (!stack || !step) return null;
  const w = step.witness;
  const now = w ? roomById(w.id) : undefined;
  if (w && now !== undefined && now !== w) {
    stacks.delete(townId);
    return null;
  }
  if (stack.length === 0) stacks.delete(townId);
  return step;
}

/**
 * The arrangement an undo puts back: the one before the change, without
 * the rooms the mapper has re-placed since. Every saved arrangement holds
 * every room it had (a move freezes them all), so a room in the step but
 * missing from the current one lost its square after it was saved: the
 * mapper deleted or merged it, or joined it beside the street it belongs
 * to (a same-town merge drops the moved rooms' squares). Brought back, it
 * would float where it was before the mapper put it right. From Auto
 * layout (`current` null) there is nothing to compare: the step returns
 * whole.
 */
export function restoredLayout(
  step: ManualLayout | null,
  current: ManualLayout | null
): ManualLayout | null {
  if (!step || !current) return step;
  return new Map([...step].filter(([id]) => current.has(id)));
}

/** The step Ctrl+Z would take next (for the Undo button), or null */
export function peekUndo(stacks: LayoutUndoStacks, townId: number): LayoutUndo | null {
  const stack = stacks.get(townId);
  return stack?.[stack.length - 1] ?? null;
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
