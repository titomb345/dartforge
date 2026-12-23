/**
 * Seeded world generator for the town-mapper simulation: towns built the
 * way DartMUD's are, with the features that make town mapping hard.
 *
 *  - Streets of look-alike rooms: one name, one word-identical description
 *    for every room of the street ("Onyx Street" nine times in a row), or
 *    one name with a different second sentence per room (Eris' Garrison Road).
 *  - A 3x3 market plaza of rooms all named "Market", with descriptions that
 *    tell every room apart, only some, or none (a hall of mirrors), and a
 *    sentence that changes with the time of day (the Eris market's crowd).
 *  - Diagonal lanes (diagonals are shortcuts, not grid steps, in DartMUD).
 *  - Buildings: shops through a door (a cardinal exit with a door that
 *    opens and closes), an inn entered by an object command ("enter inn")
 *    whose floors are linked by stairs (u/d) and mirror each other (only the
 *    headline differs, or nothing at all), and a keep whose look-alike
 *    corridor rooms each lead through an exit word ("chamber") to a
 *    word-identical Bedchamber: twins behind doors off one hall.
 *  - Dead ends, a one-way slope, one or two gates out to the wilderness,
 *    sometimes a second town sharing street names with the first.
 *
 * Every room has a fixed exit list and a stable room number (12 hex digits,
 * like the game's). Room text and Room.Info are rendered per sighting:
 * lighting and the market sentence follow the clock, doors their state.
 *
 * What is known about the game and what is a guess (see CLAUDE.md, the
 * GMCP bullets, and the comments in townParser.ts / gmcpRoom.ts):
 *  - Known: exits-line grammar and door phrases (parseTownExits), town
 *    Room.Info's shape ("Name: short \n< dirs >", blank exit destinations,
 *    area tags), names that repeat along streets, word-identical twin rooms
 *    behind doors, mirror floors differing only by headline, diagonals that
 *    do not compose, non-reciprocal slopes.
 *  - Guessed: the exact sizes and mixes of features, that an object entrance
 *    ("enter inn") is listed neither in the exits line nor in Room.Info's
 *    exits, that the abbreviations in "< ... >" are the short direction
 *    forms plus exit words, and that floors can be fully word-identical.
 */
import { parseTownExits, type TownDir, type TownRoomBlock } from '../../src/lib/townParser';
import { Rng } from './rng';

export const DIR_WORD: Record<TownDir, string> = {
  n: 'north',
  s: 'south',
  e: 'east',
  w: 'west',
  u: 'up',
  d: 'down',
  ne: 'northeast',
  nw: 'northwest',
  se: 'southeast',
  sw: 'southwest',
};
export const REVERSE: Record<TownDir, TownDir> = {
  n: 's',
  s: 'n',
  e: 'w',
  w: 'e',
  u: 'd',
  d: 'u',
  ne: 'sw',
  sw: 'ne',
  nw: 'se',
  se: 'nw',
};
/** Grid steps of the generator (diagonals included: the world is drawn on a
 *  grid so rooms never overlap, but the engine is never told about it) */
