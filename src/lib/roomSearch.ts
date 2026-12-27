/**
 * Search over every town map at once: "healer", "bank", "front street eris".
 *
 * A word matches a room by its name or by the icon it carries (a "Sick Ward"
 * with the healer's icon is a healer), and may name the town instead, to
 * narrow the rest down. "box", "blue box" and "green box" find the rooms
 * demon boxes were seen in. Rooms the player named come before others that
 * fit as well. While nothing is typed, those and the favorites are listed. Places themselves are found by their name. Results
 * come nearest first, by the trip that would lead there (travelDistances).
 */

import type { TravelDistance } from './journey';
import { BOX_COLORS, describeBox } from './demonBoxes';
import { ROOM_ICON_TYPES, type RoomIconType } from './mapMarkers';
import { roomTitle, type TownMapStore, type TownRoom } from './townMap';

export interface RoomHit {
  /** `town`: the place itself (its nearest room is the one to go to) */
  kind: 'town' | 'room';
  townId: number;
  townName: string;
  name: string;
  /** The game's name for it, when `name` is the player's own */
  gameName: string | null;
  icon: RoomIconType | null;
  /** The rooms of that name in that town, nearest first */
  roomIds: number[];
  /** Floor of the nearest */
  floor: number;
  /** The boxes seen in the nearest, when the search was for boxes */
  boxes: string[];
  /** The trip to the nearest, null when the map knows none */
  distance: TravelDistance | null;
}

export interface RoomSearchResult {
  hits: RoomHit[];
  /** Hits left out because there are too many */
  more: number;
  /** The map knows where the player is: the distances mean something */
  located: boolean;
}

/** Fewest letters a search starts at */
export const MIN_QUERY = 2;
const MAX_HITS = 40;

/** Words people put between the others ("the bank in Eris") */
const FILLER: ReadonlySet<string> = new Set(['in', 'at', 'of', 'the', 'a']);

const ICON_LABEL = new Map(ROOM_ICON_TYPES.map((o) => [o.type, o.label]));

/** Lowercase words, apostrophes dropped ("Smith's" -> "smiths") */
const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** How well `word` fits: 0 begins a word, 1 is inside one, null not at all */
function fit(word: string, words: readonly string[]): 0 | 1 | null {
  if (words.some((w) => w.startsWith(word))) return 0;
  return words.some((w) => w.includes(word)) ? 1 : null;
}

/** How well the whole search fits (0 best), null when it doesn't */
function match(
  query: readonly string[],
  own: readonly string[],
  town: readonly string[]
): 0 | 1 | null {
  let worst: 0 | 1 = 0;
  let any = false;
  for (const word of query) {
    let f = fit(word, own);
    if (f !== null) any = true;
    // (Naming the town is no match by itself: that finds the place)
    if (f !== 0) f = fit(word, town) ?? f;
    if (f === null) return null;
    if (f === 1) worst = 1;
  }
  return any ? worst : null;
}

const steps = (d: TravelDistance | null | undefined) =>
  d ? d.portals + d.hexes + d.rooms : Infinity;

/**
 * Find rooms and places. `distances` is travelDistances from the player, or
 * null when the map doesn't know where they are (the most visited come first
 * then).
 */
export function searchRooms(
  text: string,
  towns: TownMapStore,
  distances: ReadonlyMap<number, ReadonlyMap<number, TravelDistance>> | null
): RoomSearchResult {
  const located = distances !== null;
  const typed = wordsOf(text);
  const real = typed.filter((w) => !FILLER.has(w));
  const query = real.length > 0 ? real : typed;
  // Nothing typed yet: the rooms the player named or marked as a favorite
  const namedOnly = query.join('').length < MIN_QUERY;

  // "blue box": the rooms boxes were seen in. (Only with the word "box":
  // "blue" alone is a room's name.)
  const forBoxes = query.some((w) => w === 'box' || w === 'boxes');
  const boxesOf = (r: TownRoom) => (forBoxes ? BOX_COLORS.filter((c) => r.boxes?.[c]) : []);
  const found: { hit: RoomHit; fit: 0 | 1; visits: number }[] = [];
  for (const town of towns.towns.values()) {
    const away = distances?.get(town.id);
    const far = (r: TownRoom) => steps(away?.get(r.id));
    const nearer = (a: TownRoom, b: TownRoom) => {
      const [x, y] = [far(a), far(b)];
      return x === y ? b.visits - a.visits || a.id - b.id : x - y;
    };
    const add = (kind: RoomHit['kind'], name: string, rooms: TownRoom[], how: 0 | 1) => {
      rooms.sort(nearer);
      const [first] = rooms;
      const icon = kind === 'room' ? rooms.find((r) => r.icon && r.icon !== 'none')?.icon : null;
      found.push({
        hit: {
          kind,
          townId: town.id,
          townName: town.name,
          name,
          gameName: kind === 'room' && first.label ? first.name : null,
          icon: icon && icon !== 'none' ? icon : null,
          roomIds: kind === 'town' ? [first.id] : rooms.map((r) => r.id),
          floor: first.z,
          boxes: boxesOf(first).map((c) => describeBox(c, first.boxes![c]!)),
          distance: away?.get(first.id) ?? null,
        },
        fit: how,
        visits: rooms.reduce((n, r) => n + r.visits, 0),
      });
    };

    const townWords = wordsOf(town.name);
    const byName = new Map<string, { rooms: TownRoom[]; how: 0 | 1 }>();
    for (const room of town.rooms.values()) {
      if (namedOnly) {
        if (room.label || room.icon === 'star') add('room', roomTitle(room), [room], 0);
        continue;
      }
      const label = room.icon && room.icon !== 'none' ? ICON_LABEL.get(room.icon) : undefined;
      const boxes = boxesOf(room);
      const how = match(
        query,
        [
          ...wordsOf(room.name),
          ...wordsOf(room.label ?? ''),
          ...wordsOf(label ?? ''),
          ...(boxes.length > 0 ? [...boxes, 'box', 'boxes'] : []),
        ],
        townWords
      );
      if (how === null) continue;
      // (One room of its own, whatever else has the game's name)
      if (room.label) {
        add('room', room.label, [room], how);
        continue;
      }
      const same = byName.get(room.name);
      if (!same) byName.set(room.name, { rooms: [room], how });
      else {
        same.rooms.push(room);
        if (how < same.how) same.how = how;
      }
    }
    for (const [name, { rooms, how }] of byName) add('room', name, rooms, how);
    if (namedOnly) continue;
    // (Many places are called after a room in them: one line is enough)
    const how = match(query, townWords, []);
    if (how !== null && town.rooms.size > 0 && !byName.has(town.name)) {
      add('town', town.name, [...town.rooms.values()], how);
    }
  }

  const by = (f: (x: (typeof found)[number]) => number) => {
    return (a: (typeof found)[number], b: (typeof found)[number]) => {
      const [x, y] = [f(a), f(b)];
      return x === y ? 0 : x - y;
    };
  };
  const order = [
    by((x) => x.fit),
    by((x) => (x.hit.gameName !== null ? 0 : 1)),
    by((x) => (x.hit.kind === 'town' ? 0 : 1)),
    by((x) => steps(x.hit.distance)),
    by((x) => -x.visits),
  ];
  found.sort((a, b) => order.reduce((d, f) => d || f(a, b), 0));
  return {
    hits: found.slice(0, MAX_HITS).map((x) => x.hit),
    more: Math.max(0, found.length - MAX_HITS),
    located,
  };
}
