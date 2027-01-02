/**
 * Doorways between the world map and the town maps: which hex a town (or
 * any place with a room map) sits on, which of its rooms leads out there,
 * and the commands that go in and out.
 *
 * Two sources:
 *  - Learned (Town.ways): each time the player walks in or out, the hex,
 *    the room and the command that did it (TownLocalizer). In the replayed
 *    logs the command is the same nearly every time (182 of 182 walks out
 *    of Eris were "w"), so the one used most wins (vote).
 *  - Town.anchors, for maps saved before ways were recorded: the hex and
 *    the room, no commands. The way out is worked out from the room (the
 *    one listed exit that leads to no mapped room), the way in from what
 *    the hex's landmarks say is there ("a small town" -> "enter town").
 *    A wrong way in only draws "What ?".
 *
 * Anchors were also learned on hexes the player never stood on (the map was
 * lost at the time), and those must not show a town in an empty field or
 * send a trip there: see townDoorways.
 */

import type { HexCell, HexMapStore, HexPos } from './hexMap';
import type { HexTerrainType } from './hexTerrainPatterns';
import { hexToPixel, pixelToHex, type HexCoord } from './hexUtils';
import { isVesselLandmark } from './mapMarkers';
import type { Town, TownMapStore, TownRoom } from './townMap';

/** A command and how sure it is: up a vote each time it worked, down one
 *  each time another command did */
export interface WayCommand {
  cmd: string;
  n: number;
}

/** One doorway the player has used: a hex and the room it connects to */
export interface TownWay {
  /** The hex, as an anchor key ("island:q,r") */
  hex: string;
  roomId: number;
  /** Walks the player from the room out to the hex */
  out?: WayCommand;
  /** Walks the player from the hex into the room */
  in?: WayCommand;
}

export interface Doorway {
  hex: { island: number; q: number; r: number };
  roomId: number;
  /** The command out of the room, null when not known */
  out: string | null;
  /** Commands to try from the hex, best first (may be empty) */
  enter: string[];
}

const MAX_VOTES = 9;
/** Votes from which a doorway counts as sure whatever the hex looks like */
const SURE_VOTES = 2;
/** Most commands a trip tries at a town's hex */
const MAX_ENTER_TRIES = 5;

// ---------------------------------------------------------------------------
// Learning
// ---------------------------------------------------------------------------

function vote(prev: WayCommand | undefined, cmd: string): WayCommand {
  if (!prev) return { cmd, n: 1 };
  if (prev.cmd === cmd) return { cmd, n: Math.min(prev.n + 1, MAX_VOTES) };
  return prev.n > 1 ? { cmd: prev.cmd, n: prev.n - 1 } : { cmd, n: 1 };
}

/** The player walked between `hex` and the room by `cmd` */
export function learnWay(
  town: Town,
  hex: string,
  roomId: number,
  side: 'in' | 'out',
  cmd: string
): void {
  const ways = (town.ways ??= []);
  let way = ways.find((w) => w.hex === hex && w.roomId === roomId);
  if (!way) ways.push((way = { hex, roomId }));
  way[side] = vote(way[side], cmd);
}

/** The surer of two records of one command */
function surer(a: WayCommand | undefined, b: WayCommand | undefined): WayCommand | undefined {
  return !a || (b && b.n > a.n) ? b : a;
}

/** Add ways to a town's, one record per hex and room */
export function addWays(town: Town, ways: readonly TownWay[]): void {
  if (ways.length === 0) return;
  const list = (town.ways ??= []);
  for (const w of ways) {
    const same = list.find((o) => o.hex === w.hex && o.roomId === w.roomId);
    if (!same) {
      list.push({ ...w });
      continue;
    }
    const out = surer(same.out, w.out);
    const into = surer(same.in, w.in);
    if (out) same.out = out;
    if (into) same.in = into;
  }
}

/**
 * Rooms were folded, moved or deleted, or hexes moved: `follow` gives each
 * way its new place, or null when it is gone.
 */
export function remapWays(town: Town, follow: (way: TownWay) => TownWay | null): void {
  if (!town.ways) return;
  const kept = town.ways.map(follow).filter((w): w is TownWay => w !== null);
  delete town.ways;
  addWays(town, kept);
}

