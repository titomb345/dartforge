/**
 * Town map store — per-town room graphs laid out on a 3D grid.
 *
 * Layout model (corpus-validated, July 2026):
 *  - Cardinal moves (n/s/e/w) and u/d are grid-consistent in DartMUD towns
 *    (98%+ of round trips and coordinate revisits agree), so they are HARD
 *    placement constraints: a room reached by "e" sits one cell east.
 *  - Diagonal exits (ne/nw/se/sw) do NOT compose like vectors (confirmed:
 *    Tobermore "sw" ≠ "s"+"w") — they are graph shortcuts. A diagonal
 *    placement is only a HINT; it never overrides an occupied cell.
 *  - Named exits ("back", "out", "enter <thing>") are non-spatial links.
 *  - When a CARDINAL placement collides (two rooms, one cell), the map is
 *    STRETCHED: the occupant's structure — every placed room linked to it
 *    (stairs included) beyond the cut through the target cell, plus
 *    whatever that structure would land on — shifts one cell along the
 *    movement axis, vacating the natural cell so the new room lands
 *    exactly where the move says. Straight streets stay straight and axis
 *    order stays monotone along every walked link, while streets that
 *    merely cross the cut line stay put unless the moved structure would
 *    land on them (see stretchToVacate). A DIAGONAL arrival into an
 *    occupied cell stretches ONE component axis (a single shift already
 *    frees the cell) — chosen so the displaced occupant's own street moves
 *    as one piece — and the room still lands at its diagonal hint cell.
 *    Placements without a direction at all (u/d, floaters, named exits)
 *    are nudged to the nearest free cell instead. Links — not grid
 *    adjacency — drive pathfinding, so a displaced room stays walkable
 *    either way.
 *
 * Each town is keyed by the hex(es) it was entered from, so the hex map
 * can show which town you're in. z is the floor index (0 = entry level).
 */

import { joinBoxes, readBoxes, type RoomBoxes } from './demonBoxes';
import type { PortalLink } from './portals';
import {
  BOAT_ROOM_NAMES,
  LISTED_NAMED_EXITS,
  TOWN_DIR_VEC,
  TOWN_REVERSE,
  type TownDir,
  type TownRoomBlock,
} from './townParser';
import {
  ROOM_ICON_RULES,
  classifyRoomIcon,
  upgradeRoomIcon,
  type RoomIconType,
} from './mapMarkers';
import { addWays, readWays, remapWays, type TownWay } from './townDoorways';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TownRoom {
  id: number;
  name: string;
  descFirst: string;
  desc: string;
  x: number;
  y: number;
  z: number;
  /** Directions listed in the latest exits line */
  exits: TownDir[];
  /** Union of every direction this room has ever listed (exit sets vary
   *  with world state — portcullises, darkness — but never grow lies) */
  exitsEver: TownDir[];
  /** Directions that go through a door/gate */
  doorDirs: TownDir[];
  /** Doors standing open at the latest sighting (subset of doorDirs) */
  openDoorDirs: TownDir[];
  /** Each door's noun per direction at the latest sighting ("gate",
   *  "trapdoor" — see TownExits.doorNouns). Absent when the room has no
   *  door (and on rooms saved before door nouns were recorded). */
  doorNouns?: Partial<Record<TownDir, string>>;
  /** Non-directional exits the exits line lists ("out", "back", "path",
   *  "hole" — see TownExits.named) */
  namedExits: string[];
  /** A portal transit departed from or arrived at this room */
  portal: boolean;
  /**
   * Point-of-interest icon (bank, shop, inn, ...). Auto-classified from
   * the room's name/description; 'none' = user explicitly removed it
   * (auto must not re-add); null = unclassified.
   */
  icon: RoomIconType | 'none' | null;
  /** Confirmed connections: dir → destination room id */
  links: Partial<Record<TownDir, number>>;
  /** Confirmed non-directional connections: command → destination room id */
  namedLinks: Record<string, number>;
  visits: number;
  lastSeen: number;
  notes: string;
  /**
   * The game's number for this room (GMCP Room.Info `num`, see gmcpRoom.ts
   * and TownLocalizer.onRoomInfo): one number, one physical room. Two map
   * rooms with the same number are one room mapped twice; two rooms with
   * different numbers are two rooms however alike they read. Absent until
   * the player stands in the room when a Room.Info comes (and on maps saved
   * before GMCP).
   */
  num?: string;
  /**
   * The number has been confirmed: the engine stood in this room again,
   * on a later visit than the one that stamped it, and the game sent the
   * same number (TownLocalizer.onRoomInfo). A fresh stamp can sit on the
   * wrong look-alike (the engine believed a twin), so only a firm one may
   * move the position onto a twin or survive a different number. Absent
   * (not firm) on fresh stamps and on maps saved before it was recorded.
   */
  numFirm?: boolean;
  /**
   * How many times the game had renumbered its rooms (TownMapStore.renumbered)
   * when the game last sent this room's number: a number from before the
   * latest renumbering, not sent since, may be one the game no longer uses.
   * Absent for 0 (and on maps saved before it was recorded).
   */
  numEra?: number;
  /** The player's own name for the room ("My bedchamber"): shown and searched,
   *  never matched (that is `name`, the game's). Absent: none. */
  label?: string;
  /** Demon boxes seen here (demonBoxes.ts). Absent: none ever. */
  boxes?: RoomBoxes;
}

/** What a room is called: the player's own name, else the game's */
export const roomTitle = (room: TownRoom): string => room.label ?? room.name;

/** Longest name of one's own */
export const ROOM_LABEL_MAX = 40;

export interface Town {
  id: number;
  /** User-editable label (defaults to the entry room's name) */
  name: string;
  /**
   * Hex anchor memory: "island:q,r" → room id you land in when entering
   * from that hex (learned on entry AND on exit). This is what re-localizes
   * instantly on re-entry — town room names are far too generic for
   * fingerprint-only relocalization.
   */
  anchors: Record<string, number>;
  /** The doorways walked through, with the commands that go in and out
   *  (townDoorways.ts). The localizer never reads it. Absent until the
   *  first one (and on maps saved before they were recorded). */
  ways?: TownWay[];
  rooms: Map<number, TownRoom>;
  /** "x,y,z" → room id */
  grid: Map<string, number>;
  nextRoomId: number;
  /** Room seen first when entering from the wilderness */
  entryRoomId: number | null;
  /**
   * Where the player put the rooms by hand in the map editor: display cells
   * (see townDisplayLayout.ts), absent until the first edit, then one per
   * room that existed at that edit plus each room moved since. Display
   * only: the localizer works on x/y and never reads it, so arranging a map
   * cannot make the mapping any worse. A room without a cell here is drawn
   * beside a linked neighbor (applyManualLayout).
   */
  layout?: Map<number, { x: number; y: number }>;
  /** When the player last named it, and last arranged it:
   *  of two windows' maps the newer one's holds (mapJoin.ts) */
  namedAt?: number;
  arrangedAt?: number;
}

export interface TownPos {
  townId: number;
  roomId: number;
}

export interface TownWalkStep {
  /** Command to send ("n", "u", "back", ...) */
  cmd: string;
  toRoomId: number;
}

/** What a structural merge did (mergeTowns returns null when it refused) */
export interface TownMergeResult {
  /** Rooms in the moved link component */
  moved: number;
  /** ... that were rooms the target already had */
  fused: number;
  /** ... that were new to the target: copied into it, or (same-town merge)
   *  moved beside their aligned neighbors */
  placed: number;
  /** Where each room of the moved component is now */
  rooms: ReadonlyMap<number, number>;
}

/** Where one character stands on a map several share (TownMapStore.places) */
export interface TownPlace {
  pos: TownPos | null;
  teleportReturn: TownPos | null;
}

/** What joining two characters' maps knows beyond the rooms (mapJoin.ts) */
export interface TownMergeOptions {
  /** The pair is one room for certain (see mergeTowns) */
  sameSeed?: boolean;
  /** The target's room that is this very room (one map was copied from the
   *  other), if known: rooms the walk did not reach are matched by it */
  twin?: (r: TownRoom) => number | undefined;
  /** `from` is of another map, which may be a copy of this one: visits are not
   *  added up, and icons the player chose there are kept */
  otherMap?: boolean;
}

/** How TownMapStore.fusePlan / fuseRooms treat a contradiction (see fusePlan) */
export interface FuseOptions {
  strict?: boolean;
  /** Fold the pair alone, none of their neighbors (see fusePlan) */
  alone?: boolean;
  /** The player says the two are one room: only their names must agree, and
   *  links the merge shows to be slips go (see fuseByHand) */
  byHand?: boolean;
}

const gridKey = (x: number, y: number, z: number) => `${x},${y},${z}`;

/** The ids a room links to, directional and named */
function linkedIds(r: TownRoom): number[] {
  const ids: number[] = [];
  for (const id of Object.values(r.links)) if (id !== undefined) ids.push(id);
  for (const id of Object.values(r.namedLinks)) ids.push(id);
  return ids;
}

/** Did the player choose the room's icon (or none)? */
export const ownIcon = (r: TownRoom): boolean =>
  r.icon !== null && r.icon !== classifyRoomIcon(r.name, r.desc);

/** Two rooms' notes as one: both kept, a note the other already holds once */
function joinNotes(keep: string, add: string): string {
  const a = keep.trim();
  const b = add.trim();
  if (!b || a === b || a.split('\n').includes(b)) return keep;
  if (!a) return add;
  return `${keep}\n${add}`;
}

/**
 * Room `into` takes `from`'s game room number when it has none, and a
 * number the two share is firm when either's is, and as recent as either's
 * (folds and merges: the rooms were one all along)
 */
function takeNum(into: TownRoom, from: TownRoom): void {
  if (!from.num) return;
  if (!into.num) {
    into.num = from.num;
    if (from.numFirm) into.numFirm = true;
    else delete into.numFirm;
    if (from.numEra) into.numEra = from.numEra;
    else delete into.numEra;
  } else if (into.num === from.num) {
    if (from.numFirm) into.numFirm = true;
    if ((from.numEra ?? 0) > (into.numEra ?? 0)) into.numEra = from.numEra;
  }
}

/**
 * Remove a town's boat rooms (BOAT_ROOM_NAMES) and every room linked with
 * them that links with no other room, until none is left: a galley's lower
 * deck goes with its Oar Deck, while the dock (linked with its street)
 * stays. Links into a removed room, anchors on it and the entry room are
 * dropped with it. Returns the number of rooms removed.
 */
function cutBoatRooms(town: Town): number {
  const cut = new Set<number>();
  for (const r of town.rooms.values()) if (BOAT_ROOM_NAMES.has(r.name)) cut.add(r.id);
  if (cut.size === 0) return 0;
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of town.rooms.values()) {
      if (cut.has(r.id)) continue;
      const out = linkedIds(r);
      const touchesCut = out.some((id) => cut.has(id));
      let touchesKept = out.some((id) => !cut.has(id) && town.rooms.has(id));
      let linkedFromCut = false;
      for (const o of town.rooms.values()) {
        if (o.id === r.id || !linkedIds(o).includes(r.id)) continue;
        if (cut.has(o.id)) linkedFromCut = true;
        else touchesKept = true;
      }
      if ((touchesCut || linkedFromCut) && !touchesKept) {
        cut.add(r.id);
        grew = true;
      }
    }
  }
  for (const id of cut) {
    const r = town.rooms.get(id)!;
    town.rooms.delete(id);
    const key = gridKey(r.x, r.y, r.z);
    if (town.grid.get(key) === id) town.grid.delete(key);
  }
  for (const r of town.rooms.values()) {
    for (const [dir, id] of Object.entries(r.links) as [TownDir, number][]) {
      if (cut.has(id)) delete r.links[dir];
    }
    for (const [cmd, id] of Object.entries(r.namedLinks)) {
      if (cut.has(id)) delete r.namedLinks[cmd];
    }
  }
  for (const [anchor, id] of Object.entries(town.anchors)) {
    if (cut.has(id)) delete town.anchors[anchor];
  }
  remapWays(town, (w) => (cut.has(w.roomId) ? null : w));
  if (town.entryRoomId !== null && cut.has(town.entryRoomId)) town.entryRoomId = null;
  return cut.size;
}

/** Every direction, in the fixed order merges walk links (deterministic) */
const ALL_DIRS: TownDir[] = ['n', 'e', 's', 'w', 'u', 'd', 'ne', 'nw', 'se', 'sw'];
const DIRECTIONS: ReadonlySet<string> = new Set(ALL_DIRS);

/** A room's walked directional links as [direction, room id], in ALL_DIRS
 *  order. Link components and merge placement both follow exactly these. */
function directionalLinks(r: TownRoom): [TownDir, number][] {
  const out: [TownDir, number][] = [];
  for (const dir of ALL_DIRS) {
    const id = r.links[dir];
    if (id !== undefined) out.push([dir, id]);
  }
  return out;
}

/** Have the two listed the same exits (over all sightings)? */
function sameExits(a: TownRoom, b: TownRoom): boolean {
  const eb = new Set(b.exitsEver);
  return new Set(a.exitsEver).size === eb.size && a.exitsEver.every((d) => eb.has(d));
}

/** Component cardinal axes of each diagonal, [vertical, horizontal] */
const DIAG_COMPONENTS: Partial<Record<TownDir, [TownDir, TownDir]>> = {
  ne: ['n', 'e'],
  nw: ['n', 'w'],
  se: ['s', 'e'],
  sw: ['s', 'w'],
};

/** Lighting sentences change with the time of day — one definition shared
 *  by descKey (global strip) and stableSentenceCandidates (per-sentence).
 *  Deliberately broad: it also strips "It is raining." / "It is snowing."
 *  (and ~10 rooms' "It is ..." identity prose, which costs nothing) — a
 *  narrower lighting list would have to move those weather lines into
 *  AMBIENT_SENTENCE. */
const LIGHTING_SENTENCE = 'It is [^.]{1,60}\\.';

/**
 * World-state sentences that come and go on a room whose prose otherwise
 * never changes — closed vocabularies mined from both corpora (whitespace
 * collapsed):
 *  - the weather line, always the description's LAST sentence: "The air is
 *    quite warm/humid/chilly/dry." (MUSH 29,525 / 19,671 / 15,072 / 4,381;
 *    no other value exists). Other "The air is ..." sentences ("very moist
 *    here", "freezing cold, but the view is incredible") are room prose and
 *    stay.
 *  - temple portal fire, present only while the portal is active: "A sheet
 *    of silvery-white fire fills the [north ]portal[ and the west
 *    portal]." (Forecourt, Cloister Garth, Portal Chamber).
 * Each is PRESENT or ABSENT, never swapped for another sentence, so the
 * volatile-prose learner (one swapped sentence) can never learn the portal
 * line, nor weather appearing or clearing; and at the end of the text the
 * suffix tolerance doesn't absorb them either. Left in, one room disagreed
 * with itself across portal activations and seasons (portal fire alone:
 * 856 of the legacy replay's 1,616 description disagreements) — Market
 * blocks carrying "The air is quite chilly." against stored descriptions
 * without it became desc floaters, and Garrison Road / Bailey moves were
 * swallowed as re-prints of the wrong segment.
 */
const AMBIENT_SENTENCE =
  'The air is quite (?:warm|humid|chilly|dry)\\.|A sheet of silvery-white fire fills the (?:[a-z]+ )?portal(?: and the [a-z]+ portal)*\\.';
