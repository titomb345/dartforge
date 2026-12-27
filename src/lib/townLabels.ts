/**
 * The names under the rooms of a town map. A street of rooms with one name
 * says it once, in the middle; a long name takes two lines where nothing lies
 * below it, and is cut only when that is not enough.
 */

import { fitLabel, labelBudgets, type TownDisplayLayout } from './townDisplayLayout';
import type { TownRoom } from './townMap';

export interface RoomLabel {
  /** The rooms it names, west to east */
  roomIds: number[];
  /** Middle, in display cells */
  x: number;
  y: number;
  lines: string[];
}

type LabelRoom = Pick<TownRoom, 'id' | 'z' | 'links'>;

/** `name` on two lines, the wider one as narrow as it gets */
export function splitName(name: string, measure: (s: string) => number): [string, string] | null {
  const words = name.split(' ');
  let best: [string, string] | null = null;
  let narrowest = Infinity;
  for (let i = 1; i < words.length; i++) {
    const pair: [string, string] = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const width = Math.max(...pair.map(measure));
    if (width < narrowest) [best, narrowest] = [pair, width];
  }
  return best;
}

export function roomLabels(
  /** Of one floor */
  rooms: readonly LabelRoom[],
  layout: TownDisplayLayout,
  nameOf: (roomId: number) => string,
  measure: (text: string) => number,
  /** Nothing may be written on a second line under this room */
  oneLine: (roomId: number) => boolean,
  { pitch, gap, maxWidth }: { pitch: number; gap: number; maxWidth: number }
): RoomLabel[] {
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const beside = (room: LabelRoom, side: 1 | -1): LabelRoom | undefined => {
    const at = layout.pos(room.id);
    const id = at && layout.roomAt(at.x + side, at.y, room.z);
    return id === undefined ? undefined : byId.get(id);
  };
  /** One street: linked, side by side, of one name */
  const sameStreet = (west: LabelRoom, east: LabelRoom | undefined): east is LabelRoom =>
    !!east &&
    (west.links.e === east.id || east.links.w === west.id) &&
    nameOf(west.id) === nameOf(east.id);
  const below = (room: LabelRoom) => {
    const at = layout.pos(room.id)!;
    return oneLine(room.id) || layout.roomAt(at.x, at.y + 1, room.z) !== undefined;
  };

  const split = (id: number) => {
    const room = byId.get(id);
    return room && !below(room) ? splitName(nameOf(id), measure) : null;
  };
  /** What a room's name would like to have */
  const natural = (id: number) => {
    const pair = split(id);
    return pair ? Math.max(...pair.map(measure)) : measure(nameOf(id));
  };
  const budgets = labelBudgets(rooms, layout, natural, pitch, gap, maxWidth);

  const labels: RoomLabel[] = [];
  for (const room of rooms) {
    const at = layout.pos(room.id);
    if (!at) continue;
    const name = nameOf(room.id);
    const west = beside(room, -1);
    if (west && sameStreet(west, room)) continue; // its first room says it
    const run = [room];
    for (let next = beside(room, 1); sameStreet(run[run.length - 1], next); ) {
      run.push(next);
      next = beside(next, 1);
    }
    const width =
      (budgets.get(room.id)! + budgets.get(run[run.length - 1].id)!) / 2 + (run.length - 1) * pitch;
    const pair = measure(name) > width && !run.some(below) ? splitName(name, measure) : null;
    labels.push({
      roomIds: run.map((r) => r.id),
      x: at.x + (run.length - 1) / 2,
      y: at.y,
      lines: (pair ?? [name]).map((line) => fitLabel(line, width, measure)),
    });
  }
  return labels;
}