/** A saved town's ways, malformed ones and ones to missing rooms dropped */
export function readWays(data: unknown, rooms: ReadonlyMap<number, TownRoom>): TownWay[] {
  if (!Array.isArray(data)) return [];
  const command = (c: unknown): WayCommand | undefined => {
    const w = c as Partial<WayCommand> | null | undefined;
    return w && typeof w.cmd === 'string' && w.cmd && Number.isInteger(w.n) && w.n! > 0
      ? { cmd: w.cmd, n: Math.min(w.n!, MAX_VOTES) }
      : undefined;
  };
  const out: TownWay[] = [];
  for (const raw of data) {
    const w = raw as Partial<TownWay> | null;
    if (!w || typeof w.hex !== 'string' || !parseKey(w.hex)) continue;
    if (typeof w.roomId !== 'number' || !rooms.has(w.roomId)) continue;
    const way: TownWay = { hex: w.hex, roomId: w.roomId };
    const leave = command(w.out);
    const enter = command(w.in);
    if (leave) way.out = leave;
    if (enter) way.in = enter;
    if (leave || enter) out.push(way);
  }
  return out;
}

const parseKey = (key: string) => {
  const m = /^(\d+):(-?\d+),(-?\d+)$/.exec(key);
  return m ? { island: Number(m[1]), q: Number(m[2]), r: Number(m[3]) } : null;
};

/** Leading words the movement mode adds: the way is recorded without */
const MODE_VERB_RE = /^(?:lead|sneak|go) (?=\S)/;
/** Commands that walk in from a hex ("enter town", "approach cabin from
 *  north"). Portals and boats are no way in. */
const ENTER_RE = /^(?:enter|approach|climb) \S/;

/** `command` as a way in, or null when it can't be one */
export function enterCommand(command: string): string | null {
  const cmd = command.trim().toLowerCase().replace(/\s+/g, ' ').replace(MODE_VERB_RE, '');
  return ENTER_RE.test(cmd) && !/\bportal\b/.test(cmd) ? cmd : null;
}

/** A way in typed longer ago than this did not lead into the room (ms) */
const ENTER_MAX_AGE = 15_000;

/**
 * The ways in typed since the player was last inside, to tell which one
 * worked. An alias may try several at once ("enter glade", "enter
 * graveyard", "enter grave"): the game answers in order, "What ?" for each
 * that names nothing here, so the first one not answered so is the one.
 */
export class EnterTracker {
  private tries: { cmd: string; at: number; failed: boolean }[] = [];

  onCommand(command: string, now: number): void {
    const cmd = enterCommand(command);
    if (!cmd) return;
    this.tries.push({ cmd, at: now, failed: false });
    if (this.tries.length > 12) this.tries.shift();
  }

  /** "What ?" (`verb` null) or "<Verb> what?" */
  onUnknownCommand(verb: string | null): void {
    const v = verb?.toLowerCase();
    const t = this.tries.find((e) => !e.failed && (!v || e.cmd.startsWith(`${v} `)));
    if (t) t.failed = true;
  }

  /** The player is inside: the command that led there, if known */
  take(now: number): string | null {
    const tries = this.tries.filter((t) => now - t.at < ENTER_MAX_AGE);
    this.tries = [];
    // (All answered "What ?": one of the answers was to something else)
    return (tries.find((t) => !t.failed) ?? tries[tries.length - 1])?.cmd ?? null;
  }