const VEC: Record<TownDir, [number, number, number]> = {
  n: [0, -1, 0],
  s: [0, 1, 0],
  e: [1, 0, 0],
  w: [-1, 0, 0],
  u: [0, 0, 1],
  d: [0, 0, -1],
  ne: [1, -1, 0],
  nw: [-1, -1, 0],
  se: [1, 1, 0],
  sw: [-1, 1, 0],
};
/** The order the exits line lists exits in (the parser sorts them anyway) */
const LIST_ORDER: TownDir[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw', 'u', 'd'];
export const CARDINALS: TownDir[] = ['n', 's', 'e', 'w'];
const DIAGONALS: TownDir[] = ['ne', 'nw', 'se', 'sw'];

export interface Door {
  id: number;
  /** The noun the exits line and door commands use ("door", "gate") */
  noun: string;
  material: string;
  /** Open when the world starts */
  initiallyOpen: boolean;
}

export interface WExit {
  /** What the player types: a direction ("n", "sw", "u"), an exit word the
   *  exits line lists ("out", "chamber"), or an object command no exits
   *  line lists ("enter inn") */
  cmd: string;
  /** The direction, when cmd is one */
  dir?: TownDir;
  /** Destination room id; null for a gate's way out into the wilderness */
  to: number | null;
  /** A gate's hex outside ("island:q,r", the town engine's anchor key) */
  hex?: string;
  /** Listed in the exits line and in Room.Info (an object entrance is not) */
  listed: boolean;
  door?: Door;
}

export type RoomKind =
  | 'gate'
  | 'street'
  | 'market'
  | 'lane'
  | 'alley'
  | 'shop'
  | 'backroom'
  | 'lobby'
  | 'common'
  | 'landing'
  | 'hallway'
  | 'guest'
  | 'hall'
  | 'corridor'
  | 'chamber'
  | 'slope';

export interface WRoom {
  id: number;
  town: number;
  name: string;
  /** The stable prose; lighting (and a market's crowd sentence) is added per sighting */
  desc: string;
  /** Room.Info's text after the name's colon */
  short: string;
  areas: string[];
  /** The game's room number (changes only when the sim renumbers it) */
  num: string;
  /** Numbers this room had before (a reboot renumbered it) */
  oldNums: string[];
  exits: WExit[];
  kind: RoomKind;
  /** Inside a building (a reboot may renumber it: see Script) */
  indoors: boolean;
  /** Generator grid cell (interiors reached by exit words get a region of their own) */
  x: number;
  y: number;
  z: number;
}

export interface Gate {
  room: number;
  /** The hex outside */
  hex: string;
  /** The command that leaves the town, and the one that comes back in */
  out: TownDir;
  back: TownDir;
}

export interface World {
  seed: number;
  rooms: WRoom[];
  doors: Door[];
  gates: Gate[];
  townNames: string[];
  /** Notable features, for the trace header and the report */
  features: string[];
}

const STREET_NAMES = [
  'Onyx Street',
  'Port Street',
  'Garrison Road',
  'Ash Street',
  'Harbor Way',
  'Main Street',
  'Temple Road',
  'Copper Lane',
  'Mill Road',
  'Souk Row',
  'Tanner Street',
  'Bell Street',
];
const TOWN_NAMES = ['Soriktos', 'Eris', 'Tobermore', 'Segliz', 'Westmore', 'Kelton'];
const SHOPS = [
  'Weaponsmith',
  'Bakery',
  'General Store',
  'Tailor',
  'Apothecary',
  'Bank',
  'Post Office',
  'Tavern',
  'Jeweler',
  'Tannery',
  'Smithy',
  'Chandlery',
];
const STREET_ADJ = ['narrow', 'broad', 'winding', 'busy', 'quiet', 'muddy', 'crowded', 'old'];
const STREET_MAT = ['dark stone', 'cobbles', 'flagstones', 'packed earth', 'worn bricks'];
const STREET_DETAIL = [
  'Houses of grey brick line both sides of the road.',
  'Shuttered windows look down on the passers-by.',
  'A gutter runs along the middle of the street.',
  'Tall timbered houses lean over the road.',
  'Lanterns hang from iron brackets on the walls.',
];
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
const LANDMARKS = [
  'a cooper with his barrels',
  'a well with a stone rim',
  'a shrine to a minor god',
  'a stack of crates',
  'a hitching post',
  'a horse trough',
  'a cart with a broken wheel',
  'a sleeping dog',
  'an old oak tree',
  'a mason at work',
  'a broken lamp post',
  'a pile of sacks',
];

/** The clock's lighting sentence (descKey strips it: it never tells rooms apart) */
export function lighting(t: number): string {
  return Math.floor(t / 900_000) % 2 === 0 ? 'It is bright.' : 'It is dim.';
}

/** The market's crowd sentence, which swaps with the time of day. Guess at
 *  the words; the swap itself is the Eris market's (townMap.ts volatileSentences) */
function crowd(t: number): string {
  return Math.floor(t / 900_000) % 2 === 0
    ? 'Shoppers crowd the stalls and haggle loudly over prices.'
    : 'The stalls are shuttered and the square is nearly empty.';
}

/** Wrap prose into 79-column lines, as the server prints it */
function wrap(text: string, width = 79): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

const COUNT_WORDS = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
];