const AMBIENT_SENTENCE_ANYWHERE = new RegExp('\\b(?:' + AMBIENT_SENTENCE + ')', 'g');
const AMBIENT_SENTENCE_WHOLE = new RegExp('^(?:' + AMBIENT_SENTENCE + ')$');
const LIGHTING_SENTENCE_ANYWHERE = new RegExp('\\b' + LIGHTING_SENTENCE, 'g');

/**
 * descKey and splitSentences results by text. A room's description comes
 * back on every sighting, and one block compared it several times over
 * (reprint test, description agreement, headlines, volatile prose): each
 * time several regex passes over the whole text. Both are pure, so a
 * remembered result is the same result. Bounded: emptied when full.
 */
const descKeys = new Map<string, string>();
const sentenceLists = new Map<string, readonly string[]>();
const TEXT_MEMO_MAX = 1024;
function remember<T>(memo: Map<string, T>, text: string, value: T): void {
  if (memo.size >= TEXT_MEMO_MAX) memo.clear();
  memo.set(text, value);
}

/**
 * Canonical description for identity comparison: lighting (time of day) and
 * ambient world-state sentences stripped, whitespace collapsed. What
 * survives is the room's stable prose — which tells same-fingerprint twins
 * apart (the Eris market plaza: identical "Market" name and exits, but "the
 * northern edge" vs "the western side" mid-description). Too-short results
 * are unusable: comparing them proves nothing, so callers must check
 * descUsable() first.
 */
export function descKey(desc: string): string {
  let key = descKeys.get(desc);
  if (key === undefined) {
    key = desc
      .replace(LIGHTING_SENTENCE_ANYWHERE, '')
      .replace(/\s+/g, ' ')
      .replace(AMBIENT_SENTENCE_ANYWHERE, '')
      .replace(/\s+/g, ' ')
      .trim();
    remember(descKeys, desc, key);
  }
  return key;
}

const DESC_KEY_MIN = 20;

export function descUsable(desc: string): boolean {
  return descKey(desc).length >= DESC_KEY_MIN;
}

/** Split prose into normalized sentences (whitespace collapsed). Shared
 *  (remembered) lists: read them, never change them. */
function splitSentences(text: string): readonly string[] {
  let list = sentenceLists.get(text);
  if (list === undefined) {
    list = text
      .replace(/\s+/g, ' ')
      .trim()
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    remember(sentenceLists, text, list);
  }
  return list;
}

/** Sentences too short to be meaningful volatile-prose evidence, plus the
 *  lighting and ambient sentences descKey already handles (kept, a
 *  chilly↔warm weather swap wasted two of the 64 learned-sentence slots
 *  per pair). */
const LIGHTING_SENTENCE_START = new RegExp('^' + LIGHTING_SENTENCE);
function stableSentenceCandidates(text: string): string[] {
  return splitSentences(text).filter(
    (s) => s.length >= 20 && !LIGHTING_SENTENCE_START.test(s) && !AMBIENT_SENTENCE_WHOLE.test(s)
  );
}

/** Max learned volatile sentences kept (and serialized) */
const VOLATILE_MAX = 64;
/** Max unpromoted alternation pairs tracked */
const VOLATILE_PENDING_MAX = 200;

export function hexAnchorKey(island: number, q: number, r: number): string {
  return `${island}:${q},${r}`;
}

/** The hex a town anchor key names (hexAnchorKey), or null for a malformed key */
export function parseHexAnchor(key: string): { island: number; q: number; r: number } | null {
  const m = /^(\d+):(-?\d+),(-?\d+)$/.exec(key);
  return m ? { island: Number(m[1]), q: Number(m[2]), r: Number(m[3]) } : null;
}

/**
 * A command that steps into a portal ("enter portal", "enter n portal"). Never a named exit: a working portal prints its
 * transit line (TownLocalizer.onPortalTransit) and lands in another town,
 * so a portal command that a room block "answered" had failed — every
 * portal named link in the corpus replay was one (Forecourt -[enter
 * portal]-> a phantom Market).
 */
export function isPortalCommand(cmd: string): boolean {
  return /\bportal\b/.test(cmd);
}

/**
 * Named exits a walk can never take as a plain step: portal commands (see
 * isPortalCommand; entering also needs an "activate" first, and the transit
 * cancels the walk) and boats, whose deck is only there while it is docked
 * ("board galley" fails once it sails; "enter galley" is the same trip).
 */
const UNWALKABLE_NAMED_RE =
  /^(?:board|disembark)\b|^enter (?:\w+ )?(?:galley|ship|boat|ferry|barge|raft|skiff|longship|vessel)$/;
export function walkableNamed(cmd: string): boolean {
  return !isPortalCommand(cmd) && !UNWALKABLE_NAMED_RE.test(cmd);
}

/** The steps a walk can take from a room */
function walkSteps(room: TownRoom): TownWalkStep[] {
  const steps: TownWalkStep[] = [];
  for (const [dir, dest] of Object.entries(room.links) as [TownDir, number][]) {
    if (room.exitsEver.length > 0 && !room.exitsEver.includes(dir)) continue;
    steps.push({ cmd: dir, toRoomId: dest });
  }
  for (const [cmd, dest] of Object.entries(room.namedLinks)) {
    if (walkableNamed(cmd)) steps.push({ cmd, toRoomId: dest });
  }
  return steps;
}

/** A room's door-noun field from a sighting: present only when the exits
 *  line lists a door, so rooms without one (and saves from before door
 *  nouns were recorded) carry no field at all. */
function doorNounsOf(block: TownRoomBlock): Pick<TownRoom, 'doorNouns'> {
  const nouns = block.exits.doorNouns;
  return nouns && Object.keys(nouns).length > 0 ? { doorNouns: { ...nouns } } : {};
}

/**
 * Exits-line ground truth on a recorded link: walking `dir` out of `from`
 * requires `from` to have EVER listed that exit, and `to` to have EVER
 * listed the way back (unless `to` offers named exits — "out"-style
 * returns). A link violating either side is a queue-desync scar, not
 * geometry: an unrecognized soft move failure shifts the FIFO and the next
 * block gets linked in the DEAD move's direction (Soriktos: the Blue
 * Pearl's one-exit Garden Courtyard wired west of the Salon). exitsEver is
 * the union of all sightings, so world-state truncation (portcullis,
 * darkness) only bites rooms sighted exclusively in that state — and a
 * wrongly severed link re-forms on the next real walk.
 *
 * Not every way back is the opposite direction, though: the stairs east and
 * west out of the theater's foyer (Segliz) both lead up to one balcony, whose
 * northwest and northeast lead down again. See bentWayBack.
 */
export function linkContradicted(from: TownRoom, dir: TownDir, to: TownRoom): boolean {
  if (from.exitsEver.length > 0 && !from.exitsEver.includes(dir)) return true;
  return (
    to.exitsEver.length > 0 &&
    !to.exitsEver.includes(TOWN_REVERSE[dir]) &&
    to.namedExits.length === 0 &&
    !bentWayBack(from, to)
  );
}

/**
 * Does an exit of `to` lead back to `from` that is no straight way back? That
 * is so when the opposite of that exit does not lead out of `from` to `to`:
 * the balcony's northwest leads to the foyer, but southeast of the foyer is
 * the auditorium. (A scar has no such proof: a dead `w` with a real `s` behind
 * it files the room to the south as the one to the west, and that room's `n`
 * is the way back from a move south, which `link` has recorded as such.)
 */