  clear(): void {
    this.tries = [];
  }
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Exit words that lead outdoors wherever a room lists them */
const OUTDOOR_WORDS: ReadonlySet<string> = new Set([
  'out',
  'exit',
  'hex',
  'leave',
  'plains',
  'wilderness',
]);

/**
 * The way out of a room known to lead outdoors, when it was never
 * recorded: its one exit that leads to no mapped room. Null when it has
 * several (an unexplored street is no way out).
 */
export function guessWayOut(room: TownRoom): string | null {
  const dirs: string[] = room.exits.filter((d) => room.links[d] === undefined);
  const named = room.namedExits.filter((w) => room.namedLinks[w] === undefined);
  const all = [...dirs, ...named];
  if (all.length === 1) return all[0];
  const outdoor = named.filter((w) => OUTDOOR_WORDS.has(w));
  return outdoor.length === 1 ? outdoor[0] : null;
}

/** What the landmarks call a place -> the word "enter" takes there, in the
 *  order to try them */
const ENTER_WORDS: [RegExp, string][] = [
  [/\b(?:town|city|village|hamlet|settlement)\b/i, 'town'],
  [/\bcity\b/i, 'city'],
  [/\bvillage\b/i, 'village'],
  [/\bhamlet\b/i, 'hamlet'],
  [/\bcanyon\b/i, 'canyon'],
  [/\bpath\b/i, 'path'],
  [/\b(?:cave|chasm|cavern)\b/i, 'cave'],
  [/\bcastle\b/i, 'castle'],
  [/\bfortress\b/i, 'fortress'],
  [/\bgraveyard\b/i, 'graveyard'],
  [/\bglade\b/i, 'glade'],
  [/\bruins?\b/i, 'ruins'],
  [/\bwindmill\b/i, 'windmill'],
  [/\btower\b/i, 'tower'],
  [/\bclearing\b/i, 'clearing'],
  [/\bpier\b/i, 'pier'],
  [/\bdock\b/i, 'dock'],
  [/\bmound\b/i, 'mound'],
  [/\bhole\b/i, 'hole'],
  [/\bbeach\b/i, 'beach'],
  [/\bisland\b/i, 'island'],
  [/\btents?\b/i, 'tents'],
  [/\bwagon\b/i, 'wagon'],
  [/\bcampfire\b/i, 'campfire'],
  [/\boutcropping\b/i, 'outcropping'],
  [/\bcabin\b/i, 'cabin'],
  [/\bvolcano\b/i, 'volcano'],
  [/\bmountain\b/i, 'mountain'],
];

export function guessWaysIn(landmarks: readonly string[]): string[] {
  const out: string[] = [];
  for (const [re, word] of ENTER_WORDS) {
    if (!landmarks.some((l) => re.test(l))) continue;
    out.push(`enter ${word}`);
    // (The one at the base of a mountain, Dunvar's, takes no "enter")
    if (word === 'cabin') out.push('approach cabin');
  }
  return out;
}

/** Does the hex look like a place one can enter? (A boat is none.) */
function hasPlace(cell: HexCell | undefined): boolean {
  return !!cell && cell.landmarks.some((l) => !isVesselLandmark(l));
}

const votes = (w: TownWay) => Math.max(w.out?.n ?? 0, w.in?.n ?? 0);

/** Hexes from a room's walked doorway within which another one is taken for
 *  the same place, recorded while the map was a few hexes off */
const SAME_PLACE_HEXES = 3;

const hexDistance = (a: HexPos, b: HexPos): number =>
  a.island === b.island
    ? Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.q + a.r - b.q - b.r))
    : Infinity;

/**
 * A town's doorways. Of what the map recorded, left out:
 *  - an anchor of a room whose doorway has been walked since ways are
 *    recorded (that one is right), and a way the player used far less than
 *    another of the same room (learned while the map was a few hexes off).
 *    Not when it is far from that one and has a place to enter on it: some
 *    places move about (a fountain, a wrecked wagon), and all the spots
 *    they were found at count;
 *  - hexes with nothing to enter on them, or that another town claims too,
 *    when the town has a better one.
 */
