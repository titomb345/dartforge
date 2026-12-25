/**
 * The blue and green demon boxes, and the rooms they were seen in.
 *
 * "a heavily gilded blue box" is one nobody has opened. Opening it lets the
 * demons out ("The gilding cracks and crumbles away.") and leaves "a
 * gibbering blue box", an empty one. Both stand in the list of things after
 * a room's exits line, which is where BoxWatcher reads them; what people say
 * about boxes does not count. A room keeps what was seen of each color
 * (TownRoom.boxes), and whether it was still there at the last visit.
 */

import type { TownRoom } from './townMap';

export type BoxColor = 'blue' | 'green';
export const BOX_COLORS: readonly BoxColor[] = ['blue', 'green'];

export interface BoxRecord {
  /** Times one was found: new to the room, or closed again */
  finds: number;
  /** When one was last seen */
  last: number;
  /** ... and it had not been opened */
  sealed: boolean;
  /** It was there at the last visit */
  here: boolean;
}

export type RoomBoxes = Partial<Record<BoxColor, BoxRecord>>;

const BOX_RE = /\b(heavily gilded|gibbering) (blue|green) box\b/g;
const OPENED_RE = /^(?:> )*You open an? heavily gilded (blue|green) box\.\s*$/;
/** How a line of the list starts: "a ...", "3 gold rials", "Tarb's severed
 *  head", or a word carried over from the line before ("Blur_other, a ...").
 *  Not "You say ..." or "Lixen tells you ...". */
const LIST_RE = /^(?:> )*(?:[a-z\d]|[A-Z][\w-]*(?:'s |,|\.))/;
/** The list comes with the room */
const LIST_MS = 2_000;

export class BoxWatcher {
  private room: TownRoom | null = null;
  private at = 0;
  /** What the room held before this look at it */
  private before: RoomBoxes = {};
  /** The line before, for a box cut in two by the end of the line */
  private tail = '';
  private readonly seen = new Map<BoxColor, boolean>();

  /** A room's text came in (null: the map doesn't know which one's) */
  onRoom(room: TownRoom | null, now: number): void {
    this.room = room;
    this.at = now;
    this.tail = '';
    this.seen.clear();
    this.before = {};
    for (const color of BOX_COLORS) {
      const known = room?.boxes?.[color];
      if (!known) continue;
      this.before[color] = { ...known };
      known.here = false; // until the list says otherwise
    }
  }

  /** One output line, after the room parser had it. True: a box was noted. */
  onLine(line: string, now: number): boolean {
    const { room } = this;
    if (!room) return false;
    const opened = OPENED_RE.exec(line);
    if (opened) {
      const known = room.boxes?.[opened[1] as BoxColor];
      if (!known) return false;
      known.sealed = false;
      known.last = now;
      return true;
    }
    if (now - this.at > LIST_MS) return false;
    if (!LIST_RE.test(line)) {
      this.tail = '';
      return false;
    }
    let noted = false;
    for (const [, state, color] of `${this.tail} ${line}`.matchAll(BOX_RE)) {
      this.note(room, color as BoxColor, state !== 'gibbering', now);
      noted = true;
    }
    this.tail = line.trimEnd();
    return noted;
  }

  private note(room: TownRoom, color: BoxColor, sealed: boolean, now: number): void {
    // (With an empty one beside a closed one, the closed one counts)
    const closed = sealed || (this.seen.get(color) ?? false);
    this.seen.set(color, closed);
    const was = this.before[color];
    const found = !was || !was.here || (closed && !was.sealed);
    (room.boxes ??= {})[color] = {
      finds: (was?.finds ?? 0) + (found ? 1 : 0),
      last: now,
      sealed: closed,
      here: true,
    };
  }
}

/** Two copies of a room are one: the later sighting is how it is now. (Not
 *  added up: joining the same map twice must change nothing.) */
export function joinBoxes(a: RoomBoxes | undefined, b: RoomBoxes | undefined): RoomBoxes {
  const out: RoomBoxes = {};
  for (const color of BOX_COLORS) {
    const [x, y] = [a?.[color], b?.[color]];
    if (!x && !y) continue;
    const later = !x || (y && y.last > x.last) ? y! : x;
    out[color] = { ...later, finds: Math.max(x?.finds ?? 0, y?.finds ?? 0) };
  }
  return out;
}

/** A saved room's boxes, malformed ones dropped (undefined: none) */
export function readBoxes(data: unknown): RoomBoxes | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const out: RoomBoxes = {};
  for (const color of BOX_COLORS) {
    const b = (data as Record<string, Partial<BoxRecord> | null | undefined>)[color];
    if (!b || typeof b.last !== 'number' || !Number.isInteger(b.finds) || b.finds! < 1) continue;
    out[color] = {
      finds: b.finds!,
      last: b.last,
      sealed: b.sealed === true,
      here: b.here === true,
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** "Blue box, not opened yet (Dec 23) · found 3 times" */
export function describeBox(color: BoxColor, box: BoxRecord): string {
  const name = color === 'blue' ? 'Blue box' : 'Green box';
  const day = new Date(box.last).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const state = !box.here
    ? `gone at your last visit (last seen ${day})`
    : box.sealed
      ? `not opened yet (${day})`
      : `already opened (${day})`;
  return `${name}, ${state}${box.finds > 1 ? ` · found ${box.finds} times` : ''}`;
}