/** One exit as the exits line names it */
function exitItem(e: WExit, open: (d: Door) => boolean): string {
  const target = e.dir ? DIR_WORD[e.dir] : e.cmd;
  if (!e.door) return target;
  const state = open(e.door) ? 'open' : 'closed';
  return `${state === 'open' ? 'an' : 'a'} ${state} ${e.door.material} ${e.door.noun} leading ${target}`;
}

/** The room's listed exits, in the order the exits line gives them */
function listedExits(room: WRoom): WExit[] {
  const dirs = room.exits.filter((e) => e.listed && e.dir);
  dirs.sort((a, b) => LIST_ORDER.indexOf(a.dir!) - LIST_ORDER.indexOf(b.dir!));
  const words = room.exits.filter((e) => e.listed && !e.dir);
  return [...dirs, ...words];
}

/** The exits sentence ("There are three exits: north, east, and out.") */
export function exitsSentence(room: WRoom, open: (d: Door) => boolean): string {
  const items = listedExits(room).map((e) => exitItem(e, open));
  if (items.length === 0) return 'There are no obvious exits.';
  if (items.length === 1) return `There is one obvious exit: ${items[0]}.`;
  const count = items.length <= 10 ? COUNT_WORDS[items.length] : 'many';
  const list =
    items.length === 2
      ? `${items[0]} and ${items[1]}`
      : `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
  return `There are ${count} exits: ${list}.`;
}

/**
 * The room block the client's TownParser would emit for one sighting:
 * name, first description line, the joined description (the parser joins
 * the wrapped lines with spaces and keeps 600 characters), parsed exits.
 */
export function blockFor(room: WRoom, t: number, open: (d: Door) => boolean): TownRoomBlock {
  const prose =
    room.kind === 'market'
      ? insertSecond(room.desc, crowd(t)) + ' ' + lighting(t)
      : `${room.desc} ${lighting(t)}`;
  const lines = wrap(prose);
  return {
    name: room.name,
    descFirst: lines[0] ?? '',
    desc: lines.join(' ').slice(0, 600),
    exits: parseTownExits(exitsSentence(room, open)),
  };
}

/** Put a sentence after the description's first one (never the headline) */
function insertSecond(desc: string, sentence: string): string {
  const i = desc.indexOf('. ');
  return i < 0 ? `${desc} ${sentence}` : `${desc.slice(0, i + 1)} ${sentence} ${desc.slice(i + 2)}`;
}

/** The town Room.Info the game sends for the room (live's shape: blank destinations) */
export function roomInfoJson(room: WRoom): string {
  const exits: Record<string, string> = {};
  const abbrev: string[] = [];
  for (const e of listedExits(room)) {
    exits[e.dir ? DIR_WORD[e.dir] : e.cmd] = '';
    abbrev.push(e.dir ?? e.cmd);
  }
  return JSON.stringify({
    exits,
    area: room.areas.join('\n'),
    name: `${room.name}: ${room.short} \n< ${abbrev.join(' ')} >`,
    num: room.num,
  });
}

/** A wilderness hex's Room.Info (the town engine ignores it, as live) */
export function hexInfoJson(num: string): string {
  return JSON.stringify({
    exits: { north: '', south: '', northeast: '', southwest: '', northwest: '', southeast: '' },
    adjacent_terrain: { north: 'Frm', south: 'Frm' },
    area: '',
    name: 'farmland',
    num,
  });
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

/** How a street reads: every room alike, or one headline with a second
 *  sentence per room */
interface StreetStyle {
  lookalike: boolean;
  adj: string;
  headline: string;
  shared: string;
}

class WorldBuilder {
  rooms: WRoom[] = [];
  doors: Door[] = [];
  gates: Gate[] = [];
  features: string[] = [];
  townNames: string[] = [];
  private nums = new Set<string>();

  constructor(readonly rng: Rng) {}

  freshNum(): string {
    for (;;) {
      const n = this.rng.hex12();
      if (!this.nums.has(n)) {
        this.nums.add(n);
        return n;
      }
    }
  }

  private styles = new Map<string, StreetStyle>();

  /** One look per street name, in every town that has it, so both halves
   *  of a cross street read the same. That a second town's street of the
   *  same name reads word for word like the first is a guess (it is the
   *  hard case for entering a town: findEntryMatchGlobal) */
  streetStyle(name: string): StreetStyle {
    let s = this.styles.get(name);
    if (!s) {
      const rng = this.rng;
      const adj = rng.pick(STREET_ADJ);
      const headline = `You are on ${name}, a ${adj} street paved with ${rng.pick(STREET_MAT)}.`;
      s = {
        lookalike: rng.chance(0.7),
        adj,
        headline,
        shared: `${headline} ${rng.pick(STREET_DETAIL)}`,
      };
      this.styles.set(name, s);
    }
    return s;
  }

  door(noun = 'door'): Door {
    const d: Door = {
      id: this.doors.length,
      noun,
      material: this.rng.pick(['oak', 'iron', 'pine', 'stout']),
      initiallyOpen: this.rng.chance(0.4),
    };
    this.doors.push(d);
    return d;
  }
}

/** One town's rooms on its own grid */
class TownBuilder {
  private grid = new Map<string, number>();
  /** Street rooms buildings and plazas can hang off */
  streets: WRoom[] = [];
  /** Interiors (reached by exit words) get regions of their own */
  private nextRegion = 1000;
  streetNames: string[] = [];

  constructor(
    private w: WorldBuilder,
    readonly town: number,
    readonly townName: string
  ) {}

  private key(x: number, y: number, z: number): string {
    return `${x},${y},${z}`;
  }
  free(x: number, y: number, z: number): boolean {
    return !this.grid.has(this.key(x, y, z));
  }
  at(x: number, y: number, z: number): WRoom | undefined {
    const id = this.grid.get(this.key(x, y, z));
    return id === undefined ? undefined : this.w.rooms[id];
  }
  region(): number {
    const r = this.nextRegion;
    this.nextRegion += 40;
    return r;
  }

  room(spec: {
    name: string;
    desc: string;
    short: string;
    kind: RoomKind;
    x: number;
    y: number;
    z: number;
    areas?: string[];
    indoors?: boolean;
  }): WRoom {
    const r: WRoom = {
      id: this.w.rooms.length,
      town: this.town,
      name: spec.name,
      desc: spec.desc,
      short: spec.short,
      areas: spec.areas ?? ['nonhex'],
      num: this.w.freshNum(),
      oldNums: [],
      exits: [],
      kind: spec.kind,
      indoors: spec.indoors ?? false,
      x: spec.x,
      y: spec.y,
      z: spec.z,
    };
    this.w.rooms.push(r);
    this.grid.set(this.key(r.x, r.y, r.z), r.id);
    return r;
  }

  /** A two-way exit along a direction (a door is one door seen from both sides) */
  link(a: WRoom, dir: TownDir, b: WRoom, door?: Door): void {
    a.exits.push({ cmd: dir, dir, to: b.id, listed: true, door });
    b.exits.push({ cmd: REVERSE[dir], dir: REVERSE[dir], to: a.id, listed: true, door });
  }

  /** A one-way exit (the other side's way back is set separately) */
  oneWay(a: WRoom, cmd: string, b: WRoom, listed = true): void {
    const dir = (Object.keys(DIR_WORD) as TownDir[]).find((d) => d === cmd);
    a.exits.push({ cmd, dir, to: b.id, listed });
  }

  streetName(shared: string[]): string {
    const rng = this.w.rng;
    const pool = shared.length > 0 && rng.chance(0.4) ? shared : STREET_NAMES;
    const options = pool.filter((n) => !this.streetNames.includes(n));
    const name = rng.pick(options.length > 0 ? options : STREET_NAMES);
    this.streetNames.push(name);
    return name;
  }

  /** A straight street of `len` rooms from (x, y) going `dir` (cardinal) */
  street(name: string, x: number, y: number, dir: TownDir, len: number, from?: WRoom): WRoom[] {
    const rng = this.w.rng;
    const { lookalike, adj, headline, shared } = this.w.streetStyle(name);
    const marks = rng.shuffle([...LANDMARKS]);
    const out: WRoom[] = [];
    let prev = from;
    const [dx, dy] = VEC[dir];
    for (let i = 0; i < len; i++) {
      const cx = x + dx * i;
      const cy = y + dy * i;
      if (!this.free(cx, cy, 0)) break;
      const desc = lookalike
        ? shared
        : `${headline} Near ${marks[i % marks.length]} the road bends a little to the ${rng.pick(['left', 'right'])}.`;
      const r = this.room({
        name,
        desc,
        short: `a ${adj} street`,
        kind: 'street',
        x: cx,
        y: cy,
        z: 0,
        areas: ['nonhex', 'beaten_path'],
      });
      if (prev) this.link(prev, dir, r);
      prev = r;
      out.push(r);
    }
    this.streets.push(...out);
    if (out.length > 0) {
      this.w.features.push(`${lookalike ? 'look-alike ' : ''}street ${name} x${out.length}`);
    }
    return out;
  }
}

/** A 3x3 market plaza beside a street room, or nothing when there is no room for one */
function plaza(tb: TownBuilder, w: WorldBuilder): void {
  const rng = w.rng;
  const tries = rng.shuffle(
    tb.streets.flatMap((s) => CARDINALS.map((d) => [s, d] as [WRoom, TownDir]))
  );
  for (const [s, d] of tries) {
    const [dx, dy] = VEC[d];
    // The middle of the plaza's near edge is next to the street room
    const cx = s.x + dx * 2;
    const cy = s.y + dy * 2;
    let ok = true;
    for (let i = -1; i <= 1 && ok; i++)
      for (let j = -1; j <= 1 && ok; j++) ok = tb.free(cx + i, cy + j, 0);
    if (!ok) continue;
    const mode = rng.weighted<'distinct' | 'partial' | 'mirror'>([
      ['distinct', 0.45],
      ['partial', 0.3],
      ['mirror', 0.25],
    ])!;
    const headline = 'You are in the market square.';
    const side = (i: number, j: number): string => {
      const ns = j < 0 ? 'north' : j > 0 ? 'south' : '';
      const ew = i < 0 ? 'west' : i > 0 ? 'east' : '';
      return ns + ew;
    };
    const cells: WRoom[][] = [[], [], []];
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const where = side(i, j);
        const corner = i !== 0 && j !== 0;
        let second: string;
        if (where === '') second = 'A fountain splashes at the very center of the market.';
        else if (mode === 'distinct')
          second = corner
            ? `This is the ${where} corner of the market, cramped with carts.`
            : `This is the ${where}ern edge of the market, lined with stalls.`;
        else if (mode === 'partial')
          second = corner
            ? 'This corner of the market is cramped with carts.'
            : 'Rows of stalls line this side of the market.';
        else second = 'Stalls crowd every side of the square.';
        if (mode === 'mirror' && where === '') second = 'Stalls crowd every side of the square.';
        cells[j + 1][i + 1] = tb.room({
          name: 'Market',
          desc: `${headline} ${second}`,
          short: 'the market square',
          kind: 'market',
          x: cx + i,
          y: cy + j,
          z: 0,
          areas: ['nonhex', 'market'],
        });
      }
    }
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        if (i < 2) tb.link(cells[j][i], 'e', cells[j][i + 1]);
        if (j < 2) tb.link(cells[j][i], 's', cells[j + 1][i]);
        // Diagonal shortcuts across the square, some of them
        if (i < 2 && j < 2 && rng.chance(0.35)) tb.link(cells[j][i], 'se', cells[j + 1][i + 1]);
        if (i > 0 && j < 2 && rng.chance(0.35)) tb.link(cells[j][i], 'sw', cells[j + 1][i - 1]);
      }
    }
    // The entrance from the street: the near edge's middle room
    const near = cells[1 - dy][1 - dx];
    tb.link(s, d, near);
    w.features.push(`${mode} market plaza`);
    return;
  }
}

/** A crooked lane of look-alike rooms running diagonally off a street */
function lane(tb: TownBuilder, w: WorldBuilder): void {
  const rng = w.rng;
  const desc = 'You are in a crooked lane that winds between the houses. Washing hangs overhead.';
  for (const s of rng.shuffle([...tb.streets])) {
    const d = rng.pick(DIAGONALS);
    const len = rng.int(1, 3);
    const [dx, dy] = VEC[d];
    let fits = true;
    for (let i = 1; i <= len; i++) fits &&= tb.free(s.x + dx * i, s.y + dy * i, 0);
    if (!fits) continue;
    let prev = s;
    let last = s;
    for (let i = 1; i <= len; i++) {
      const r = tb.room({
        name: 'Crooked Lane',
        desc,
        short: 'a crooked lane',
        kind: 'lane',
        x: s.x + dx * i,
        y: s.y + dy * i,
        z: 0,
        areas: ['nonhex'],
      });
      tb.link(prev, d, r);
      prev = r;
      last = r;
    }
    // Sometimes the lane comes out on another street (a loop of mixed steps)
    for (const c of CARDINALS) {
      const [cx, cy] = VEC[c];
      const other = tb.at(last.x + cx, last.y + cy, 0);
      if (other && other.kind === 'street' && other.id !== s.id && rng.chance(0.6)) {
        tb.link(last, c, other);
        break;
      }
    }
    w.features.push(`diagonal lane x${len}`);
    return;
  }
}

/** A blind alley: one room off a street, one exit back */
function alley(tb: TownBuilder, w: WorldBuilder): void {
  const rng = w.rng;
  for (const s of rng.shuffle([...tb.streets])) {
    const d = rng.pick(CARDINALS);
    const [dx, dy] = VEC[d];
    if (!tb.free(s.x + dx, s.y + dy, 0)) continue;
    const r = tb.room({
      name: 'Blind Alley',
      desc: 'This narrow alley ends at a blank wall. Rubbish is piled in the corners.',
      short: 'a blind alley',
      kind: 'alley',
      x: s.x + dx,
      y: s.y + dy,
      z: 0,
    });
    tb.link(s, d, r);
    w.features.push('dead-end alley');
    return;
  }
}

/** A shop off a street, through a door half the time, sometimes with a back room */
function shop(tb: TownBuilder, w: WorldBuilder, used: Set<string>): void {
  const rng = w.rng;
  const names = SHOPS.filter((n) => !used.has(n));
  if (names.length === 0) return;
  for (const s of rng.shuffle([...tb.streets])) {
    const d = rng.pick(CARDINALS);
    const [dx, dy] = VEC[d];
    if (!tb.free(s.x + dx, s.y + dy, 0)) continue;
    const name = rng.pick(names);
    used.add(name);
    const r = tb.room({
      name,
      desc: `This is the ${name.toLowerCase()} of ${tb.townName}. Goods of every kind are stacked on the shelves.`,
      short: `the ${name.toLowerCase()}`,
      kind: 'shop',
      x: s.x + dx,
      y: s.y + dy,
      z: 0,
      indoors: true,
    });
    const door = rng.chance(0.5) ? w.door() : undefined;
    tb.link(s, d, r, door);
    if (rng.chance(0.3)) {
      const reg = tb.region();
      const back = tb.room({
        name: 'Back Room',
        desc: `This is the cluttered back room of the ${name.toLowerCase()}. Crates are piled to the ceiling.`,
        short: 'a back room',
        kind: 'backroom',
        x: reg,
        y: 0,
        z: 0,
        indoors: true,
      });
      tb.oneWay(r, 'backroom', back);
      tb.oneWay(back, 'out', r);
    }
    w.features.push(`shop${door ? ' behind a door' : ''}`);
    return;
  }
}

/** An inn entered by "enter inn": a lobby, stairs, and mirror floors of hallways and guest rooms */
function inn(tb: TownBuilder, w: WorldBuilder): void {
  const rng = w.rng;
  const s = rng.pick(tb.streets);
  const innName = `${rng.pick(['Blue', 'Golden', 'Rusty', 'Silver'])} ${rng.pick(['Lantern', 'Pearl', 'Anchor', 'Stag'])} Inn`;
  const reg = tb.region();
  const lobby = tb.room({
    name: 'Lobby',
    desc: `This is the lobby of the ${innName}. A clerk dozes behind a polished counter.`,
    short: 'the inn lobby',
    kind: 'lobby',
    x: reg,
    y: 0,
    z: 0,
    indoors: true,
  });
  tb.oneWay(s, 'enter inn', lobby, false);
  tb.oneWay(lobby, 'out', s);
  const common = tb.room({
    name: 'Common Room',
    desc: `This is the common room of the ${innName}. Long tables fill the smoky room.`,
    short: 'the common room',
    kind: 'common',
    x: reg,
    y: -1,
    z: 0,
    indoors: true,
  });
  tb.link(lobby, 'n', common);
  const floors = rng.int(1, 3);
  // Mirror floors: only the headline names the floor, or (a guess) nothing does
  const identical = rng.chance(0.4);
  const guestDesc = `This is a guest room of the ${innName}. A narrow bed stands under a small window.`;
  let below = lobby;
  for (let f = 1; f <= floors; f++) {
    const floorWord = ORDINAL[f];
    const landing = tb.room({
      name: 'Landing',
      desc: identical
        ? `This is a landing in the ${innName}. Stairs lead up and down from here.`
        : `This is a landing on the ${floorWord} floor of the ${innName}. Stairs lead up and down from here.`,
      short: 'a landing',
      kind: 'landing',
      x: reg,
      y: 0,
      z: f,
      indoors: true,
    });
    tb.link(below, 'u', landing);
    below = landing;
    for (const side of ['e', 'w'] as TownDir[]) {
      const [dx] = VEC[side];
      const hall = tb.room({
        name: 'Hallway',
        desc: identical
          ? `This is a hallway of the ${innName}. A worn runner covers the floor.`
          : `This is a hallway on the ${floorWord} floor of the ${innName}. A worn runner covers the floor.`,
        short: 'a hallway',
        kind: 'hallway',
        x: reg + dx,
        y: 0,
        z: f,
        indoors: true,
      });
      tb.link(landing, side, hall);
      const guest = tb.room({
        name: 'Guest Room',
        desc: guestDesc,
        short: 'a guest room',
        kind: 'guest',
        x: reg + dx,
        y: -1,
        z: f,
        indoors: true,
      });
      tb.link(hall, 'n', guest, w.door());
    }
  }
  w.features.push(`inn with ${floors} ${identical ? 'word-identical' : 'headline-only'} floor(s)`);
}

/** A keep entered by "enter keep": a hall, look-alike corridors, twin Bedchambers behind "chamber" */
function keep(tb: TownBuilder, w: WorldBuilder): void {
  const rng = w.rng;
  const s = rng.pick(tb.streets);
  const reg = tb.region();
  const hall = tb.room({
    name: 'Keep Hall',
    desc: `This is the great hall of the keep of ${tb.townName}. Banners hang from the rafters.`,
    short: 'the great hall',
    kind: 'hall',
    x: reg,
    y: 0,
    z: 0,
    indoors: true,
  });
  tb.oneWay(s, 'enter keep', hall, false);
  tb.oneWay(hall, 'out', s);
  const n = rng.int(2, 4);
  let prev = hall;
  for (let i = 1; i <= n; i++) {
    const corridor = tb.room({
      name: 'Corridor',
      desc: 'This is a long stone corridor of the keep. Doors lead off it to the bedchambers.',
      short: 'a corridor',
      kind: 'corridor',
      x: reg + i,
      y: 0,
      z: 0,
      indoors: true,
    });
    tb.link(prev, 'e', corridor);
    prev = corridor;
    const bed = tb.room({
      name: 'Bedchamber',
      desc: 'This is a bedchamber of the keep, plain and square. A narrow bed stands against the wall.',
      short: 'a bedchamber',
      kind: 'chamber',
      x: reg + i,
      y: -1,
      z: 0,
      indoors: true,
    });
    tb.oneWay(corridor, 'chamber', bed);
    tb.oneWay(bed, 'out', corridor);
  }
  w.features.push(`keep with ${n} twin Bedchambers`);
}

/** A slope whose way back is not the reverse of the way down (sloped trails) */
function slope(tb: TownBuilder, w: WorldBuilder): void {
  const rng = w.rng;
  for (const s of rng.shuffle([...tb.streets])) {
    if (!tb.free(s.x, s.y, -1) || !tb.free(s.x, s.y + 1, -1)) continue;
    const path = tb.room({
      name: 'Steep Path',
      desc: 'A steep path slopes down the hillside below the town. Loose stones clatter underfoot.',
      short: 'a steep path',
      kind: 'slope',
      x: s.x,
      y: s.y,
      z: -1,
    });
    const bank = tb.room({
      name: 'Riverbank',
      desc: 'The river runs fast and brown past this muddy bank. Reeds grow thick at the water.',
      short: 'a riverbank',
      kind: 'slope',
      x: s.x,
      y: s.y + 1,
      z: -1,
    });
    tb.oneWay(s, 'd', path);
    tb.oneWay(path, 'n', s); // down from the street, north back up
    tb.link(path, 's', bank);
    w.features.push('one-way slope (d down, n back)');
    return;
  }
}

/** One town: a main street with a gate (or two), cross streets, and the rest */
function buildTown(w: WorldBuilder, town: number, small: boolean, shared: string[]): string[] {
  const rng = w.rng;
  const townName = rng.pick(TOWN_NAMES.filter((n) => !w.townNames.includes(n)));
  w.townNames.push(townName);
  const tb = new TownBuilder(w, town, townName);
  const len = small ? rng.int(4, 7) : rng.int(6, 10);
  const main = tb.street(tb.streetName(shared), 0, 0, 'e', len);
  const gate = (side: 'w' | 'e', next: WRoom, gx: number) => {
    const word = side === 'w' ? 'western' : 'eastern';
    const g = tb.room({
      name: side === 'w' ? 'Western Gate' : 'Eastern Gate',
      desc: `You stand at the ${word} gate of ${townName}. Beyond it the road leads out into open country.`,
      short: `the ${word} gate`,
      kind: 'gate',
      x: gx,
      y: 0,
      z: 0,
      areas: ['nonhex', 'beaten_path'],
    });
    tb.link(g, REVERSE[side], next);
    const hex = `0:${town * 12 + (side === 'w' ? 0 : 6)},${town * 5}`;
    g.exits.push({ cmd: side, dir: side, to: null, hex, listed: true });
    w.gates.push({ room: g.id, hex, out: side, back: REVERSE[side] });
  };
  gate('w', main[0], -1);
  if (rng.chance(small ? 0.2 : 0.45)) gate('e', main[main.length - 1], main.length);
  const crosses = small ? rng.int(0, 1) : rng.int(1, 3);
  const used = new Set<number>();
  for (let c = 0; c < crosses; c++) {
    const options = main.filter((r) => r.x >= 1 && r.x <= len - 2 && !used.has(r.x));
    if (options.length === 0) break;
    const from = rng.pick(options);
    used
      .add(from.x - 1)
      .add(from.x)
      .add(from.x + 1);
    const name = tb.streetName(shared);
    for (const d of rng.chance(0.3)
      ? (['n', 's'] as TownDir[])
      : [rng.pick(['n', 's'] as TownDir[])]) {
      const [, dy] = VEC[d];
      tb.street(name, from.x, from.y + dy, d, rng.int(2, small ? 4 : 6), from);
    }
  }
  if (rng.chance(small ? 0.5 : 0.8)) plaza(tb, w);
  if (rng.chance(0.6)) lane(tb, w);
  for (let i = rng.int(0, 2); i > 0; i--) alley(tb, w);
  const shops = new Set<string>();
  for (let i = rng.int(small ? 1 : 2, small ? 2 : 4); i > 0; i--) shop(tb, w, shops);
  if (!small && rng.chance(0.7)) inn(tb, w);
  if (rng.chance(small ? 0.3 : 0.6)) keep(tb, w);
  if (rng.chance(0.25)) slope(tb, w);
  return tb.streetNames;
}

/** A world for a seed: one town, half the time a second, smaller one */
export function generateWorld(seed: number): World {
  const w = new WorldBuilder(new Rng(seed));
  const names = buildTown(w, 0, false, []);
  if (w.rng.chance(0.5)) {
    w.features.push('second town');
    buildTown(w, 1, true, names);
  }
  return {
    seed,
    rooms: w.rooms,
    doors: w.doors,
    gates: w.gates,
    townNames: w.townNames,
    features: w.features,
  };
}

/** The exit of `room` a command takes, if any (directions by their short form) */
export function exitFor(room: WRoom, cmd: string): WExit | undefined {
  return room.exits.find((e) => e.cmd === cmd);
}