export function townDoorways(town: Town, towns: TownMapStore, hexes: HexMapStore): Doorway[] {
  /** Each room's most walked doorway */
  const byRoom = new Map<number, TownWay>();
  for (const w of town.ways ?? []) {
    const best = byRoom.get(w.roomId);
    if (!best || votes(w) > votes(best)) byRoom.set(w.roomId, w);
  }
  const elsewhere = (key: string, best: TownWay): boolean => {
    const hex = parseKey(key);
    const walked = parseKey(best.hex);
    return (
      !!hex &&
      !!walked &&
      hexDistance(hex, walked) > SAME_PLACE_HEXES &&
      hasPlace(hexes.get(hex.island, hex.q, hex.r))
    );
  };
  const found: { hex: string; roomId: number; way?: TownWay }[] = [];
  for (const way of town.ways ?? []) {
    const best = byRoom.get(way.roomId)!;
    if (votes(way) * 3 >= votes(best) || elsewhere(way.hex, best)) {
      found.push({ hex: way.hex, roomId: way.roomId, way });
    }
  }
  for (const [hex, roomId] of Object.entries(town.anchors)) {
    const best = byRoom.get(roomId);
    if (best && !elsewhere(hex, best)) continue;
    if (!found.some((f) => f.hex === hex && f.roomId === roomId)) found.push({ hex, roomId });
  }

  const all: { door: Doorway; sure: boolean }[] = [];
  for (const { hex: key, roomId, way } of found) {
    const hex = parseKey(key);
    const room = town.rooms.get(roomId);
    if (!hex || !room) continue;
    const cell = hexes.get(hex.island, hex.q, hex.r);
    if (!cell) continue;
    const contested = [...towns.towns.values()].some(
      (t) => t !== town && t.anchors[key] !== undefined
    );
    // The way in leads to a room of its own (Kokyo's two ends share a hex):
    // only a doorway nobody walked in by gets guesses
    const known = way?.in?.cmd;
    const enteredElsewhere = !known && (town.ways ?? []).some((w) => w.hex === key && w.in);
    const enter = enteredElsewhere
      ? []
      : [...new Set([...(known ? [known] : []), ...guessWaysIn(cell.landmarks)])];
    all.push({
      door: {
        hex,
        roomId,
        out: way?.out?.cmd ?? guessWayOut(room),
        enter: enter.slice(0, MAX_ENTER_TRIES),
      },
      sure: (way && votes(way) >= SURE_VOTES) || (!contested && hasPlace(cell)),
    });
  }
  const anySure = all.some((d) => d.sure);
  return all.filter((d) => d.sure || !anySure).map((d) => d.door);
}

/** How a room leads out to the hexes, for the town map */
export interface WayOut {
  /** The command that goes out, null when not known */
  cmd: string | null;
  /** The hexes it comes out on (some places move about): the one last walked
   *  on first, then the most walked */
  hexes: (HexPos & { terrain: HexTerrainType })[];
}

/** The rooms of a town that lead out to the hexes */
export function waysOut(
  town: Town,
  towns: TownMapStore,
  hexes: HexMapStore
): ReadonlyMap<number, WayOut> {
  const out = new Map<number, WayOut>();
  for (const { roomId, out: cmd, hex } of townDoorways(town, towns, hexes)) {
    const way = out.get(roomId) ?? { cmd: null, hexes: [] };
    way.cmd ??= cmd;
    const terrain = hexes.get(hex.island, hex.q, hex.r)?.terrain ?? 'unknown';
    way.hexes.push({ ...hex, terrain });
    out.set(roomId, way);
  }
  for (const [roomId, way] of out) {
    const rank = (hex: HexPos): number => {
      if (hexes.pos && hexDistance(hex, hexes.pos) === 0) return Infinity;
      const walked = town.ways?.find((w) => {
        const at = w.roomId === roomId ? parseKey(w.hex) : null;
        return at !== null && hexDistance(at, hex) === 0;
      });
      return walked ? votes(walked) : 0;
    };
    if (way.hexes.length > 1)
      way.hexes.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(b) - rank(a)));
  }
  return out;
}

/** A place with a room map, on the world map */
export interface HexTown {
  id: number;
  name: string;
  rooms: number;
}

/** A piece of the world map no walked way joins to the others */
export interface MapRegion {
  island: number;
  /** By its biggest place */
  name: string;
  /** Where the world map draws it: its hexes moved by this much */
  offset: HexCoord;
  /** Its middle and half its size, as drawn, for hexes of size 1 */
  middle: { x: number; y: number };
  half: { x: number; y: number };
}

/**
 * The hex a town is on, for someone standing in one of its rooms. That is not
 * always the hex last walked on: a portal leads into a town from anywhere. Of
 * several (Tobermore has two gates) it is the one last walked on, else the
 * one whose doorway is nearest the room; null when no way out is known.
 */