export function bentWayBack(from: TownRoom, to: TownRoom): boolean {
  return (Object.entries(to.links) as [TownDir, number][]).some(([back, id]) => {
    if (id !== from.id || !to.exitsEver.includes(back)) return false;
    return from.links[TOWN_REVERSE[back]] !== to.id;
  });
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export class TownMapStore {
  towns = new Map<number, Town>();
  nextTownId = 0;
  pos: TownPos | null = null;
  /** Nudge counter — collisions resolved by nearest-free-cell (diagnostics) */
  nudges = 0;
  /** Stretch counter — collisions resolved by shifting the map (diagnostics) */
  stretches = 0;
  /**
   * Portal destination memory: "townId:roomId:dirWord" of the room a portal
   * was stepped into (dirWord '*' when the transit line names no direction)
   * → the room it delivered to. This is the hex map's anchor idea applied
   * to portals: every temple Forecourt looks identical, so entry matching
   * is hopelessly ambiguous — but WHICH portal was stepped through is not.
   * Without it, every hub transit spawned a fresh fragment town that later
   * merge-scarred the real town with desc-divergent duplicates.
   */
  portalDests = new Map<string, TownPos>();
  /** The characters seen lighting a portal themselves (portals.ts), names
   *  in lower case: trips take portals for these only */
  portalUsers = new Set<string>();
  /**
   * Teleport return memory: the room the last messaged teleport (plane
   * shift, temple pool — see TownLocalizer.onTeleport) departed from.
   * These teleports are two-way: `plane shift` in the OOC Entry Hall returns
   * the player to the city entrance they left (every DF pair: Eris -> Eris,
   * Soriktos -> Soriktos), the Cave of Spirits' pool to the Sanctum it was
   * entered from — so the next teleport arriving in a room matching this one
   * lands on it. One slot covers both legs: shifting in remembers the
   * entrance, shifting back remembers the hall. Persisted, so a login inside
   * the OOC realm still finds the way back.
   */
  teleportReturn: TownPos | null = null;
  /**
   * Where each character using this map was last (sharedMap.ts): `pos` and
   * `teleportReturn` are those of the one playing. They follow every merge,
   * so a character comes back to the right room after another one's walking
   * changed the map.
   */
  places = new Map<string, TownPlace>();
  /**
   * How many times a session saw the game renumber its rooms (a reboot:
   * rooms that fit their message came back with new numbers, and none with
   * its old one; see TownLocalizer.onRoomInfo). Saved with the map, so a
   * later session still knows which numbers predate it (TownRoom.numEra).
   */
  renumbered = 0;
  /**
   * Learned VOLATILE prose: sentences that swap with world state (time of
   * day) inside otherwise-identical descriptions — "The market is active
   * with shoppers..." alternating with "...mostly empty except for a few
   * adventurers..." (the Eris market cycles through six such variants).
   * These defeat the description tiebreaker: the same room reads as a
   * desc-DISAGREEING twin across an hour boundary, and the disagreement
   * veto then duplicates it. Learning: a positively-identified revisit
   * (confirmed link / look re-print) whose desc differs in EXACTLY one
   * swapped sentence records the pair; a pair witnessed on 2+ DIFFERENT
   * rooms promotes both sentences. World-state prose is shared across
   * rooms by nature; twin-distinguishing prose is room-specific — that
   * asymmetry is what makes the promotion safe.
   */
  volatileSentences = new Set<string>();
  private volatilePending = new Map<string, Set<number>>();

  get(townId: number): Town | undefined {
    return this.towns.get(townId);
  }

  room(pos: TownPos | null): TownRoom | undefined {
    if (!pos) return undefined;
    return this.towns.get(pos.townId)?.rooms.get(pos.roomId);
  }

  /**
   * The town (and room) an anchor key leads into. setAnchor keeps keys
   * unique, but saves from before it can hold one key in several towns (the
   * corpus replay ended with 6: "0:7,5" in Eris, Tobermore's Servants
   * Quarters and a cave; "0:8,10" in three swamp towns) — so with the block
   * in hand, a holder whose anchor room matches it wins: strictly (name +
   * exits) first, then by name, else the first holder. The first holder by
   * id used to win outright, and a mismatch there sent the entry on to the
   * global match, ambiguous at twin-heavy entrances (a fragment town).
   */
  findTownByAnchor(
    anchor: string,
    block?: TownRoomBlock
  ): { town: Town; roomId: number } | undefined {
    let first: { town: Town; roomId: number } | undefined;
    let byName: { town: Town; roomId: number } | undefined;
    for (const town of this.towns.values()) {
      const roomId = town.anchors[anchor];
      const room = roomId !== undefined ? town.rooms.get(roomId) : undefined;
      if (!room) continue;
      const hit = { town, roomId: room.id };
      if (!block || this.matchesStrict(room, block)) return hit;
      if (!byName && this.matches(room, block)) byName = hit;
      first ??= hit;
    }
    return byName ?? first;
  }

  createTown(defaultName: string): Town {
    const town: Town = {
      id: this.nextTownId++,
      name: defaultName,
      anchors: {},
      rooms: new Map(),
      grid: new Map(),
      nextRoomId: 0,
      entryRoomId: null,
    };
    this.towns.set(town.id, town);
    return town;
  }

  /**
   * Remember "entering from this hex lands in this room". One hex leads into
   * one place, so the key moves here from any other town holding it (last
   * writer wins): left in place, a key learned twice — through hex
   * mislocalization, island churn, or a stale login position — kept
   * flip-flopping between towns (Bone
   * Pit / Cove), and findTownByAnchor read whichever town came first.
   */
  setAnchor(town: Town, anchor: string, roomId: number): void {
    for (const other of this.towns.values()) {
      if (other !== town) delete other.anchors[anchor];
    }
    town.anchors[anchor] = roomId;
  }

  /** The towns recorded as entered from a hex */
  townsAtHex(anchor: string): Town[] {
    return [...this.towns.values()].filter(
      (t) => t.anchors[anchor] !== undefined || t.ways?.some((w) => w.hex === anchor)
    );
  }

  /** The hex leads into no town (the towns keep their rooms) */
  forgetHex(anchor: string): void {
    for (const town of this.townsAtHex(anchor)) {
      delete town.anchors[anchor];
      remapWays(town, (w) => (w.hex === anchor ? null : w));
    }
  }

  /**
   * The hex map joined island `from` into `into`, moving its hexes by
   * (dq, dr) (HexMapStore.onIslandsMerged): anchors on `from` follow. Left
   * behind they named an island that no longer exists, so entering from
   * that hex, or leaving by that room, was no longer known. An anchor
   * already on the hex it moves to stays.
   */
  rekeyAnchors(from: number, into: number, dq: number, dr: number): void {
    const taken = new Set<string>();
    for (const town of this.towns.values()) for (const key in town.anchors) taken.add(key);
    for (const town of this.towns.values()) {
      for (const [key, roomId] of Object.entries(town.anchors)) {
        const hex = parseHexAnchor(key);
        if (!hex || hex.island !== from) continue;
        delete town.anchors[key];
        const moved = hexAnchorKey(into, hex.q + dq, hex.r + dr);
        if (taken.has(moved)) continue;
        town.anchors[moved] = roomId;
        taken.add(moved);
      }
      remapWays(town, (w) => {
        const hex = parseHexAnchor(w.hex);
        if (!hex || hex.island !== from) return w;
        return { ...w, hex: hexAnchorKey(into, hex.q + dq, hex.r + dr) };
      });
    }
  }

  /** The hex map was cleared: no hex the towns name exists any more (a new
   *  map counts its hexes from another starting point) */
  forgetHexes(): void {
    for (const town of this.towns.values()) {
      town.anchors = {};
      delete town.ways;
    }
  }

  /** Remember the position as `character`'s */
  keepPlace(character: string): void {
    this.places.set(character, { pos: this.pos, teleportReturn: this.teleportReturn });
  }

  /** Go on from where `character` was (nowhere known: no position) */
  takePlace(character: string): void {
    const place = this.places.get(character);
    this.pos = place?.pos ?? null;
    this.teleportReturn = place?.teleportReturn ?? null;
  }

  private movePlaces(move: (p: TownPos) => TownPos | null): void {
    for (const place of this.places.values()) {
      if (place.pos) place.pos = move(place.pos);
      if (place.teleportReturn) place.teleportReturn = move(place.teleportReturn);
    }
  }

  /**
   * Take over every town of `other` (another character's map, which must not
   * be used afterwards) as towns of their own; joining them with the ones
   * here is mapJoin.ts's. `rekey` turns its hex anchors into this map's
   * (null: that hex is not on it). `character`'s position comes along.
   * Returns the adopted towns.
   */
  adopt(other: TownMapStore, rekey: (hex: string) => string | null, character: string): Town[] {
    const ids = new Map<number, number>();
    const adopted: Town[] = [];
    for (const town of other.towns.values()) {
      const id = this.nextTownId++;
      ids.set(town.id, id);
      const anchors: Record<string, number> = {};
      for (const [key, roomId] of Object.entries(town.anchors)) {
        const moved = rekey(key);
        if (moved !== null) anchors[moved] = roomId;
      }
      town.id = id;
      town.anchors = anchors;
      remapWays(town, (w) => {
        const hex = rekey(w.hex);
        return hex === null ? null : { ...w, hex };
      });
      this.towns.set(id, town);
      adopted.push(town);
    }
    const moved = (p: TownPos | null): TownPos | null => {
      const townId = p ? ids.get(p.townId) : undefined;
      return p && townId !== undefined ? { townId, roomId: p.roomId } : null;
    };
    for (const [key, dest] of other.portalDests) {
      const [townId, roomId, dirWord] = key.split(':');
      const from = moved({ townId: Number(townId), roomId: Number(roomId) });
      const to = moved(dest);
      if (from && to) this.portalDests.set(`${from.townId}:${from.roomId}:${dirWord}`, to);
    }
    for (const name of other.portalUsers) this.portalUsers.add(name);
    for (const s of other.volatileSentences) {
      if (this.volatileSentences.size < VOLATILE_MAX) this.volatileSentences.add(s);
    }
    this.places.set(character, {
      pos: moved(other.pos),
      teleportReturn: moved(other.teleportReturn),
    });
    return adopted;
  }

  deleteTown(townId: number): void {
    this.towns.delete(townId);
    this.movePlaces((p) => (p.townId === townId ? null : p));
    if (this.pos?.townId === townId) this.pos = null;
    if (this.teleportReturn?.townId === townId) this.teleportReturn = null;
    for (const [key, dest] of this.portalDests) {
      if (dest.townId === townId || key.startsWith(`${townId}:`)) this.portalDests.delete(key);
    }
  }

  // -------------------------------------------------------------------------
  // Portal destination memory
  // -------------------------------------------------------------------------

  private portalKey(from: TownPos, dirWord: string | null): string {
    return `${from.townId}:${from.roomId}:${dirWord ?? '*'}`;
  }

  setPortalDest(from: TownPos, dirWord: string | null, dest: TownPos): void {
    this.portalDests.set(this.portalKey(from, dirWord), dest);
  }

  getPortalDest(from: TownPos, dirWord: string | null): TownPos | undefined {
    return this.portalDests.get(this.portalKey(from, dirWord));
  }

  /** Every portal whose two ends are on the map */
  portalLinks(): PortalLink[] {
    const links: PortalLink[] = [];
    for (const [key, to] of this.portalDests) {
      const [townId, roomId, word] = key.split(':');
      const from = { townId: Number(townId), roomId: Number(roomId) };
      if (!this.room(from) || !this.room(to)) continue;
      links.push({ from, dir: word === '*' ? null : word, to });
    }
    return links;
  }

  renameTown(townId: number, name: string): void {
    const town = this.towns.get(townId);
    if (!town) return;
    town.name = name;
    town.namedAt = Date.now();
  }

  clear(): void {
    this.towns.clear();
    this.nextTownId = 0;
    this.pos = null;
    this.nudges = 0;
    this.stretches = 0;
    this.portalDests.clear();
    this.teleportReturn = null;
    this.places.clear();
    this.renumbered = 0;
    this.volatileSentences.clear();
    this.volatilePending.clear();
  }

  // -------------------------------------------------------------------------
  // Room creation & placement
  // -------------------------------------------------------------------------

  /**
   * Create a room from a parsed block at/near (x,y,z). When `via` is the
   * direction that was walked to reach the room, an occupied cell is
   * resolved by STRETCHING the map so the new room always lands exactly at
   * (x,y,z): one shift along the movement axis for a cardinal arrival, one
   * shift along a single component axis for a diagonal (see
   * stretchToVacate). Without a lateral `via` (u/d, floaters, named exits)
   * the room is nudged to the nearest free cell instead (grid position is
   * presentation; links carry connectivity).
   */
  addRoom(
    town: Town,
    block: TownRoomBlock,
    x: number,
    y: number,
    z: number,
    now: number,
    via?: TownDir
  ): TownRoom {
    let spot = { x, y };
    const vec = via !== undefined ? TOWN_DIR_VEC[via] : undefined;
    const diag = via !== undefined ? DIAG_COMPONENTS[via] : undefined;
    const occupied = town.grid.has(gridKey(x, y, z));
    if (occupied && vec && vec[2] === 0) {
      this.stretchToVacate(town, { x, y, z }, via!);
    } else if (occupied && diag) {
      // Diagonal arrival: a single shift along one axis already vacates the
      // hint cell, so stretch only ONE component axis (stretching both
      // spread the map an extra cell in each direction on every diagonal
      // collision). Pick the axis perpendicular to the occupant's own
      // linked run: a vertical stretch moves its whole row as one piece, a
      // horizontal one its whole column — so its street stays intact
      // instead of having the new room wedged into the middle of it.
      const occupant = town.rooms.get(town.grid.get(gridKey(x, y, z))!);
      const runsEW = occupant?.links.e !== undefined || occupant?.links.w !== undefined;
      const runsNS = occupant?.links.n !== undefined || occupant?.links.s !== undefined;
      const [vertical, horizontal] = diag;
      this.stretchToVacate(town, { x, y, z }, runsNS && !runsEW ? horizontal : vertical);
    } else {
      spot = this.findFreeCell(town, x, y, z);
      if (spot.x !== x || spot.y !== y) this.nudges++;
    }
    const room: TownRoom = {
      id: town.nextRoomId++,
      name: block.name,
      descFirst: block.descFirst,
      desc: block.desc,
      x: spot.x,
      y: spot.y,
      z,
      exits: block.exits.dirs,
      exitsEver: [...block.exits.dirs],
      doorDirs: block.exits.doorDirs,
      openDoorDirs: block.exits.openDoorDirs,
      ...doorNounsOf(block),
      namedExits: block.exits.named,
      portal: false,
      icon: classifyRoomIcon(block.name, block.desc),
      links: {},
      namedLinks: {},
      visits: 1,
      lastSeen: now,
      notes: '',
    };
    town.rooms.set(room.id, room);
    town.grid.set(gridKey(room.x, room.y, room.z), room.id);
    return room;
  }

  /**
   * Vacate `target` (a cell on floor target.z) for a lateral arrival by
   * shifting the occupant's STRUCTURE one cell along `dir`. The cut is the
   * line through `target` across the movement axis; the structure is every
   * PLACED room reachable from the occupant over directional links
   * (cardinal, u/d and diagonal, followed either way: a one-way passage
   * ties its room on as firmly as a two-way one) without crossing back over
   * the cut — plus, transitively, the structure of any room a shifted room
   * would land on (collision closure), so no shifted room ever lands on one
   * that stays. By construction:
   *  - every shifted room is at/beyond the cut and the from-room is strictly
   *    before it, so the from-room never moves, and nothing lands on
   *    `target` (it would have to start before the cut) while the occupant
   *    leaves it: the cell is free afterward;
   *  - a link changes only where it joins a shifted room to one before the
   *    cut: a subset of the links the half-plane shift distorted;
   *  - linked stairs move with both their floors and stay aligned, while a
   *    floor, a street or a link component that is not linked to the
   *    occupant stays where it is, unless the moved structure would land
   *    on it (the closure then carries it, with its own structure beyond
   *    the cut).
   * The occupant and every landing cell are looked up on their own floor,
   * so callers pass the arrival's floor in target.z: on an upper floor a
   * lookup on floor 0 seeds the wrong room or none, and the new room is
   * then written over the occupant's grid entry (two rooms, one cell).
   * The half-plane shift this replaced moved every placed room beyond the
   * cut, on every floor and in every link component, so each collision
   * opened a gap line through every street it crossed, and nothing ever
   * closed one (a third of a town's n/s/e/w links were two cells long). Frozen-corpus replay, 39
   * collisions under either rule (37 of them the same; the layouts differ,
   * so a few cells are taken by other rooms): rooms shifted 1,419 -> 1,133,
   * stretches reaching 2+ floors 23 -> 14, exact links lengthened 148 -> 82
   * (the Soriktos stables' "Byre":
   * 67 rooms on 3 floors and 14 links -> 6 rooms and 2 links); end state
   * 82.6% -> 90.0% exact cardinal links with localization identical. That
   * needs graph-lockstep merges (mergeTowns): under the old translated-cell
   * fusion the changed coordinates fused merge copies onto other twins
   * (raw-line replay: 18 more wrong-room assignments, 17 of them walks out
   * of three merge copies wired to the wrong Market and Garrison Road
   * twins).
   * Only rooms present in town.grid move — during relayout the not-yet-
   * placed rooms keep their stale coords untouched.
   */
  private stretchToVacate(
    town: Town,
    target: { x: number; y: number; z: number },
    dir: TownDir
  ): void {
    const vec = TOWN_DIR_VEC[dir];
    if (!vec || vec[2] !== 0) return;
    const [dx, dy] = vec;
    const isPlaced = (r: TownRoom | undefined): r is TownRoom =>
      r !== undefined && town.grid.get(gridKey(r.x, r.y, r.z)) === r.id;
    const seed = town.grid.get(gridKey(target.x, target.y, target.z));
    if (seed === undefined || !isPlaced(town.rooms.get(seed))) return;
    const beyond = (r: TownRoom) =>
      dx === 1
        ? r.x >= target.x
        : dx === -1
          ? r.x <= target.x
          : dy === 1
            ? r.y >= target.y
            : r.y <= target.y;
    // Undirected adjacency over the placed rooms' directional links: an
    // incoming link ties a room to the structure as firmly as its own
    const adjacent = new Map<number, number[]>();
    const join = (a: number, b: number) => {
      let list = adjacent.get(a);
      if (!list) adjacent.set(a, (list = []));
      list.push(b);
    };
    for (const id of town.grid.values()) {
      const r = town.rooms.get(id);
      if (!isPlaced(r)) continue;
      for (const [, n] of directionalLinks(r)) {
        if (n === r.id || !isPlaced(town.rooms.get(n))) continue;
        join(r.id, n);
        join(n, r.id);
      }
    }
    // One flood computes both closures: a room joins through a link to a
    // room already in the set (staying beyond the cut), or because a room
    // in the set would land on it (which is always beyond the cut too)
    const shifted = new Set<number>([seed]);
    const stack = [seed];
    while (stack.length > 0) {
      const r = town.rooms.get(stack.pop()!)!;
      const landsOn = town.grid.get(gridKey(r.x + dx, r.y + dy, r.z));
      if (landsOn !== undefined && !shifted.has(landsOn) && isPlaced(town.rooms.get(landsOn))) {
        shifted.add(landsOn);
        stack.push(landsOn);
      }
      for (const n of adjacent.get(r.id) ?? []) {
        if (shifted.has(n) || !beyond(town.rooms.get(n)!)) continue;
        shifted.add(n);
        stack.push(n);
      }
    }
    const rooms = [...shifted].map((id) => town.rooms.get(id)!);
    for (const r of rooms) town.grid.delete(gridKey(r.x, r.y, r.z));
    for (const r of rooms) {
      r.x += dx;
      r.y += dy;
      town.grid.set(gridKey(r.x, r.y, r.z), r.id);
    }
    this.stretches++;
  }

  /** Nearest free cell to (x,y) on floor z — ring search, radius ≤ 6. */
  private findFreeCell(town: Town, x: number, y: number, z: number): { x: number; y: number } {
    if (!town.grid.has(gridKey(x, y, z))) return { x, y };
    for (let radius = 1; radius <= 6; radius++) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          if (!town.grid.has(gridKey(x + dx, y + dy, z))) {
            return { x: x + dx, y: y + dy };
          }
        }
      }
    }
    // Pathological pile-up — stack far out rather than overwrite
    let fx = x + 7;
    while (town.grid.has(gridKey(fx, y, z))) fx++;
    return { x: fx, y };
  }

  /** Target cell for a move from `from` in `dir` (grid dirs move one cell;
   *  diagonals hint diagonally; u/d change floor). */
  placementTarget(from: TownRoom, dir: TownDir): { x: number; y: number; z: number } {
    const vec = TOWN_DIR_VEC[dir];
    if (vec) return { x: from.x + vec[0], y: from.y + vec[1], z: from.z + vec[2] };
    // Diagonal — the visual diagonal is a placement hint only. Derived
    // from the same DIAG_COMPONENTS table addRoom's collision stretch uses,
    // so the hint cell and the cell the stretch vacates can never disagree.
    const [d1, d2] = DIAG_COMPONENTS[dir]!;
    const v1 = TOWN_DIR_VEC[d1]!;
    const v2 = TOWN_DIR_VEC[d2]!;
    return { x: from.x + v1[0] + v2[0], y: from.y + v1[1] + v2[1], z: from.z };
  }

  /** Record a confirmed transition. The reverse link is inferred (98%+ of
   *  town moves are symmetric) but never overwrites a confirmed link, and
   *  only runs through an exit the destination's own exits line has
   *  listed: one-way passages exist (the Segliz nets drop you north into a
   *  basement whose only exit is up; the Dressing Room's ne into the Eye of
   *  the Temple), and an inferred way back there was a phantom exit walks
   *  routed through all session (7 such links, 227 planned routes in the
   *  corpus replay) until the load cleanse cut it. A destination listing no
   *  direction at all gets none either — the spirit plane's Arena ("There
   *  are no obvious exits.", left only by being transported out) gained a
   *  phantom "s" back to its Armory, which the cleanse cannot see because an
   *  empty exit union reads as "unknown" there. */
  link(_town: Town, from: TownRoom, dir: TownDir, to: TownRoom): void {
    from.links[dir] = to.id;
    const rev = TOWN_REVERSE[dir];
    if (
      to.links[rev] === undefined &&
      to.exitsEver.includes(rev) &&
      !linkContradicted(to, rev, from)
    ) {
      to.links[rev] = from.id;
    }
  }

  linkNamed(from: TownRoom, cmd: string, to: TownRoom): void {
    from.namedLinks[cmd] = to.id;
  }

  /**
   * Record the door in `dir` of the room at `pos` as shut — on both sides:
   * the linked neighbor's door back is the same physical door. Only ever
   * closes: an exits line printed before a close (see
   * TownLocalizer.noteDoorClose) shows the door open, and a wrongly-open
   * door makes the walker send a bare move into it, while a wrongly-closed
   * one only costs a harmless unlock/open.
   */
  markDoorClosed(pos: TownPos, dir: TownDir): void {
    const town = this.towns.get(pos.townId);
    const room = town?.rooms.get(pos.roomId);
    if (!town || !room) return;
    room.openDoorDirs = room.openDoorDirs.filter((d) => d !== dir);
    const otherId = room.links[dir];
    const other = otherId !== undefined ? town.rooms.get(otherId) : undefined;
    if (other) {
      const back = TOWN_REVERSE[dir];
      other.openDoorDirs = other.openDoorDirs.filter((d) => d !== back);
    }
  }

  /**
   * Record a desc alternation observed on a POSITIVELY identified revisit:
   * old and new descs sharing 2+ sentences and differing in exactly one
   * swapped sentence. The pair promotes to volatileSentences once seen on
   * two different rooms (see the field's doc for why that guard matters).
   */
  private learnVolatileDesc(roomId: number, oldDesc: string, newDesc: string): void {
    const a = stableSentenceCandidates(oldDesc);
    const b = stableSentenceCandidates(newDesc);
    if (a.length < 3 || b.length < 3) return;
    const setA = new Set(a);
    const setB = new Set(b);
    const removed = a.filter((s) => !setB.has(s));
    const added = b.filter((s) => !setA.has(s));
    // (a.length >= 3 above + exactly one swap ⇒ at least 2 shared sentences)
    if (removed.length !== 1 || added.length !== 1) return;
    // A description's FIRST sentence is the room's identity headline, never
    // world-state: every corpus-confirmed volatile sentence (market crowds,
    // weather, street traffic) lives mid-description. A swapped headline
    // means the "revisit" was really two look-alike rooms conflated by a
    // wrong link — the Blue Pearl Inn's floors differ only by their
    // "second/third floor" headline, and learning that pair glued the
    // floors together for good (cross-floor links, duplicated bedrooms).
    if (removed[0] === splitSentences(oldDesc)[0] || added[0] === splitSentences(newDesc)[0]) {
      return;
    }
    if (this.volatileSentences.has(removed[0]) && this.volatileSentences.has(added[0])) return;
    const pair = [removed[0], added[0]].sort();
    const key = pair.join('\u0000');
    let seenOn = this.volatilePending.get(key);
    if (!seenOn) {
      if (this.volatilePending.size >= VOLATILE_PENDING_MAX) return;
      seenOn = new Set();
      this.volatilePending.set(key, seenOn);
    }
    seenOn.add(roomId);
    if (seenOn.size >= 2 && this.volatileSentences.size <= VOLATILE_MAX - 2) {
      this.volatileSentences.add(pair[0]);
      this.volatileSentences.add(pair[1]);
      this.volatilePending.delete(key);
    }
  }

  /**
   * Refresh a room's volatile fields from a fresh sighting. Pass
   * `positiveId` only when the identification did NOT lean on heuristics
   * (confirmed link follow, look re-print) — it feeds volatile-prose
   * learning, and learning from a wrong reuse would poison the set.
   *
   * A "positive" identification is only name-verified, though (matches()):
   * a walked link or a look can land on a word-identical twin — a login
   * resumed on the wrong wing's Bedchamber, and the link to "its" Vestibule
   * then reached the other wing's ("north side" stored, "south side" printed). When the block opens with a
   * different identity headline than the room (see headlinesConflict: no
   * DF-era room ever changed its first sentence), the sighting is someone
   * else's: it neither teaches volatile prose nor replaces the stored
   * description — overwritten, the room disagreed with its own next
   * sighting (07-07T07-13-20-126.log:2777), and a corrupted description
   * vetoes the correct reuse of that room later.
   */
  touchRoom(room: TownRoom, block: TownRoomBlock, now: number, positiveId = false): void {
    const foreign = positiveId && this.headlineTextsConflict(room.desc, block.desc);
    if (positiveId && !foreign && room.desc && block.desc) {
      this.learnVolatileDesc(room.id, room.desc, block.desc);
    }
    room.exits = block.exits.dirs;
    for (const d of block.exits.dirs) {
      if (!room.exitsEver.includes(d)) room.exitsEver.push(d);
    }
    room.doorDirs = block.exits.doorDirs;
    room.openDoorDirs = block.exits.openDoorDirs;
    const nouns = doorNounsOf(block).doorNouns;
    if (nouns) room.doorNouns = nouns;
    else delete room.doorNouns;
    room.namedExits = block.exits.named;
    if (!foreign) {
      room.descFirst = block.descFirst || room.descFirst;
      room.desc = block.desc || room.desc;
    }
    // A fuller description can newly reveal an icon (bulletin boards live
    // mid-desc); explicit choices (any icon, or 'none') are never touched.
    if (room.icon === null) room.icon = classifyRoomIcon(room.name, room.desc);
    room.visits++;
    room.lastSeen = now;
  }

  /**
   * Set a room's icon from the picker. 'none' records explicit removal;
   * null returns the room to AUTO (re-classified immediately).
   */
  setRoomIcon(townId: number, roomId: number, icon: RoomIconType | 'none' | null): void {
    const room = this.towns.get(townId)?.rooms.get(roomId);
    if (!room) return;
    room.icon = icon === null ? classifyRoomIcon(room.name, room.desc) : icon;
  }

  /** Give a room a name of the player's own ('' takes it away) */
  setRoomLabel(townId: number, roomId: number, label: string): void {
    const room = this.towns.get(townId)?.rooms.get(roomId);
    if (!room) return;
    const text = label.trim().replace(/\s+/g, ' ').slice(0, ROOM_LABEL_MAX);
    if (text && text !== room.name) room.label = text;
    else delete room.label;
  }

  /** Forget the boxes seen in a room */
  forgetBoxes(townId: number, roomId: number): void {
    delete this.towns.get(townId)?.rooms.get(roomId)?.boxes;
  }

  // -------------------------------------------------------------------------
  // Matching
  // -------------------------------------------------------------------------

  /**
   * Does a parsed block plausibly describe this room? Name must match
   * exactly; exits are scored leniently (door states, portcullises and
   * darkness change the listed set between sightings).
   */
  matches(room: TownRoom, block: TownRoomBlock): boolean {
    return room.name === block.name;
  }

  /** Stricter match for relocalization: name + exact exits dir-set. */
  matchesStrict(room: TownRoom, block: TownRoomBlock): boolean {
    if (room.name !== block.name) return false;
    const a = room.exits.join(',');
    const b = block.exits.dirs.join(',');
    return a === b;
  }

  /** descKey with learned volatile sentences removed first. Stable prose
   *  can never be learned as volatile (it never appears in a revisit diff),
   *  so the stripped key always retains the room's distinguishing text. */
  private canonDesc(text: string): string {
    if (this.volatileSentences.size === 0) return descKey(text);
    const kept = splitSentences(text).filter((s) => !this.volatileSentences.has(s));
    return descKey(kept.join(' '));
  }

  /**
   * Does the block's description agree with this room's? Only meaningful
   * when both sides are usable (long enough after canonicalization) — this
   * is the tiebreaker that separates same-fingerprint twins in uniform
   * neighborhoods like the Eris market plaza. A DISAGREEMENT is weaker
   * evidence: descriptions embed dynamic content the volatile learning may
   * not know yet, so it never overrides a positive identification (a walked
   * link, a reverse link pointing back, a unique agreement). It does veto a
   * GUESS when both sides are usable — the lone survivor of the frontier's
   * reuse guards, a closest-room pick, a lone look-alike for a named exit's
   * first use: the block itself is saying "not this one", and reusing anyway
   * is how the plaza snapped onto wrong twins and grew false links.
   */
  descAgrees(room: TownRoom, block: TownRoomBlock): boolean {
    return this.descTextsAgree(room.desc, block.desc);
  }

  /** descAgrees for two description texts (merges compare two rooms). */
  private descTextsAgree(x: string, y: string): boolean {
    const a = this.canonDesc(x);
    const b = this.canonDesc(y);
    if (a.length < DESC_KEY_MIN || b.length < DESC_KEY_MIN) return false;
    // Suffix containment, not just equality: session logs (and rarely the
    // live stream) can fragment lines, and the parser then captures a
    // contiguous TAIL of the true description (its backward scan stops at
    // the mangled line). Two sightings of one room therefore produce keys
    // where one is a suffix of the other. Twins' prose still differs, so
    // suffix agreement keeps separating them.
    return a === b || a.endsWith(b) || b.endsWith(a);
  }

  /** Entry-grade match: name + exits + description prefix. Town names are
   *  generic ("A dirt road") — only this grade may join towns together. */
  matchesEntry(room: TownRoom, block: TownRoomBlock): boolean {
    return (
      this.matchesStrict(room, block) &&
      room.descFirst.length >= 20 &&
      room.descFirst.slice(0, 40) === block.descFirst.slice(0, 40)
    );
  }

  /** Unique entry-grade match across ALL towns (used when entering from an
   *  unknown hex). Returns null when none or ambiguous. */
  findEntryMatchGlobal(block: TownRoomBlock): { town: Town; room: TownRoom } | null {
    let found: { town: Town; room: TownRoom } | null = null;
    for (const town of this.towns.values()) {
      for (const room of town.rooms.values()) {
        if (!this.matchesEntry(room, block)) continue;
        if (found) return null; // ambiguous
        found = { town, room };
      }
    }
    return found;
  }

  /** Rooms in `town` that strictly match the block (relocalization). */
  findMatches(town: Town, block: TownRoomBlock, limit: number): TownRoom[] {
    const out: TownRoom[] = [];
    for (const room of town.rooms.values()) {
      if (this.matchesStrict(room, block)) {
        out.push(room);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  /**
   * Strict matches near a grid position (Chebyshev distance on the same or
   * adjacent floor). Duplicate fingerprints are common town-wide ("Market"
   * street runs) but rare within a small neighborhood — proximity is the
   * disambiguator that keeps nudged/aliased walks from duplicating rooms.
   */
  findMatchesNear(
    town: Town,
    block: TownRoomBlock,
    x: number,
    y: number,
    z: number,
    radius: number,
    limit: number
  ): TownRoom[] {
    const out: TownRoom[] = [];
    for (const room of town.rooms.values()) {
      if (Math.abs(room.z - z) > 1) continue;
      if (Math.max(Math.abs(room.x - x), Math.abs(room.y - y)) > radius) continue;
      if (this.matchesStrict(room, block)) {
        out.push(room);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // The game's room numbers (GMCP)
  // -------------------------------------------------------------------------

  /** Every map room carrying the game's room number `num` (one physical
   *  room: several only when it was mapped more than once) */
  findRoomsByNum(num: string): { town: Town; room: TownRoom }[] {
    const out: { town: Town; room: TownRoom }[] = [];
    if (!num) return out;
    for (const town of this.towns.values()) {
      for (const room of town.rooms.values()) {
        if (room.num === num) out.push({ town, room });
      }
    }
    return out;
  }

  /**
   * The fewest walked links (followed either way) between two rooms of
   * `town`, or null when more than `max` apart or not linked. Named exits
   * count when the two rooms lead into each other (walked in and out): two
   * look-alike Bedchambers each behind a door off one hall are neighbors as
   * much as two rooms of one street are. A named exit walked one way only
   * does not: a copy made after a climb, whose "out" leads to the field the
   * original's grave opens from, is that original, not its twin.
   */
  linkSteps(town: Town, fromId: number, toId: number, max: number): number | null {
    if (fromId === toId) return 0;
    const walked = (r: TownRoom): number[] => {
      const ids: number[] = [];
      for (const id of Object.values(r.links)) if (id !== undefined) ids.push(id);
      for (const id of Object.values(r.namedLinks)) {
        const to = town.rooms.get(id);
        if (to && linkedIds(to).includes(r.id)) ids.push(id);
      }
      return ids;
    };
    // Links are one-way records: a room knows its exits, so the way back is
    // found through the other rooms' links to it
    const back = new Map<number, number[]>();
    for (const r of town.rooms.values()) {
      for (const id of walked(r)) {
        const list = back.get(id);
        if (list) list.push(r.id);
        else back.set(id, [r.id]);
      }
    }
    let frontier = [fromId];
    const seen = new Set<number>(frontier);
    for (let step = 1; step <= max; step++) {
      const next: number[] = [];
      for (const id of frontier) {
        const room = town.rooms.get(id);
        const out = room ? walked(room) : [];
        for (const n of [...out, ...(back.get(id) ?? [])]) {
          if (seen.has(n)) continue;
          if (n === toId) return step;
          seen.add(n);
          next.push(n);
        }
      }
      frontier = next;
    }
    return null;
  }

  /** How many rooms carry a room number */
  get numberedRooms(): number {
    let n = 0;
    for (const town of this.towns.values()) {
      for (const room of town.rooms.values()) if (room.num) n++;
    }
    return n;
  }

  /**
   * Could `a` and `b` be one room seen twice? Never with different room
   * numbers or names, a different headline, or mirror-image exits (see
   * exitsContradict).
   */
  mayBeOneRoom(a: TownRoom, b: TownRoom): boolean {
    if (a.name !== b.name) return false;
    if (a.num && b.num && a.num !== b.num) return false;
    return !this.headlinesConflict(a, b) && !this.exitsContradict(a, b);
  }

  /**
   * Fold room `dupId` into room `keepId`, both in `town`: the game's room
   * number proved them one room mapped twice (TownLocalizer.onRoomInfo).
   * A copy rarely comes alone: once the engine took a wrong turn onto it,
   * it kept walking a parallel copy of the street. So the fold walks both
   * rooms' links in lockstep, like mergeTowns: where the same exit of the
   * two leads to two different rooms that may be one (same name, no
   * conflicting number, headline or exits, same floor step, and not linked
   * to each other: twins that know each other are two rooms), those are
   * folded too. Every link to a folded room is moved to its keeper, the
   * keeper takes the copy's links where it has none, and anchors, the
   * position, portal memory and the teleport return follow. Returns the
   * number of rooms folded away (0: nothing done).
   *
   * mergeTowns cannot do this: it moves a link component onto another, and
   * a copy linked into the same component as its original is refused there.
   * A copy in another component or town goes through mergeTowns, which
   * also re-places the rest of the component beside the original.
   * `opts.strict`: see fusePlan.
   */
  fuseRooms(town: Town, dupId: number, keepId: number, opts: FuseOptions = {}): number {
    const fused = this.fusePlan(town, dupId, keepId, opts);
    if (!fused) return 0;
    if (opts.byHand) this.fuseByHand(town, fused);
    else this.applyFuse(town, fused);
    return fused.size;
  }

  /**
   * What fuseRooms(town, dupId, keepId) would fold: copy id → keeper id,
   * the pair itself first; null when the two cannot be one room. Changes
   * nothing (the map editor shows the count before the player confirms).
   *
   * By default a neighbor pair that cannot be one room is only left out:
   * the player merging by hand has looked at the map. `opts.strict` (the
   * localizer's own folds, on a room number alone) refuses the whole fold
   * instead when the same exit of the two leads to rooms of different
   * names, headlines or numbers, as mergeTowns does: one room's exits all
   * lead to one place, so the two are not one room (a 9-room street of
   * identical "Onyx Street" rooms folded into 7 on a number 4 rooms off).
   * `opts.alone` folds the pair only: their neighbors stay as they are,
   * and the keeper takes the copy's links where it has none (a copy the
   * room numbers proved, whose neighbors disagree with the original's).
   */
  fusePlan(
    town: Town,
    dupId: number,
    keepId: number,
    opts: FuseOptions = {}
  ): Map<number, number> | null {
    const dup = town.rooms.get(dupId);
    const keep = town.rooms.get(keepId);
    if (!dup || !keep || dup === keep) return null;
    if (opts.byHand ? dup.name !== keep.name : !this.mayBeOneRoom(dup, keep)) return null;
    const fused = new Map<number, number>([[dupId, keepId]]); // copy → keeper
    if (opts.alone) return fused;
    const keepers = new Set<number>([keepId]);
    const linked = (a: TownRoom, b: TownRoom) =>
      Object.values(a.links).includes(b.id) || Object.values(b.links).includes(a.id);
    const queue: [TownRoom, TownRoom][] = [[dup, keep]];
    while (queue.length > 0) {
      const [a, b] = queue.shift()!;
      for (const dir of ALL_DIRS) {
        const aId = a.links[dir];
        const bId = b.links[dir];
        if (aId === undefined || bId === undefined || aId === bId) continue;
        const a2 = town.rooms.get(aId);
        const b2 = town.rooms.get(bId);
        if (!a2 || !b2) continue;
        // A link its rooms' own exits contradict is a scar, not geometry
        if (linkContradicted(a, dir, a2) || linkContradicted(b, dir, b2)) continue;
        if (
          opts.strict &&
          (a2.name !== b2.name ||
            this.headlinesConflict(a2, b2) ||
            (a2.num && b2.num && a2.num !== b2.num))
        ) {
          return null;
        }
        if (fused.has(aId) || keepers.has(aId) || fused.has(bId) || keepers.has(bId)) continue;
        if (a2.z - a.z !== b2.z - b.z || !this.mayBeOneRoom(a2, b2) || linked(a2, b2)) continue;
        fused.set(aId, bId);
        keepers.add(bId);
        queue.push([a2, b2]);
      }
    }
    return fused;
  }

  /**
   * applyFuse for a merge the player asked for. A copy is made when the
   * mapper runs a step behind, which also leaves a false link: a dead `w`
   * in the petshop linked it west to the copy of the corner that lies
   * south of it. Merged, both exits would lead to the corner. So where a
   * link into (or out of) a copy now doubles another exit to the same room,
   * and the way back does not agree with it, it goes. Two rooms whose
   * numbers disagree keep neither: the game's next message says which.
   */
  private fuseByHand(town: Town, fused: ReadonlyMap<number, number>): void {
    const viaCopy: { from: number; dir: TownDir }[] = [];
    const taken: { from: number; dir: TownDir }[] = [];
    for (const r of town.rooms.values()) {
      for (const [dir, id] of Object.entries(r.links) as [TownDir, number][]) {
        if (fused.has(id) && !fused.has(r.id)) viaCopy.push({ from: r.id, dir });
      }
    }
    for (const [aId, bId] of fused) {
      const a = town.rooms.get(aId)!;
      const b = town.rooms.get(bId)!;
      if (a.num && b.num && a.num !== b.num) {
        for (const r of [a, b]) {
          delete r.num;
          delete r.numFirm;
          delete r.numEra;
        }
      }
      for (const dir of Object.keys(a.links) as TownDir[]) {
        if (b.links[dir] === undefined) taken.push({ from: bId, dir });
      }
    }
    this.applyFuse(town, fused);
    for (const { from, dir } of [...viaCopy, ...taken]) {
      const room = town.rooms.get(from)!;
      const to = room.links[dir];
      const dest = to !== undefined ? town.rooms.get(to) : undefined;
      if (!dest || dest.links[TOWN_REVERSE[dir]] === from) continue;
      const doubled = (Object.entries(room.links) as [TownDir, number][]).some(
        ([d, id]) => d !== dir && id === to && dest.links[TOWN_REVERSE[d]] === from
      );
      if (doubled) delete room.links[dir];
    }
  }

  private applyFuse(town: Town, fused: ReadonlyMap<number, number>): void {
    const mapId = (id: number) => fused.get(id) ?? id;

    // --- Links into a copy now lead to its keeper ---
    for (const r of town.rooms.values()) {
      if (fused.has(r.id)) continue;
      for (const [dir, id] of Object.entries(r.links) as [TownDir, number][]) {
        if (!fused.has(id)) continue;
        const to = mapId(id);
        if (to === r.id)
          delete r.links[dir]; // a link onto its own copy
        else r.links[dir] = to;
      }
      for (const [cmd, id] of Object.entries(r.namedLinks)) {
        if (!fused.has(id)) continue;
        const to = mapId(id);
        if (to === r.id) delete r.namedLinks[cmd];
        else r.namedLinks[cmd] = to;
      }
    }
    // --- The keeper takes what the copy knew that it did not ---
    for (const [aId, bId] of fused) {
      const a = town.rooms.get(aId)!;
      const b = town.rooms.get(bId)!;
      for (const [dir, id] of Object.entries(a.links) as [TownDir, number][]) {
        const to = mapId(id);
        if (to !== b.id && b.links[dir] === undefined) b.links[dir] = to;
      }
      for (const [cmd, id] of Object.entries(a.namedLinks)) {
        const to = mapId(id);
        if (to !== b.id && b.namedLinks[cmd] === undefined) b.namedLinks[cmd] = to;
      }
      for (const d of a.exitsEver) if (!b.exitsEver.includes(d)) b.exitsEver.push(d);
      b.visits += a.visits;
      if (a.lastSeen > b.lastSeen) {
        // The copy was seen last: its sighting is the room's current state
        b.lastSeen = a.lastSeen;
        b.exits = [...a.exits];
        b.doorDirs = [...a.doorDirs];
        b.openDoorDirs = [...a.openDoorDirs];
        if (a.doorNouns) b.doorNouns = { ...a.doorNouns };
        b.namedExits = [...a.namedExits];
      }
      b.notes = joinNotes(b.notes, a.notes);
      if (a.boxes) b.boxes = joinBoxes(b.boxes, a.boxes);
      if (a.label && !b.label) b.label = a.label;
      if (a.portal) b.portal = true;
      if (b.icon === null) b.icon = a.icon;
      takeNum(b, a);
    }

    // --- Everything that named a copy names its keeper ---
    for (const [anchor, roomId] of Object.entries(town.anchors)) {
      if (fused.has(roomId)) town.anchors[anchor] = mapId(roomId);
    }
    remapWays(town, (w) => ({ ...w, roomId: mapId(w.roomId) }));
    if (town.entryRoomId !== null) town.entryRoomId = mapId(town.entryRoomId);
    if (this.pos?.townId === town.id)
      this.pos = { townId: town.id, roomId: mapId(this.pos.roomId) };
    if (this.teleportReturn?.townId === town.id) {
      this.teleportReturn = { townId: town.id, roomId: mapId(this.teleportReturn.roomId) };
    }
    this.movePlaces((p) => (p.townId === town.id ? { ...p, roomId: mapId(p.roomId) } : p));
    const remapped = new Map<string, TownPos>();
    for (const [key, dest] of this.portalDests) {
      const [townIdStr, roomIdStr, dirWord] = key.split(':');
      const newKey =
        Number(townIdStr) === town.id ? `${town.id}:${mapId(Number(roomIdStr))}:${dirWord}` : key;
      const newDest =
        dest.townId === town.id ? { townId: town.id, roomId: mapId(dest.roomId) } : dest;
      remapped.set(newKey, newDest);
    }
    this.portalDests = remapped;

    // --- The copies go ---
    for (const aId of fused.keys()) {
      const a = town.rooms.get(aId)!;
      if (town.grid.get(gridKey(a.x, a.y, a.z)) === aId) town.grid.delete(gridKey(a.x, a.y, a.z));
      town.rooms.delete(aId);
      town.layout?.delete(aId);
    }
    // Pending volatile-prose witnesses hold bare room ids (see mergeTowns)
    this.volatilePending.clear();
  }

  // -------------------------------------------------------------------------
  // Map editor
  // -------------------------------------------------------------------------

  /** Set a town's hand-arranged layout (see Town.layout); null or empty
   *  clears it (the map is drawn from its own grid again) */
  setLayout(townId: number, cells: ReadonlyMap<number, { x: number; y: number }> | null): void {
    const town = this.towns.get(townId);
    if (!town) return;
    const kept = [...(cells ?? [])].filter(([id]) => town.rooms.has(id));
    town.arrangedAt = Date.now();
    if (kept.length === 0) delete town.layout;
    else town.layout = new Map(kept.map(([id, c]) => [id, { x: c.x, y: c.y }]));
  }

  /**
   * Remove rooms by hand (the map editor): copies and junk the player
   * recognized. Every link into them goes, and whatever named them:
   * anchors and portal memory are dropped, the entry room, position and
   * teleport return cleared (the owner keeps the player's own room out of
   * it). A town left without rooms is deleted. Returns the rooms removed.
   */
  deleteRooms(town: Town, ids: Iterable<number>): number {
    const gone = new Set([...ids].filter((id) => town.rooms.has(id)));
    if (gone.size === 0) return 0;
    if (gone.size === town.rooms.size) {
      this.deleteTown(town.id);
      return gone.size;
    }
    for (const id of gone) {
      const r = town.rooms.get(id)!;
      if (town.grid.get(gridKey(r.x, r.y, r.z)) === id) town.grid.delete(gridKey(r.x, r.y, r.z));
      town.rooms.delete(id);
      town.layout?.delete(id);
    }
    for (const r of town.rooms.values()) {
      for (const [dir, id] of Object.entries(r.links) as [TownDir, number][]) {
        if (gone.has(id)) delete r.links[dir];
      }
      for (const [cmd, id] of Object.entries(r.namedLinks)) {
        if (gone.has(id)) delete r.namedLinks[cmd];
      }
    }
    for (const [anchor, id] of Object.entries(town.anchors)) {
      if (gone.has(id)) delete town.anchors[anchor];
    }
    remapWays(town, (w) => (gone.has(w.roomId) ? null : w));
    if (town.entryRoomId !== null && gone.has(town.entryRoomId)) town.entryRoomId = null;
    const named = (p: TownPos | null) => p?.townId === town.id && gone.has(p.roomId);
    if (named(this.pos)) this.pos = null;
    if (named(this.teleportReturn)) this.teleportReturn = null;
    this.movePlaces((p) => (named(p) ? null : p));
    for (const [key, dest] of [...this.portalDests]) {
      const [townIdStr, roomIdStr] = key.split(':');
      if (named(dest) || (Number(townIdStr) === town.id && gone.has(Number(roomIdStr)))) {
        this.portalDests.delete(key);
      }
    }
    // Pending volatile-prose witnesses hold bare room ids (see mergeTowns)
    this.volatilePending.clear();
    return gone.size;
  }

  /**
   * Rooms that look like copies left over from a wrong turn: nothing on
   * the map leads into them, and another room the map does lead to has
   * their name. A copy is born when the engine loses track and starts a
   * new room for a known one; walking on, it links the copy forward into
   * the real map, but the real map never links back (its exits already
   * lead to the originals). Reachable means: by walked links (named exits
   * included) from a room known to be real, namely the entry room, every
   * anchor, portal and teleport arrival, the player's room and every room
   * with a game room number. The copies it finds have one to three visits; a
   * shop reached only through one of them (a real room with a real
   * description) has a unique name and is not one.
   */
  unreachableCopies(town: Town): Set<number> {
    const reached = this.reachableRooms(town);
    const names = new Set<string>();
    for (const id of reached) names.add(town.rooms.get(id)!.name);
    const out = new Set<number>();
    // No root at all (an old fragment): nothing to tell copies from
    if (reached.size === 0) return out;
    for (const r of town.rooms.values()) {
      if (!reached.has(r.id) && names.has(r.name)) out.add(r.id);
    }
    return out;
  }

  /**
   * The rooms the map reaches by walked links (named exits included) from
   * a room known to be real: the entry room, every anchor, portal and
   * teleport arrival, the player's room and every room with a game room
   * number (see unreachableCopies). A hand merge never folds two of them
   * together beside the pair the player chose (townMapEdit.planHandMerge).
   */
  reachableRooms(town: Town): Set<number> {
    const roots: number[] = [];
    if (town.entryRoomId !== null) roots.push(town.entryRoomId);
    roots.push(...Object.values(town.anchors));
    for (const dest of this.portalDests.values())
      if (dest.townId === town.id) roots.push(dest.roomId);
    for (const p of [this.pos, this.teleportReturn])
      if (p?.townId === town.id) roots.push(p.roomId);
    for (const r of town.rooms.values()) if (r.num) roots.push(r.id);
    const reached = new Set<number>();
    const queue: number[] = [];
    for (const id of roots) {
      if (!town.rooms.has(id) || reached.has(id)) continue;
      reached.add(id);
      queue.push(id);
    }
    while (queue.length > 0) {
      const r = town.rooms.get(queue.pop()!)!;
      for (const id of [...Object.values(r.links), ...Object.values(r.namedLinks)] as number[]) {
        if (reached.has(id) || !town.rooms.has(id)) continue;
        reached.add(id);
        queue.push(id);
      }
    }
    return reached;
  }

  // -------------------------------------------------------------------------
  // Town merging (the hex engine's island-merge, ported to room graphs)
  // -------------------------------------------------------------------------

  /**
   * Does `roomB` structurally match `roomA`? Same name, and their linked
   * neighborhoods agree: at least `minMatches` shared directions lead to
   * same-named rooms, with zero contradictions. A room name alone is far
   * too generic; a room plus its neighbors is a reliable "patch".
   * `linksB`: roomB's links as Object.entries gives them (a caller trying
   * one room against many reads them once).
   */
  private structuralMatch(
    townB: Town,
    roomB: TownRoom,
    townA: Town,
    roomA: TownRoom,
    minMatches: number,
    linksB = Object.entries(roomB.links) as [TownDir, number][]
  ): boolean {
    if (roomB.name !== roomA.name) return false;
    // Two different room numbers are two rooms (see TownRoom.num)
    if (roomB.num && roomA.num && roomB.num !== roomA.num) return false;
    let matches = 0;
    let lateralMatch = false; // a matched non-u/d direction
    let distinctName = false; // a matched neighbor named differently than us
    for (const [dir, idB] of linksB) {
      const idA = roomA.links[dir];
      if (idA === undefined) continue;
      const nB = townB.rooms.get(idB);
      const nA = townA.rooms.get(idA);
      if (!nB || !nA) continue;
      if (nB.name !== nA.name) return false; // contradiction
      matches++;
      if (dir !== 'u' && dir !== 'd') lateralMatch = true;
      if (nB.name !== roomB.name) distinctName = true;
    }
    if (matches < minMatches) return false;
    // Self-similar structures (stairwell towers agreeing only on u/d,
    // identical dirt-road chains) must not merge on structure alone.
    if (!lateralMatch || !distinctName) return false;
    // Description agreement seals it; short/absent descriptions need a
    // deeper structural match instead.
    if (roomB.descFirst.length >= 20 && roomA.descFirst.length >= 20) {
      return roomB.descFirst.slice(0, 40) === roomA.descFirst.slice(0, 40);
    }
    return matches >= minMatches + 1;
  }

  /**
   * The link component of `startId`: every room reachable over walked
   * DIRECTIONAL links, followed either way. Rooms without such a path share
   * nothing but a town id — an unexplained arrival plants a floater, and a
   * floater can grow a whole neighborhood of its own — so merges move
   * components, never whole towns. Named exits don't join components: they
   * include portals, boats and teleporting pools between different places
   * (and, until dead named moves are recognized, scars). A missed portal
   * transit once left the portal hub and its spokes named-linked to an Eris
   * fragment, and merging that fragment carried them all into Eris (18
   * rooms of other places, in the raw-line replays).
   *
   * Callers use the set's members only, never its order. The room probe
   * asks on most blocks, so the members are found by joining linked rooms
   * in one pass over an array indexed by room id (room ids are small
   * counters); a town whose ids are not falls back to a walk over an
   * adjacency map, with the same members.
   */
  componentOf(town: Town, startId: number): Set<number> {
    const rooms = town.rooms;
    let maxId = -1;
    let counters = true;
    for (const [id, r] of rooms) {
      counters &&= Number.isInteger(id) && id >= 0 && r.id === id;
      if (id > maxId) maxId = id;
    }
    if (!counters || maxId >= 8 * rooms.size + 1024) return this.componentByWalk(town, startId);
    // Union-find over room ids (-1: no such room)
    const parent = new Int32Array(maxId + 1).fill(-1);
    for (const id of rooms.keys()) parent[id] = id;
    const find = (i: number): number => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
    for (const r of rooms.values()) {
      const links = r.links;
      // (The keys present only: the walked directional links, as
      // directionalLinks reads them)
      for (const dir in links) {
        if (!DIRECTIONS.has(dir)) continue;
        const id = links[dir as TownDir];
        if (id === undefined || !Number.isInteger(id) || id < 0 || id > maxId || parent[id] < 0) {
          continue;
        }
        const a = find(r.id);
        const b = find(id);
        if (a !== b) parent[a] = b;
      }
    }
    const out = new Set<number>([startId]);
    if (!rooms.has(startId)) return out;
    const root = find(startId);
    for (const id of rooms.keys()) if (find(id) === root) out.add(id);
    return out;
  }

  /** componentOf by a walk over an adjacency map (any room ids) */
  private componentByWalk(town: Town, startId: number): Set<number> {
    const adjacent = new Map<number, number[]>();
    const join = (a: number, b: number) => {
      let list = adjacent.get(a);
      if (!list) adjacent.set(a, (list = []));
      list.push(b);
    };
    for (const r of town.rooms.values()) {
      for (const [, id] of directionalLinks(r)) {
        if (!town.rooms.has(id)) continue;
        join(r.id, id);
        join(id, r.id);
      }
    }
    const seen = new Set<number>([startId]);
    const stack = [startId];
    while (stack.length > 0) {
      for (const next of adjacent.get(stack.pop()!) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    return seen;
  }

  /**
   * Search for a unique structural match of `room`: in the other towns, and
   * in the OTHER link components of its own town. A floater planted on the
   * wrong floor grows a permanent parallel copy of the town it is in —
   * frontier reuse is floor-exact, so the copy never re-joins (Segliz: a
   * floater one floor up rebuilt Harbor Way, Main Street and the gate there,
   * and the town's hex anchor moved into the copy). Never inside the room's
   * own component: look-alikes you can walk between are twins (mirror
   * wings, word-identical street segments), not duplicates. Returns the
   * match or null (none / ambiguous).
   */
  findMergeCandidate(
    town: Town,
    room: TownRoom,
    minMatches = 2
  ): { town: Town; room: TownRoom } | null {
    let linkCount = 0;
    for (const v of Object.values(room.links)) if (v !== undefined) linkCount++;
    if (linkCount < minMatches) return null;
    let found: { town: Town; room: TownRoom } | null = null;
    let ownComponent: Set<number> | null = null;
    // Every room of every town is tried: the name (structuralMatch's first
    // test) is checked here, and the room's links are read once
    const name = room.name;
    const links = Object.entries(room.links) as [TownDir, number][];
    for (const other of this.towns.values()) {
      for (const cand of other.rooms.values()) {
        if (cand === room || cand.name !== name) continue;
        if (!this.structuralMatch(town, room, other, cand, minMatches, links)) continue;
        if (other === town) {
          ownComponent ??= this.componentOf(town, room.id);
          if (ownComponent.has(cand.id)) continue;
        }
        if (found) return null; // ambiguous
        found = { town: other, room: cand };
      }
    }
    return found;
  }

  /**
   * A description's identity HEADLINE: its first sentence once lighting,
   * ambient and learned volatile prose are set aside — or null when the
   * capture can't be trusted to start at one (a fragment-captured tail
   * starts mid-sentence) or it is too short to say anything.
   */
  private headlineOf(desc: string): string | null {
    const first = splitSentences(desc).find(
      (s) =>
        !LIGHTING_SENTENCE_START.test(s) &&
        !AMBIENT_SENTENCE_WHOLE.test(s) &&
        !this.volatileSentences.has(s)
    );
    if (!first || first.length < 20 || !/^[A-Z]/.test(first)) return null;
    return first;
  }

  /**
   * Do two rooms open with DIFFERENT headlines? That is not a stale
   * sighting, it is a different place: mirror-copied floors share every
   * word except the headline (the keep: "This is a landing on the third /
   * fourth floor of the keep."; the Blue Pearl Inn's "second / third floor"
   * hallways). No DF-era room ever changed its first sentence between
   * sightings (0 of 418 corpus rooms with several texts). A headline that
   * reappears anywhere inside the other description is a tail capture
   * starting at a later sentence, not a conflict.
   */
  private headlinesConflict(a: TownRoom, b: TownRoom): boolean {
    return this.headlineTextsConflict(a.desc, b.desc);
  }

  /** headlinesConflict for two description texts (touchRoom compares a
   *  room with a block) */
  private headlineTextsConflict(x: string, y: string): boolean {
    const hx = this.headlineOf(x);
    const hy = this.headlineOf(y);
    if (!hx || !hy || hx === hy) return false;
    if (splitSentences(y).some((s) => s.endsWith(hx))) return false;
    return !splitSentences(x).some((s) => s.endsWith(hy));
  }

  /**
   * Identity check for a pair the lockstep walk reached (same name, same
   * exit of the same physical room). Structure is the evidence; the texts
   * only veto CLEAR differences. Measured with the ground-truth oracle on
   * every pair the merges of five replay modes reached (previous-room probe
   * off, so the merges were big): 101 distinct pairs, 99 the same room.
   *  - exits: the union of every sighting must be the same set. Exit sets
   *    vary only with world state, and in the replayed maps only 6 of 532
   *    rooms ever showed two — every one damaged by an earlier wrong fusion
   *    or link scar (the scrambled OOC corridor, a plaza corner). Refusing
   *    such a pair keeps the walk out of the scrambled links behind it: 2-3
   *    fewer true duplicates in the replays whose merges reach that
   *    corridor than comparing the latest exits or tolerating a subset
   *    (both let the walk fuse a wrong OOC room).
   *  - description: vetoed only when it disagrees in full AND in its
   *    opening. A full-text veto refused 42 of the 99 genuine pairs —
   *    day/night prose the store had not learned as volatile yet
   *    ("Daylight/Starlight streams in...", the market's crowd sentence) —
   *    and every refusal stopped the walk there, so the rest of the
   *    fragment was copied as duplicates (one replay mode grew 19 merges
   *    and 30 duplicate Soriktos rooms).
   * Headlines are checked separately: a conflict refuses the whole merge.
   */
  private mergeIdentityAgrees(a: TownRoom, b: TownRoom): boolean {
    const ea = new Set(a.exitsEver);
    const eb = new Set(b.exitsEver);
    if (ea.size > 0 && eb.size > 0 && (ea.size !== eb.size || [...ea].some((d) => !eb.has(d)))) {
      return false;
    }
    if (!descUsable(a.desc) || !descUsable(b.desc) || this.descTextsAgree(a.desc, b.desc)) {
      return true;
    }
    return !(
      a.descFirst.length >= 20 &&
      b.descFirst.length >= 20 &&
      a.descFirst.slice(0, 40) !== b.descFirst.slice(0, 40)
    );
  }

  /**
   * Do two rooms' exit unions EACH list a direction the other never did?
   * World state only hides exits (a portcullis down, darkness), so one
   * union inside the other can still be one room seen in two states. Two
   * unions that each miss an exit the other lists are two rooms: mirror-
   * image wings (a west-wing hall [e,n,s] and its word-identical east-wing
   * twin [n,s,w]) share name, prose and neighbors, so nothing else tells
   * them apart.
   */
  private exitsContradict(a: TownRoom, b: TownRoom): boolean {
    if (a.exitsEver.length === 0 || b.exitsEver.length === 0) return false;
    return (
      a.exitsEver.some((d) => !b.exitsEver.includes(d)) &&
      b.exitsEver.some((d) => !a.exitsEver.includes(d))
    );
  }

  /**
   * Merge the link component of `fromRoomId` (in town `from`) into town
   * `into`, aligning it onto `intoRoomId` — the same physical room. `from`
   * may be `into` (a duplicate component of one town). Returns null, having
   * changed nothing, when the evidence contradicts itself.
   *
   * Alignment is a LOCKSTEP walk of both link graphs from the matched pair:
   * a fragment room reached through the same exit as a target room, with
   * the same name, on the same relative floor, is that room (one-to-one:
   * a target room is claimed once). Grid cells are presentation — stretches
   * and nudges make two independently grown layouts of one area drift apart
   * within a few rooms — and the old translated-cell fusion copied most
   * fragment rooms as duplicates (corpus: 72 duplicate copies in 7 merges;
   * a 19-room login fragment of the keep fused 1 room and copied 15 that
   * Eris already had, and the copies cascaded into floaters and parallel
   * garrisons) or fused the wrong twin (the west Garrison Road segment onto
   * the east one). The same exit of one room leading to differently named
   * rooms, or a headline conflict anywhere, means the seed was a look-alike
   * (a mirror floor) or a side is scarred: the merge is refused. Pieces the
   * walk cannot reach (the target never walked the link between them)
   * re-anchor on a UNIQUE structural match among the unclaimed target rooms
   * and walk again.
   *
   * The seed pair is held to its own rule. A walk step's only evidence is
   * one shared exit, so it needs equal exit unions (mergeIdentityAgrees).
   * The seed was found by name, two or more agreeing neighbors and the
   * description's opening, so it only has to avoid mirror-image exits
   * (exitsContradict) and a different headline: a room seen with its gate
   * shut is still that room (test-merge-links).
   *
   * Only the matched room's component moves. Moving whole towns dragged all
   * 165 Soriktos rooms into Eris, two floors up (the pair's floor offset
   * applied to the whole town), because a 19-room Eris fragment sat inside
   * Soriktos as a floater component. That was the shared-store replay,
   * which mixed characters' maps; the per-character replay's only
   * multi-component merge carried a 17-room keep component along with the
   * OOC piece that matched (15 duplicate copies), and saved maps hold
   * such OOC components too.
   *
   * Rooms new to the target are copied (or, in a same-town merge, moved)
   * next to an already-placed neighbor along their own link, so floors
   * follow the u/d links. There is deliberately no coordinate fallback: the
   * only translated-cell fusion left in the corpus (word-identical OOC
   * corridor) was a wrong one. Anchors, the current position, portal memory
   * and entry rooms follow the moved rooms only; the source town survives
   * until it is empty.
   *
   * `opts.sameSeed`: the pair is one room for certain (the same doorway on the
   * same hex, in two characters' maps: mapJoin.ts). Rooms behind the same
   * exits with the same name and exits are then one room whatever their
   * prose: a field reads "half full of plants" in one map and "full of
   * plants" in the other.
   */
  mergeTowns(
    from: Town,
    fromRoomId: number,
    into: Town,
    intoRoomId: number,
    opts: TownMergeOptions = {}
  ): TownMergeResult | null {
    const fromRoom = from.rooms.get(fromRoomId);
    const intoRoom = into.rooms.get(intoRoomId);
    if (!fromRoom || !intoRoom) return null;
    const sameTown = from === into;
    const moving = this.componentOf(from, fromRoomId);
    if (sameTown && moving.has(intoRoomId)) return null;
    if (!opts.sameSeed && this.headlinesConflict(fromRoom, intoRoom)) return null;
    if (this.exitsContradict(fromRoom, intoRoom)) return null;
    if (fromRoom.num && intoRoom.num && fromRoom.num !== intoRoom.num) return null;
    const order = [...moving].sort((a, b) => a - b);

    // --- Alignment: decided in full before anything is changed ---
    const fused = new Map<number, number>(); // fragment id → target id
    const claimed = new Set<number>();
    const available = (t: TownRoom) => !claimed.has(t.id) && !(sameTown && moving.has(t.id));
    /** Walk both graphs from a seed pair; false (and undone) on a contradiction */
    const lockstep = (seedA: TownRoom, seedB: TownRoom, sure = false): boolean => {
      const walked: number[] = [];
      const take = (a: TownRoom, b: TownRoom) => {
        fused.set(a.id, b.id);
        claimed.add(b.id);
        walked.push(a.id);
      };
      take(seedA, seedB);
      const queue: [TownRoom, TownRoom][] = [[seedA, seedB]];
      while (queue.length > 0) {
        const [a, b] = queue.shift()!;
        for (const dir of ALL_DIRS) {
          const aId = a.links[dir];
          const bId = b.links[dir];
          if (aId === undefined || bId === undefined || !moving.has(aId)) continue;
          const a2 = from.rooms.get(aId);
          const b2 = into.rooms.get(bId);
          // A link its own rooms' exits lines contradict is a queue-desync
          // scar, not geometry: it proves nothing either way.
          if (!a2 || !b2 || linkContradicted(a, dir, a2) || linkContradicted(b, dir, b2)) continue;
          if (
            a2.name !== b2.name ||
            (!sure && this.headlinesConflict(a2, b2)) ||
            (a2.num && b2.num && a2.num !== b2.num)
          ) {
            for (const id of walked) {
              claimed.delete(fused.get(id)!);
              fused.delete(id);
            }
            return false;
          }
          if (fused.has(a2.id) || !available(b2)) continue;
          if (a2.z - a.z !== b2.z - b.z) continue;
          if (sure ? !sameExits(a2, b2) : !this.mergeIdentityAgrees(a2, b2)) continue;
          take(a2, b2);
          queue.push([a2, b2]);
        }
      }
      return true;
    };
    if (!lockstep(fromRoom, intoRoom, opts.sameSeed)) return null;

    // Re-anchor what the walk could not reach: a unique structural match
    // among the unclaimed target rooms, on the pair's relative floor and
    // consistent with every fusion so far, seeds another walk. (A walk that
    // runs into a contradiction undoes itself and the piece is copied — the
    // seed's evidence still stands.) A claimed room is never a candidate:
    // it already IS another fragment room, and the fragment's own look-alike
    // (a second quay behind an alley the target never walked) would
    // collapse onto it. One pass: a second pass only re-tried rooms left
    // ambiguous until another piece claimed a look-alike, the weakest
    // evidence a re-anchor could act on, and it never fused anything in the
    // corpus or in 18,000 fuzzed merges.
    const dz = intoRoom.z - fromRoom.z;
    for (const id of order) {
      if (fused.has(id)) continue;
      const r = from.rooms.get(id)!;
      let match: TownRoom | null = null;
      let ambiguous = false;
      for (const cand of into.rooms.values()) {
        if (!available(cand) || cand.z - r.z !== dz) continue;
        if (!this.structuralMatch(from, r, into, cand, 2)) continue;
        if (match) {
          ambiguous = true;
          break;
        }
        match = cand;
      }
      if (!match || ambiguous) continue;
      const anchor = match;
      const consistent = (Object.entries(r.links) as [TownDir, number][]).every(([dir, n]) => {
        const mapped = fused.get(n);
        return (
          mapped === undefined || anchor.links[dir] === undefined || anchor.links[dir] === mapped
        );
      });
      if (consistent && !this.headlinesConflict(r, anchor) && this.mergeIdentityAgrees(r, anchor)) {
        lockstep(r, anchor);
      }
    }

    if (opts.twin) {
      for (const id of order) {
        if (fused.has(id)) continue;
        const r = from.rooms.get(id)!;
        const twinId = opts.twin(r);
        const twin = twinId === undefined ? undefined : into.rooms.get(twinId);
        if (!twin || !available(twin) || twin.z - r.z !== dz) continue;
        fused.set(id, twin.id);
        claimed.add(twin.id);
      }
    }

    // --- Placement: rooms new to the target, beside a placed neighbor ---
    const placed = new Map<number, number>(fused); // fragment id → target id
    if (sameTown) {
      // Every moving room is re-placed or retired: free their cells first
      for (const id of order) {
        const r = from.rooms.get(id)!;
        if (from.grid.get(gridKey(r.x, r.y, r.z)) === id) from.grid.delete(gridKey(r.x, r.y, r.z));
      }
    }
    // [neighbor, the direction it lies in], over the component's own links:
    // the very links componentOf followed (directionalLinks), so the walk
    // below, starting from the fused rooms, reaches every moving room.
    const beside = new Map<number, [number, TownDir][]>();
    const besideOf = (id: number) => {
      let list = beside.get(id);
      if (!list) beside.set(id, (list = []));
      return list;
    };
    for (const id of order) {
      for (const [dir, n] of directionalLinks(from.rooms.get(id)!)) {
        if (!moving.has(n)) continue;
        besideOf(id).push([n, dir]);
        besideOf(n).push([id, TOWN_REVERSE[dir]]);
      }
    }
    const place = (r: TownRoom, at: { x: number; y: number; z: number }) => {
      const spot = this.findFreeCell(into, at.x, at.y, at.z);
      if (spot.x !== at.x || spot.y !== at.y) this.nudges++;
      if (sameTown) {
        r.x = spot.x;
        r.y = spot.y;
        r.z = at.z;
        into.grid.set(gridKey(r.x, r.y, r.z), r.id);
        placed.set(r.id, r.id);
        return;
      }
      // Links start EMPTY and are rebuilt below: the fragment's room ids
      // mean nothing in the target town (a spread copy once SHARED r.links,
      // and every merge wired its copies to unrelated target rooms). Arrays
      // are copied for the same no-aliasing reason.
      const copy: TownRoom = {
        ...r,
        id: into.nextRoomId++,
        x: spot.x,
        y: spot.y,
        z: at.z,
        exits: [...r.exits],
        exitsEver: [...r.exitsEver],
        doorDirs: [...r.doorDirs],
        openDoorDirs: [...r.openDoorDirs],
        ...(r.doorNouns ? { doorNouns: { ...r.doorNouns } } : {}),
        namedExits: [...r.namedExits],
        links: {},
        namedLinks: {},
      };
      into.rooms.set(copy.id, copy);
      into.grid.set(gridKey(copy.x, copy.y, copy.z), copy.id);
      placed.set(r.id, copy.id);
    };
    const queue = order.filter((id) => fused.has(id));
    while (queue.length > 0) {
      const id = queue.shift()!;
      const anchor = into.rooms.get(placed.get(id)!)!;
      for (const [n, dir] of beside.get(id) ?? []) {
        if (placed.has(n)) continue;
        place(from.rooms.get(n)!, this.placementTarget(anchor, dir));
        queue.push(n);
      }
    }

    // --- Links: fused rooms keep theirs and fill gaps; the rest take theirs ---
    const mapId = (id: number) => placed.get(id) ?? (sameTown && !moving.has(id) ? id : undefined);
    for (const id of order) {
      const r = from.rooms.get(id)!;
      const t = into.rooms.get(placed.get(id)!)!;
      const isFused = fused.has(id);
      if (isFused) {
        t.visits = opts.otherMap ? Math.max(t.visits, r.visits) : t.visits + r.visits;
        if (r.lastSeen > t.lastSeen) t.lastSeen = r.lastSeen;
        t.notes = joinNotes(t.notes, r.notes);
        if (r.boxes) t.boxes = joinBoxes(t.boxes, r.boxes);
        if (r.label && !t.label) t.label = r.label;
        if (r.portal) t.portal = true;
        if (t.icon === null || (opts.otherMap && ownIcon(r) && !ownIcon(t))) t.icon = r.icon;
        takeNum(t, r);
        // Exits seen only from the fragment's side are still real exits —
        // without them, the load-time linkContradicted cleanse would sever
        // the very links merged below.
        for (const d of r.exitsEver) {
          if (!t.exitsEver.includes(d)) t.exitsEver.push(d);
        }
      }
      for (const [dir, old] of Object.entries(r.links) as [TownDir, number][]) {
        const mapped = mapId(old);
        if (mapped !== undefined && (!isFused || t.links[dir] === undefined)) t.links[dir] = mapped;
      }
      for (const [cmd, old] of Object.entries(r.namedLinks)) {
        const mapped = mapId(old);
        if (mapped !== undefined && (!isFused || t.namedLinks[cmd] === undefined)) {
          t.namedLinks[cmd] = mapped;
        }
      }
    }
    // Named exits from rooms left behind into the moved component (a portal
    // crossing, a dead named move's scar) follow their room within one town
    // and are dropped across towns — a link never points into another town.
    for (const r of from.rooms.values()) {
      if (moving.has(r.id)) continue;
      for (const [cmd, id] of Object.entries(r.namedLinks)) {
        if (!moving.has(id)) continue;
        if (sameTown) r.namedLinks[cmd] = placed.get(id)!;
        else delete r.namedLinks[cmd];
      }
    }

    // --- Retire the moved rooms from `from` (same town: only the fused) ---
    for (const id of order) {
      // A room moved beside its aligned neighbors is drawn beside them too
      // (a hand-placed cell would leave it where it floated)
      from.layout?.delete(id);
      if (sameTown && !fused.has(id)) continue;
      const r = from.rooms.get(id)!;
      if (from.grid.get(gridKey(r.x, r.y, r.z)) === id) from.grid.delete(gridKey(r.x, r.y, r.z));
      from.rooms.delete(id);
    }

    // Anchors, entry room and position follow the moved rooms only
    for (const [anchor, roomId] of Object.entries(from.anchors)) {
      const mapped = moving.has(roomId) ? placed.get(roomId) : undefined;
      if (mapped === undefined) continue;
      if (sameTown) {
        from.anchors[anchor] = mapped;
        continue;
      }
      delete from.anchors[anchor];
      if (into.anchors[anchor] === undefined) into.anchors[anchor] = mapped;
    }
    const movedWays: TownWay[] = [];
    remapWays(from, (w) => {
      const mapped = moving.has(w.roomId) ? placed.get(w.roomId) : undefined;
      if (mapped === undefined) return w;
      if (sameTown) return { ...w, roomId: mapped };
      movedWays.push({ ...w, roomId: mapped });
      return null;
    });
    addWays(into, movedWays);
    if (from.entryRoomId !== null && moving.has(from.entryRoomId)) {
      if (sameTown) from.entryRoomId = placed.get(from.entryRoomId) ?? from.entryRoomId;
      else from.entryRoomId = from.rooms.size > 0 ? Math.min(...from.rooms.keys()) : null;
    }
    if (this.pos?.townId === from.id && moving.has(this.pos.roomId)) {
      const mapped = placed.get(this.pos.roomId);
      this.pos = mapped !== undefined ? { townId: into.id, roomId: mapped } : null;
    }
    const ret = this.teleportReturn;
    if (ret?.townId === from.id && moving.has(ret.roomId)) {
      const mapped = placed.get(ret.roomId);
      this.teleportReturn = mapped !== undefined ? { townId: into.id, roomId: mapped } : null;
    }
    this.movePlaces((p) => {
      if (p.townId !== from.id || !moving.has(p.roomId)) return p;
      const mapped = placed.get(p.roomId);
      return mapped !== undefined ? { townId: into.id, roomId: mapped } : null;
    });

    // Portal destination memory follows (both sides of each entry) — this is
    // how the anchor learned on a first-trip fragment keeps working once the
    // fragment fuses into the real town. Rebuilt into a fresh map so
    // mutation-during-iteration can't happen by construction.
    const remapped = new Map<string, TownPos>();
    for (const [key, dest] of this.portalDests) {
      let newKey = key;
      const [townIdStr, roomIdStr, dirWord] = key.split(':');
      if (Number(townIdStr) === from.id && moving.has(Number(roomIdStr))) {
        const mapped = placed.get(Number(roomIdStr));
        if (mapped === undefined) continue; // drop — source room vanished
        newKey = `${into.id}:${mapped}:${dirWord}`;
      }
      let newDest = dest;
      if (dest.townId === from.id && moving.has(dest.roomId)) {
        const mapped = placed.get(dest.roomId);
        if (mapped === undefined) continue;
        newDest = { townId: into.id, roomId: mapped };
      }
      remapped.set(newKey, newDest);
    }
    this.portalDests = remapped;

    // Pending volatile-prose witnesses hold bare room ids that this merge
    // just renumbered — a stale id plus its remapped twin could satisfy
    // the "2+ different rooms" promotion guard with ONE physical room, so
    // drop them (merges are rare; pending evidence re-accumulates).
    this.volatilePending.clear();

    // An emptied source goes the way every town is deleted, taking any
    // portal memory still keyed to it along: every moved room's entry was
    // re-keyed above, so what is left names rooms that no longer exist
    // (before component-only moves, the full remap dropped those too).
    if (!sameTown && from.rooms.size === 0) this.deleteTown(from.id);
    // Deliberately NO relayoutTown here: re-deriving the layout mid-session
    // moved same-fingerprint twins (Eris market plaza) relative to each
    // other and broke the proximity heuristics tuned on organically-grown
    // layouts (corpus replay: +3 duplicate plaza rooms).
    return {
      moved: order.length,
      fused: fused.size,
      placed: order.length - fused.size,
      rooms: placed,
    };
  }

  // -------------------------------------------------------------------------
  // Layout
  // -------------------------------------------------------------------------

  /**
   * Deterministically re-embed a town from its link graph, discarding the
   * (possibly collision-scarred) stored coordinates. BFS from the entry
   * room over cardinal links in fixed n,e,s,w,u,d order (ties by room id),
   * stretching on conflict by the same rule live mapping uses (only the
   * occupant's already re-placed structure moves; see stretchToVacate), so
   * the result is idempotent for graph-anchored rooms. Rooms reachable only
   * via diagonals/named/one-way links attach at hint cells near a placed
   * neighbor; true floaters keep their old position relative to the root.
   * Runs on pre-v2 save migration only — never after merges (see
   * mergeTowns).
   */
  relayoutTown(town: Town): void {
    if (town.rooms.size === 0) return;
    const ids = [...town.rooms.keys()].sort((a, b) => a - b);
    const rootId =
      town.entryRoomId !== null && town.rooms.has(town.entryRoomId) ? town.entryRoomId : ids[0];
    const root = town.rooms.get(rootId)!;
    const origin = { x: root.x, y: root.y, z: root.z };

    town.grid.clear();
    const placed = new Set<number>();
    const placeAt = (r: TownRoom, x: number, y: number, z: number) => {
      r.x = x;
      r.y = y;
      r.z = z;
      town.grid.set(gridKey(x, y, z), r.id);
      placed.add(r.id);
    };

    // Grow the cardinal skeleton from a placed seed: BFS in fixed direction
    // order, stretching on conflict exactly like live placement.
    const DIR_ORDER: TownDir[] = ['n', 'e', 's', 'w', 'u', 'd'];
    const growFrom = (seedId: number) => {
      const queue = [seedId];
      while (queue.length > 0) {
        const room = town.rooms.get(queue.shift()!)!;
        for (const dir of DIR_ORDER) {
          const destId = room.links[dir];
          if (destId === undefined || placed.has(destId)) continue;
          const dest = town.rooms.get(destId);
          if (!dest) continue;
          const vec = TOWN_DIR_VEC[dir]!;
          // Read the parent's coords now — an earlier stretch may have moved it
          let target = { x: room.x + vec[0], y: room.y + vec[1], z: room.z + vec[2] };
          if (town.grid.has(gridKey(target.x, target.y, target.z))) {
            if (vec[2] === 0) {
              this.stretchToVacate(town, target, dir);
            } else {
              // u/d collision — no lateral axis to stretch; nudge on the floor
              const spot = this.findFreeCell(town, target.x, target.y, target.z);
              this.nudges++;
              target = { x: spot.x, y: spot.y, z: target.z };
            }
          }
          placeAt(dest, target.x, target.y, target.z);
          queue.push(destId);
        }
      }
    };

    // Attach rooms reachable only via diagonal/named/one-way links at a
    // hint cell beside a placed neighbor, then grow the cardinal skeleton
    // hanging off each as it lands. Iterate until no progress.
    const attachAnchored = () => {
      let progress = true;
      while (progress) {
        progress = false;
        for (const id of ids) {
          if (placed.has(id)) continue;
          const room = town.rooms.get(id)!;
          const hint = this.relayoutHint(town, room, placed);
          if (!hint) continue;
          const spot = this.findFreeCell(town, hint.x, hint.y, hint.z);
          if (spot.x !== hint.x || spot.y !== hint.y) this.nudges++;
          placeAt(room, spot.x, spot.y, hint.z);
          growFrom(id);
          progress = true;
        }
      }
    };

    placeAt(root, 0, 0, 0);
    growFrom(rootId);
    attachAnchored();

    // Disconnected fragments: seed each at its old root-relative position
    // and re-grow from there.
    for (const id of ids) {
      if (placed.has(id)) continue;
      const room = town.rooms.get(id)!;
      const tx = room.x - origin.x;
      const ty = room.y - origin.y;
      const tz = room.z - origin.z;
      const spot = this.findFreeCell(town, tx, ty, tz);
      if (spot.x !== tx || spot.y !== ty) this.nudges++;
      placeAt(room, spot.x, spot.y, tz);
      growFrom(id);
      attachAnchored();
    }
  }

  /**
   * Placement hint for a still-unplaced room during relayout: prefer a
   * directional link to/from a placed room (the hint cell mirrors the
   * direction), else land beside a named-link neighbor (findFreeCell will
   * pick the nearest open cell around it).
   */
  private relayoutHint(
    town: Town,
    room: TownRoom,
    placed: Set<number>
  ): { x: number; y: number; z: number } | null {
    for (const [dir, destId] of Object.entries(room.links) as [TownDir, number][]) {
      if (!placed.has(destId)) continue;
      const dest = town.rooms.get(destId);
      if (!dest) continue;
      return this.placementTarget(dest, TOWN_REVERSE[dir]);
    }
    let named: { x: number; y: number; z: number } | null = null;
    for (const otherId of placed) {
      const other = town.rooms.get(otherId);
      if (!other) continue;
      for (const [dir, destId] of Object.entries(other.links) as [TownDir, number][]) {
        if (destId === room.id) return this.placementTarget(other, dir);
      }
      if (!named) {
        for (const destId of Object.values(other.namedLinks)) {
          if (destId === room.id) named = { x: other.x, y: other.y, z: other.z };
        }
      }
    }
    if (!named) {
      for (const destId of Object.values(room.namedLinks)) {
        if (!placed.has(destId)) continue;
        const dest = town.rooms.get(destId);
        if (dest) named = { x: dest.x, y: dest.y, z: dest.z };
      }
    }
    return named;
  }

  // -------------------------------------------------------------------------
  // Pathfinding
  // -------------------------------------------------------------------------

  /**
   * BFS over confirmed links (directional + named). Returns the command
   * sequence, or null when unreachable. Door edges cost the same — the walk
   * executor stops cleanly if a door turns out to be closed. Edges a walk
   * cannot take are skipped: portal and boat commands (walkableNamed:
   * routes were planned through false "enter portal" links), and a direction the room's own exits line has never listed (a
   * queue-desync scar the load cleanse would cut; until then it is a wall).
   */
  findPath(town: Town, fromId: number, toId: number): TownWalkStep[] | null {
    if (fromId === toId) return [];
    const prev = new Map<number, { from: number; step: TownWalkStep }>();
    const queue: number[] = [fromId];
    const seen = new Set<number>([fromId]);

    while (queue.length > 0) {
      const id = queue.shift()!;
      const room = town.rooms.get(id);
      if (!room) continue;
      for (const step of walkSteps(room)) {
        if (seen.has(step.toRoomId)) continue;
        seen.add(step.toRoomId);
        prev.set(step.toRoomId, { from: id, step });
        if (step.toRoomId === toId) {
          const path: TownWalkStep[] = [];
          let cur = toId;
          while (cur !== fromId) {
            const p = prev.get(cur)!;
            path.unshift(p.step);
            cur = p.from;
          }
          return path;
        }
        queue.push(step.toRoomId);
      }
    }
    return null;
  }

  /** How many steps findPath takes from a room to each room it can reach */
  walkDistances(town: Town, fromId: number): Map<number, number> {
    const steps = new Map<number, number>([[fromId, 0]]);
    // (A Map is walked in insertion order, rooms added on the way included)
    for (const [id, n] of steps) {
      const room = town.rooms.get(id);
      if (!room) continue;
      for (const { toRoomId } of walkSteps(room)) {
        if (!steps.has(toRoomId)) steps.set(toRoomId, n + 1);
      }
    }
    return steps;
  }

  // -------------------------------------------------------------------------
  // Queries for rendering
  // -------------------------------------------------------------------------

  roomsOnFloor(town: Town, z: number): TownRoom[] {
    const out: TownRoom[] = [];
    for (const room of town.rooms.values()) {
      if (room.z === z) out.push(room);
    }
    return out;
  }

  floorsOf(town: Town): number[] {
    const floors = new Set<number>();
    for (const room of town.rooms.values()) floors.add(room.z);
    return [...floors].sort((a, b) => a - b);
  }

  // -------------------------------------------------------------------------
  // Serialization
  // -------------------------------------------------------------------------

  /**
   * v2: coordinates produced by stretch-on-collision placement (or healed
   * by relayoutTown). Pre-v2 saves carry nudge-scarred layouts and are
   * re-laid-out from the link graph once on load.
   */
  serialize(): unknown {
    return {
      v: 2,
      iconRules: ROOM_ICON_RULES,
      nextTownId: this.nextTownId,
      pos: this.pos,
      portalDests: Object.fromEntries(this.portalDests),
      ...(this.portalUsers.size > 0 ? { portalUsers: [...this.portalUsers] } : {}),
      teleportReturn: this.teleportReturn,
      ...(this.places.size > 0 ? { places: Object.fromEntries(this.places) } : {}),
      ...(this.renumbered > 0 ? { renumbered: this.renumbered } : {}),
      volatileSentences: [...this.volatileSentences],
      volatilePending: Object.fromEntries(
        [...this.volatilePending].map(([k, ids]) => [k, [...ids]])
      ),
      towns: [...this.towns.values()].map((t) => ({
        id: t.id,
        name: t.name,
        anchors: t.anchors,
        ...(t.ways && t.ways.length > 0 ? { ways: t.ways } : {}),
        nextRoomId: t.nextRoomId,
        entryRoomId: t.entryRoomId,
        rooms: [...t.rooms.values()],
        ...(t.namedAt ? { namedAt: t.namedAt } : {}),
        ...(t.arrangedAt ? { arrangedAt: t.arrangedAt } : {}),
        ...(t.layout && t.layout.size > 0
          ? {
              layout: [...t.layout]
                .filter(([id]) => t.rooms.has(id))
                .map(([id, c]) => [id, c.x, c.y]),
            }
          : {}),
      })),
    };
  }

  static deserialize(data: unknown): TownMapStore {
    const store = new TownMapStore();
    if (!data || typeof data !== 'object') return store;
    const d = data as {
      v?: number;
      nextTownId?: number;
      towns?: Array<{
        id: number;
        name: string;
        anchors: Record<string, number>;
        nextRoomId: number;
        entryRoomId: number | null;
        rooms: TownRoom[];
        layout?: unknown;
        namedAt?: unknown;
        arrangedAt?: unknown;
        ways?: unknown;
      }>;
    };
    if (!Array.isArray(d.towns)) return store;
    store.nextTownId = d.nextTownId ?? 0;
    const iconRules = (d as { iconRules?: number }).iconRules ?? 1;
    const renumbered = (d as { renumbered?: unknown }).renumbered;
    if (typeof renumbered === 'number' && Number.isInteger(renumbered) && renumbered > 0) {
      store.renumbered = renumbered;
    }
    for (const t of d.towns) {
      const town: Town = {
        id: t.id,
        name: t.name ?? 'Town',
        anchors:
          t.anchors && typeof t.anchors === 'object' && !Array.isArray(t.anchors) ? t.anchors : {},
        rooms: new Map(),
        grid: new Map(),
        nextRoomId: t.nextRoomId ?? 0,
        entryRoomId: t.entryRoomId ?? null,
      };
      for (const r of t.rooms ?? []) {
        const room: TownRoom = {
          ...r,
          exitsEver: r.exitsEver ?? [...(r.exits ?? [])],
          openDoorDirs: r.openDoorDirs ?? [],
          portal: r.portal ?? false,
          // Classify pre-existing rooms on load; explicit choices persist
          icon:
            iconRules < ROOM_ICON_RULES || r.icon === undefined
              ? upgradeRoomIcon(
                  r.icon ?? null,
                  r.name ?? '',
                  r.desc ?? '',
                  r.icon === undefined ? 1 : iconRules
                )
              : r.icon,
          links: r.links ?? {},
          namedLinks: r.namedLinks ?? {},
          notes: r.notes ?? '',
        };
        if (typeof room.label !== 'string' || !room.label) delete room.label;
        const boxes = readBoxes(r.boxes);
        delete room.boxes;
        if (boxes) room.boxes = boxes;
        if (typeof room.num !== 'string' || !room.num) delete room.num;
        if (room.numFirm !== true || !room.num) delete room.numFirm;
        // (Never newer than the renumberings the map has seen)
        const era: unknown = room.numEra;
        delete room.numEra;
        if (room.num && typeof era === 'number' && Number.isInteger(era) && era > 0) {
          if (store.renumbered > 0) room.numEra = Math.min(era, store.renumbered);
        }
        // Optional field: absent unless a door was seen (see doorNounsOf)
        if (
          typeof room.doorNouns !== 'object' ||
          !room.doorNouns ||
          Array.isArray(room.doorNouns)
        ) {
          delete room.doorNouns;
        }
        town.rooms.set(r.id, room);
        town.grid.set(gridKey(r.x, r.y, r.z), r.id);
      }
      if (typeof t.namedAt === 'number') town.namedAt = t.namedAt;
      if (typeof t.arrangedAt === 'number') town.arrangedAt = t.arrangedAt;
      if (Array.isArray(t.layout)) {
        const layout = new Map<number, { x: number; y: number }>();
        for (const e of t.layout) {
          if (!Array.isArray(e) || e.length !== 3 || !e.every((v) => Number.isInteger(v))) continue;
          if (town.rooms.has(e[0])) layout.set(e[0], { x: e[1], y: e[2] });
        }
        if (layout.size > 0) town.layout = layout;
      }
      addWays(town, readWays(t.ways, town.rooms));
      store.towns.set(town.id, town);
      if (town.id >= store.nextTownId) store.nextTownId = town.id + 1;
    }
    // Boats are no town rooms (see TownLocalizer.onBoardBoat), but saves
    // made before boats were recognized filed them as ones:
    // "Westmore Dock -[enter rowboat]-> In a Rowboat" and "North Pier
    // -[enter galley]-> Oar Deck". Cut every boat room, and with it any room
    // only boat rooms connect to (below a galley's hatch). Before the
    // position checks below: a position on a boat is no position.
    for (const town of [...store.towns.values()]) {
      // (A town that was nothing but a boat: a login aboard used to start one)
      if (cutBoatRooms(town) > 0 && town.rooms.size === 0) store.towns.delete(town.id);
    }
    store.readRest(d);
    // Identity headlines can never be world-state prose — drop any learned
    // (or pending) volatile sentence matching a room's first sentence.
    // Heals saves poisoned before learnVolatileDesc gained its headline
    // guard: the Blue Pearl Inn's "second/third floor" hallway headlines
    // got learned as volatile, gluing the inn's floors together.
    const headlines = new Set<string>();
    for (const town of store.towns.values()) {
      for (const r of town.rooms.values()) {
        const first = splitSentences(r.desc ?? '')[0];
        if (first) headlines.add(first);
        const firstShown = splitSentences(r.descFirst ?? '')[0];
        if (firstShown) headlines.add(firstShown);
      }
    }
    for (const s of [...store.volatileSentences]) {
      if (headlines.has(s)) store.volatileSentences.delete(s);
    }
    for (const k of [...store.volatilePending.keys()]) {
      if (k.split('\0').some((s) => headlines.has(s))) store.volatilePending.delete(k);
    }
    // Ground-truth link invariant: a lateral move can never change floors,
    // and stairs move exactly one. Every placement path preserves that
    // (placementTarget, findFreeCell, stretch all keep z), so a recorded
    // link violating it can only be a cross-floor merge scar — mirror-
    // identical stacked floors reusing each other's rooms (the rangers'
    // keep bedrooms, the Blue Pearl Inn hallways) before the localizer
    // gained its floor filter. Sever such links; walking the exit again
    // maps the real destination. Must run BEFORE the relayout migration,
    // which embeds rooms by following links.
    for (const town of store.towns.values()) {
      for (const room of town.rooms.values()) {
        for (const [dir, id] of Object.entries(room.links) as [TownDir, number][]) {
          const dest = id !== undefined ? town.rooms.get(id) : undefined;
          if (!dest) continue;
          const dz = dir === 'u' ? 1 : dir === 'd' ? -1 : 0;
          if (dest.z !== room.z + dz) delete room.links[dir];
        }
      }
    }
    // Second link invariant: a link must be possible per both rooms' own
    // exits lines (see linkContradicted). Severs queue-desync scars from
    // unrecognized soft move failures, which healed-over saves carry as
    // wrong-direction links — those links then block the reuse guards from
    // ever re-matching the real room, duplicating it on every revisit.
    for (const town of store.towns.values()) {
      for (const room of town.rooms.values()) {
        for (const [dir, id] of Object.entries(room.links) as [TownDir, number][]) {
          const dest = id !== undefined ? town.rooms.get(id) : undefined;
          if (!dest) continue;
          if (linkContradicted(room, dir, dest)) delete room.links[dir];
        }
      }
    }
    // Named-link invariants: links a FAILED named move forged before the
    // localizer could recognize one ("What ?" consumed nothing; the next
    // block was taken as the move's destination). A portal command is never
    // a named exit (isPortalCommand); a named exit never leads back into its
    // own room (a dead move consuming a look's re-print); "out" / "back" /
    // "exit" lead nowhere from a room whose exits line doesn't list the word
    // (the Armory -[out]-> Bailey after "What ?"). A false "enter portal"
    // link can be the ONLY way to a phantom component, so a walk there would
    // send "enter portal" beside a real portal.
    for (const town of store.towns.values()) {
      for (const room of town.rooms.values()) {
        const listsExits = room.exitsEver.length > 0 || room.namedExits.length > 0;
        for (const [cmd, id] of Object.entries(room.namedLinks)) {
          if (
            id === room.id ||
            isPortalCommand(cmd) ||
            (LISTED_NAMED_EXITS.has(cmd) && listsExits && !room.namedExits.includes(cmd))
          ) {
            delete room.namedLinks[cmd];
          }
        }
      }
    }
    // Pre-v2 layouts were nudge-scarred (and last-write-wins above can
    // silently collapse corrupt duplicate cells) — re-embed once from the
    // link graph. v2 coordinates load verbatim, keeping maps stable.
    if ((d.v ?? 0) < 2) {
      for (const town of store.towns.values()) store.relayoutTown(town);
    }
    return store;
  }

  /** What is saved beside the towns, whose rooms it names: those are here already */
  private readRest(data: object): void {
    const d = data as {
      pos?: TownPos | null;
      teleportReturn?: TownPos | null;
      places?: Record<string, Partial<TownPlace> | null> | null;
      volatileSentences?: unknown;
      volatilePending?: Record<string, unknown> | null;
      portalUsers?: unknown;
      portalDests?: Record<string, TownPos> | null;
    };
    const validPos = (p: TownPos | null | undefined): TownPos | null =>
      p &&
      typeof p.townId === 'number' &&
      typeof p.roomId === 'number' &&
      this.towns.get(p.townId)?.rooms.has(p.roomId)
        ? p
        : null;
    this.pos = validPos(d.pos);
    this.teleportReturn = validPos(d.teleportReturn);
    for (const [character, p] of Object.entries(d.places ?? {})) {
      this.places.set(character, {
        pos: validPos(p?.pos),
        teleportReturn: validPos(p?.teleportReturn),
      });
    }
    if (Array.isArray(d.volatileSentences)) {
      for (const s of d.volatileSentences.slice(0, VOLATILE_MAX)) {
        if (typeof s === 'string') this.volatileSentences.add(s);
      }
    }
    const pending = d.volatilePending;
    if (pending && typeof pending === 'object') {
      for (const [k, ids] of Object.entries(pending).slice(0, VOLATILE_PENDING_MAX)) {
        if (Array.isArray(ids)) {
          this.volatilePending.set(k, new Set(ids.filter((n) => typeof n === 'number')));
        }
      }
    }
    if (Array.isArray(d.portalUsers)) {
      for (const name of d.portalUsers) if (typeof name === 'string') this.portalUsers.add(name);
    }
    if (d.portalDests && typeof d.portalDests === 'object') {
      for (const [key, dest] of Object.entries(d.portalDests)) {
        if (validPos(dest)) {
          this.portalDests.set(key, { townId: dest.townId, roomId: dest.roomId });
        }
      }
    }
  }

  /**
   * For a copy of another map (mapNews.ts): `changed` holds the towns that are
   * new or different there now, each with all of its rooms; `gone`, those it
   * does not have any more; `rest`, all that is saved beside the towns.
   */
  takeOver(changed: TownMapStore, gone: readonly number[], rest: object): void {
    for (const id of gone) this.towns.delete(id);
    for (const [id, town] of changed.towns) this.towns.set(id, town);
    this.nextTownId = changed.nextTownId;
    this.renumbered = changed.renumbered;
    this.places.clear();
    this.volatileSentences.clear();
    this.volatilePending.clear();
    this.portalUsers.clear();
    this.portalDests.clear();
    this.readRest(rest);
  }
}