export function hexOfTown(
  at: { townId: number; roomId: number },
  walkedOn: HexPos | null,
  towns: TownMapStore,
  hexes: HexMapStore
): HexPos | null {
  const town = towns.get(at.townId);
  const room = town?.rooms.get(at.roomId);
  if (!town || !room) return null;
  const doors = townDoorways(town, towns, hexes);
  const far = (door: Doorway) => {
    const r = town.rooms.get(door.roomId);
    return r ? Math.abs(r.x - room.x) + Math.abs(r.y - room.y) + Math.abs(r.z - room.z) : Infinity;
  };
  const sameHex = ({ hex }: Doorway) =>
    hex.island === walkedOn?.island && hex.q === walkedOn.q && hex.r === walkedOn.r;
  const door = doors.find(sameHex) ?? [...doors].sort((a, b) => far(a) - far(b))[0];
  return door?.hex ?? null;
}

/** Between the mainland and the pieces beside it, for hexes of size 1 */
const REGION_GAP = 9;

/**
 * The pieces of the world map, biggest first, and where to draw them. Where
 * a piece lies is not known until a way there is walked (Easthaven, reached
 * by portal), so the smaller ones go in the empty space east of the biggest,
 * below one another.
 */
export function mapRegions(towns: TownMapStore, hexes: HexMapStore): MapRegion[] {
  const islands = [...hexes.islandSizes()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const places = islands.length > 1 ? townsByIsland(towns, hexes) : null;
  const regions: MapRegion[] = [];
  let below = 0;
  for (const [island] of islands) {
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
    // (With the hexes set by hand: a sea drawn round one must not run into the next)
    for (const cell of [...hexes.cellsOfIsland(island), ...hexes.cellsByHand(island)]) {
      const { x, y } = hexToPixel(cell.q, cell.r, 1);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    const half = { x: (right - left) / 2 + 1, y: (bottom - top) / 2 + 1 };
    const middle = { x: (left + right) / 2, y: (top + bottom) / 2 };
    const main = regions[0];
    if (!main) {
      const name = islands.length > 1 ? 'Mainland' : '';
      regions.push({ island, name, offset: { q: 0, r: 0 }, middle, half });
      below = middle.y;
      continue;
    }
    const x = main.middle.x + main.half.x + REGION_GAP + half.x;
    const y = regions.length === 1 ? below : below + half.y;
    const offset = pixelToHex(x - middle.x, y - middle.y, 1);
    const moved = hexToPixel(offset.q, offset.r, 1);
    const drawn = { x: middle.x + moved.x, y: middle.y + moved.y };
    below = drawn.y + half.y + REGION_GAP;
    const [biggest] = [...(places?.get(island)?.values() ?? [])]
      .map((list) => list[0])
      .sort((a, b) => b.rooms - a.rooms);
    regions.push({ island, name: biggest?.name ?? 'Unknown land', offset, middle: drawn, half });
  }
  return regions;
}

/** The towns on each hex of an island ("q,r" -> towns, biggest first) */
export function townsByHex(
  towns: TownMapStore,
  hexes: HexMapStore,
  island: number
): Map<string, HexTown[]> {
  return townsByIsland(towns, hexes).get(island) ?? new Map();
}

/** The same for every island */
function townsByIsland(
  towns: TownMapStore,
  hexes: HexMapStore
): Map<number, Map<string, HexTown[]>> {
  const islands = new Map<number, Map<string, HexTown[]>>();
  for (const town of towns.towns.values()) {
    for (const { hex } of townDoorways(town, towns, hexes)) {
      let out = islands.get(hex.island);
      if (!out) islands.set(hex.island, (out = new Map()));
      const key = `${hex.q},${hex.r}`;
      const list = out.get(key) ?? [];
      if (list.some((t) => t.id === town.id)) continue;
      list.push({ id: town.id, name: town.name, rooms: town.rooms.size });
      out.set(key, list);
    }
  }
  for (const out of islands.values())
    for (const list of out.values()) list.sort((a, b) => b.rooms - a.rooms);
  return islands;
}
