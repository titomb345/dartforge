/**
 * Town localizer — decides which room the player is in after each town
 * room block.
 *
 * Strategy (mirrors the hex localizer's "correlate, don't trust the queue"):
 *  - A FIFO queue of pending movement commands predicts the next room.
 *  - When a room block arrives, the prediction is VERIFIED against the
 *    block's fingerprint (name; exits leniently). Silent move failures
 *    desync FIFO queues — corpus mining proved it — so a failed prediction
 *    falls back to correlating the block against the current room and all
 *    linked neighbors before going lost.
 *  - Lost-in-town relocalizes by a unique strict fingerprint match
 *    (name + exits dir-set) within the town.
 *  - Towns are keyed by the hex entered from. Entering from a new hex first
 *    tries to match the arrival room against known towns' entry rooms
 *    (towns often have several entrances) before creating a new town.
 *
 * Purely a town module: never touches the hex engine.
 */

import { DOOR_COMMAND_RE, doorCommandNoun, type DoorAhead } from './doorSequence';
import {
  BOAT_ROOM_NAMES,
  LISTED_NAMED_EXITS,
  TOWN_DIR_ALIASES,
  TOWN_DIR_VEC,
  TOWN_REVERSE,
  type TownDir,
  type TownRoomBlock,
} from './townParser';
import {
  TownMapStore,
  descUsable,
  isPortalCommand,
  linkContradicted,
  ownIcon,
  parseHexAnchor,
  type FuseOptions,
  type Town,
  type TownMergeResult,
  type TownRoom,
  type TownPos,
} from './townMap';
import { joinBoxes } from './demonBoxes';
import { roomInfoNames, townExitsOf, type GmcpRoomInfo } from './gmcpRoom';
import { linkedDirectly } from './townMapEdit';
import { EnterTracker, learnWay, remapWays } from './townDoorways';

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

/** Pending moves older than this are dropped (ms) */
const QUEUE_MAX_AGE = 20_000;
/**
 * Max queued pending moves. When full, the NEWEST move is dropped: the
 * server still runs every command in order, so the head stays aligned and
 * only the dropped move's block falls back to correlation. Dropping the
 * OLDEST shifted every later block onto the wrong move (a lag spike:
 * session_2026-09-28T14-32-22-078.log:7175, fourteen moves typed into 4 s
 * of lag lost `w` and the portal command, so the transit kept nothing and
 * six blocks resolved by correlation). 30 holds any typed burst; the 20 s
 * expiry bounds staleness.
 */
const QUEUE_MAX_LEN = 30;
/**
 * Named moves sent within this window of each other came from ONE alias
 * expansion (the app awaits each send, a few ms apart; typing takes far
 * longer): Bill's "ep" = enter path + enter pool, "eg" = enter glade /
 * enter graveyard / enter grave — mutually exclusive tries, at most one of
 * which can be the move that printed the next block.
 */
const NAMED_BURST_MS = 50;
/** Max same-fingerprint candidates a first-use named exit judges between */
const NAMED_REUSE_MAX = 8;
/**
 * An unexplainable room block arriving this long after the previous one is
 * treated as a fresh town entry, not a jump within the current town. Guards
 * against boat rides gluing two port towns together: below deck there are
 * no wilderness surveys, so without this the arrival pier would be filed
 * into the departure town.
 */
const CONTINUITY_GAP_MS = 180_000;
/** Search radius (grid cells) for proximity-based room reuse */
const NEAR_RADIUS = 4;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TownMoveKind =
  /** `verb`: the movement verb the direction was sent with ("lead e").
   *  `forced`: a group leader moved the player (onForcedMove) — nobody sent
   *  it. */
  | { kind: 'dir'; dir: TownDir; at: number; verb?: string; forced?: true }
  /** `verb`: a movement-mode verb put in front of the exit ("lead out") */
  | { kind: 'named'; cmd: string; at: number; verb?: string; forced?: true }
  | { kind: 'look'; at: number };

export type TownMove = TownMoveKind & {
  /** Doors closed right behind this move (see noteDoorClose): they run in
   *  the room it lands in, and are recorded shut there once it does */
  closeAfter?: TownDir[];
};

type NamedMove = Extract<TownMove, { kind: 'named' }>;

export type TownResolutionKind =
  | 'entered' // first room after coming in from the wilderness
  | 'expected' // prediction verified
  | 'new-room' // moved into an unmapped room (frontier)
  | 'jumped' // unexplained room (hidden alias/forced move) — floating room created
  | 'stationary' // look / re-print of the current room
  | 'corrected' // prediction failed; a neighbor correlation won
  | 'relocalized' // was lost; unique fingerprint match
  | 'aboard' // a boat's room (see onBoardBoat): not mapped, no position
  | 'lost'; // could not resolve

export interface TownResolution {
  kind: TownResolutionKind;
  pos: TownPos | null;
  /** The move that was confirmed, if any */
  moved: TownMove | null;
  /** Rooms fused during this resolution (structural merge probe): the
   *  moved component's town and the town it joined (equal for a duplicate
   *  component inside one town) */
  merged?: { from: number; into: number } & TownMergeResult;
}

/**
 * What an "It is pitch black." line did (see onDarkArrival) — the live walk
 * executor gets no room block for a dark step, so this is its only word on
 * whether the step landed where the route said:
 *  - 'transit':  the dark arrival of a portal/teleport transit (no move spent)
 *  - 'none':     outdoors, or nothing queued — no move of the player's spent
 *  - 'look':     a queued look was answered with darkness; nobody moved
 *  - 'advanced': a move spent along a walked link; map.pos is its room
 *  - 'unknown':  a move spent with no walked link (an unmapped dark room), or
 *                while the position was already unknown
 */
export type DarkArrival = 'transit' | 'none' | 'look' | 'advanced' | 'unknown';

/** What a town Room.Info did (see TownLocalizer.onRoomInfo) */
export type TownRoomInfoKind =
  | 'ignored' // a hex's, aboard, outdoors, or no number
  | 'stamped' // the room got its number (or the game's new one, after a reboot, or in place of one never confirmed)
  | 'confirmed' // the room already had it
  | 'fused' // the room and another numbered one are one: folded together
  | 'moved' // the player was in another (numbered) room: position moved there
  | 'relocalized' // the position was unknown: placed by number
  | 'ambiguous' // the number is on a look-alike nearby, never confirmed there: nothing changed
  | 'refused' // a fold the number asked for was refused: the rooms differ, and the one the engine is not in lost the number
  | 'mismatch'; // it does not fit the room the engine is in, and names no known room

/**
 * Whether the room numbers saved on the map are still the game's (see
 * TownLocalizer.onRoomInfo): 'unknown' until a message settles it this
 * session, 'same' once a saved number came back, 'new' once rooms that fit
 * came back with new numbers and none with its old one (a reboot). A 'new'
 * session counts the renumbering on the map (TownMapStore.renumbered), so a
 * number not sent since stays one from before it in every later session.
 */
type NumberEra = 'unknown' | 'same' | 'new';

/** Rooms this many walked links apart or fewer (named exits included) are
 *  told apart, never folded, on a number alone (see onRoomInfo) */
const TWIN_STEPS = 3;
/** Stale numbers that must miss, with none found again, before the session
 *  counts as a new era of numbers (a reboot renumbers every room) */
const NEW_ERA_MISSES = 2;
/** Visits on which messages moved the position off a room without a number
 *  to the same numbered room before it is folded into that room alone, when
 *  a fold with its neighbors is refused (see isCopyOf) */
const COPY_ALONE_VISITS = 3;

export interface TownRoomInfoResolution {
  kind: TownRoomInfoKind;
  pos: TownPos | null;
  /** Rooms folded away (kind 'fused'), copies of the same room included */
  folded?: number;
  /** A component or town was merged ('fused' across components or towns) */
  merged?: { from: number; into: number } & TownMergeResult;
  /** Nothing the map shows changed, only what is saved about the numbers
   *  (kind 'confirmed'): worth a save, not a redraw */
  unseen?: boolean;
}

/** How the player reached the room they are in (see TownLocalizer.onRoomInfo) */
interface Arrival {
  from: TownPos | null;
  move: TownMove | null;
  to: TownPos;
  /** `to` is a room this very arrival created (a new room or a floater) */
  created?: boolean;
  /** A message settled `from` on the visit the move left it (see moveTo) */
  fromSettled?: boolean;
}

/** A room as of one visit (see TownLocalizer.visit) */
type VisitMark = TownPos & { visit: number };

/** The localizer's own folds refuse on a contradiction (TownMapStore.fusePlan) */
const STRICT_FUSE: FuseOptions = { strict: true };
/** A copy the room numbers proved, folded without its neighbors (isCopyOf) */
const ALONE_FUSE: FuseOptions = { alone: true };

/** A room the game's number was found on */
type Holder = { town: Town; room: TownRoom };
const posOf = (h: Holder): TownPos => ({ townId: h.town.id, roomId: h.room.id });

/** The room loses its game room number */
function clearNum(room: TownRoom): void {
  delete room.num;
  delete room.numFirm;
  delete room.numEra;
}

/**
 * Commands that lead through non-directional exits. "in" is an exit word
 * (643 corpus exits lines list it; movementMode.ts prefixes it like a
 * direction). "leave" is NOT a move: it is DartMUD's party command ("You
 * leave the party." x213 in the MUSH corpus) — queued as one, a typo'd
 * "leave aprty" claimed the next real move's block as a named exit.
 */
const NAMED_MOVE_WORDS = new Set(['enter', 'board', 'exit', 'out', 'back', 'disembark', 'in']);
/**
 * Verbs that move the player in the direction that follows. App.tsx applies
 * the movement mode AFTER logging and BEFORE tracking, so in Leading mode
 * every bare direction (and bare named exit) reaches the tracker as
 * "lead n" / "lead out" — the town engine used to drop all of them (18
 * indoor moves in session_2026-09-17T02-43-52-553.log). "leap east" is the
 * Sepulcher chasm crossing, "swim n" the Blue Pearl pool. NOT "row": rowing
 * moves the BOAT across hexes (each stroke prints a wilderness survey and
 * then the boat's own room) — the hex localizer tracks "row <dir>".
 */
const DIR_MOVE_VERBS = new Set(['go', 'sneak', 'climb', 'lead', 'swim', 'leap']);

/** Named moves that may take the player off a boat, besides the exit words
 *  its rooms list (see TownLocalizer.noteBoatCommand) */
const DISEMBARK_WORDS: ReadonlySet<string> = new Set(['exit', 'out', 'disembark']);

/**
 * Aboard a boat (see TownLocalizer.onBoardBoat). `rooms`: the names of the
 * boat's rooms seen this trip; `exits`: the exit words they list;
 * `leaving`: 'maybe' after a command that can take the player ashore (an
 * exit word: it may fail, and the next block is the boat again), 'sure'
 * after "You climb out of the rowboat."
 */
interface BoatTrip {
  rooms: Set<string>;
  exits: Set<string>;
  leaving: 'no' | 'maybe' | 'sure';
}

/**
 * Commands the app sends on its own that never draw "What ?" (App.tsx
 * LOGIN_COMMANDS; the alignment / who / held-equipment timers of
 * useTimerEngines.ts resend three of them). They pass through trackCommand
 * like every send but are never logged, so counting them as possible
 * "What ?" sources (see onUnknownCommand) would make the live app absorb a
 * dead named move's reply that the replay pops: the 07-16 `port` that
 * corrupted Bill's market plaza came right after an alignment / who / equip
 * sync. Keep in step with LOGIN_COMMANDS — though a sync missing here only
 * costs pops (its reply is waited for in vain), never a wrong one.
 */
const APP_SYNC_COMMANDS: ReadonlySet<string> = new Set([
  'hp',
  'score',
  'show combat allocation:all',
  'show magic allocation',
  'show alignment',
  'show stats',
  'who',
  'equip held',
]);

/**
 * Classify an outgoing command as a town move (or not). DartMUD commands
 * are case-sensitive: all 7 upper-case commands in the corpus ("W", "S",
 * "U", "L", "OUT") were answered "What ?" — lower-casing queued them as
 * moves, and the dead "OUT" / "U" filed the Bone Pit one floor up. So the
 * command is only whitespace-normalized, and a capitalized verb is no move.
 */
export function classifyTownCommand(command: string, now: number): TownMove | null {
  const cmd = command.trim().replace(/\s+/g, ' ');
  if (!cmd) return null;
  if (cmd === 'l' || cmd === 'look' || cmd === 'lo') return { kind: 'look', at: now };
  const dir = TOWN_DIR_ALIASES[cmd];
  if (dir) return { kind: 'dir', dir, at: now };
  const space = cmd.indexOf(' ');
  const first = space > 0 ? cmd.slice(0, space) : cmd;
  if (space > 0 && DIR_MOVE_VERBS.has(first)) {
    const rest = cmd.slice(space + 1);
    const d = TOWN_DIR_ALIASES[rest];
    if (d) return { kind: 'dir', dir: d, at: now, verb: first };
    // "climb branch": climbing an object is an exit of its own (Shady
    // Islet -> Terrace), recorded with its verb
    if (first === 'climb') return { kind: 'named', cmd, at: now };
    // A movement verb on a named exit ("lead out") walks that exit; it is
    // recorded bare, the way a walk sends it (the mode prefixes it again)
    if (NAMED_MOVE_WORDS.has(rest.split(' ')[0])) {
      return { kind: 'named', cmd: rest, at: now, verb: first };
    }
  }
  if (NAMED_MOVE_WORDS.has(first)) return { kind: 'named', cmd, at: now };
  return null;
}

/** A move that led outdoors, as the command that walks it again (the
 *  movement mode adds its own verb) */
function wayOutCommand(move: TownMove | undefined): string | null {
  if (!move || move.kind === 'look') return null;
  if (move.kind === 'named') return move.cmd;
  const own = move.verb === 'swim' || move.verb === 'climb' || move.verb === 'leap';
  return own ? `${move.verb} ${move.dir}` : move.dir;
}

/** The verb a "<Verb> what?" reply to this move would name (a forced move
 *  was never sent: no reply names it) */
function replyVerb(m: TownMove): string | undefined {
  if (m.kind === 'look' || m.forced) return undefined;
  if (m.verb) return m.verb;
  return m.kind === 'named' ? m.cmd.split(' ')[0] : undefined;
}

/**
 * Can this move be answered "What ?"? A bare direction always parses
 * indoors ("There is no exit in that direction." is its failure); a named
 * move whose exit or object isn't here does not ("enter portal", "out"),
 * nor does a movement verb the server rejects ("lead e" with nobody to
 * lead: session_2026-09-17T02-43-52-553.log:26292). A forced move is the
 * server's own doing: never answered.
 */
function canDrawWhat(m: TownMove): boolean {
  if (m.kind === 'look' || m.forced) return false;
  return m.kind === 'named' || m.verb !== undefined;
}

/**
 * Commands that set off a messaged teleport (TELEPORT_TRANSIT_RE): the OOC
 * realm's "plane shift" — no move, so the localizer notes where it was sent
 * among the moves — and the temple pools' "enter pool", a named move like
 * any other ("enter pool" is also the Blue Pearl Inn's swimming pool, a
 * plain exit: only the transit line makes it a teleport).
 */
const PLANE_SHIFT = 'plane shift';
function isTeleportCommand(cmd: string): boolean {
  return cmd === PLANE_SHIFT || cmd === 'enter pool';
}

/** "close e door", "close u trapdoor", "close trapdoor", "close s" — see
 *  noteDoorClose */
const DOOR_CLOSE_RE = /^close (?:([a-z]+) )?([a-z]+)$/;
/** The same for "open": see noteDoorOpen */
const DOOR_OPEN_RE = /^open (?:([a-z]+) )?([a-z]+)$/;

// ---------------------------------------------------------------------------
// Localizer
// ---------------------------------------------------------------------------

export class TownLocalizer {
  private queue: TownMove[] = [];
  /** The door the player opened by hand last (see noteDoorOpen) */
  private opened: { townId: number; roomId: number; dir: TownDir } | null = null;
  /** True while the player is inside a town (activated by room blocks) */
  active = false;
  /** True when inside a town but position is unknown */
  lost = false;
  /** Diagnostic: a known link predicted a room the block didn't match */
  linkMisses = 0;
  /** Diagnostic: mispredicting links replaced by a confident destination */
  linkHeals = 0;
  /** Timestamp of the last resolved room block (continuity tracking) */
  private lastBlockAt = 0;

  /**
   * Reply bookkeeping (see onUnknownCommand): `sends` counts the non-move
   * commands sent while indoors (app syncs excluded), `answered` how many of
   * them are known to have been answered; each queued move remembers how
   * many non-move sends preceded it.
   */
  private sends = 0;
  private answered = 0;
  private sendsBefore = new WeakMap<TownMove, number>();
  /** Moves queued when a "What ?" the head could have drawn was credited to
   *  an earlier command instead — their replies may be one off (see the
   *  named branch) */
  private doubtful = new WeakSet<TownMove>();
  /** The non-move send count at the latest "plane shift" (see onTeleport) */
  private teleportSend: number | null = null;
  /**
   * A messaged teleport is under way (onTeleport): the next room block is
   * its arrival. `from`: the room it left, when known — remembered as the
   * way back (TownMapStore.teleportReturn) once the arrival resolves.
   */
  private pendingTeleport: { from: TownPos | null } | null = null;
  /**
   * The player stepped into an unmapped room in the dark (onDarkArrival):
   * map.pos is the room they left, no longer where they stand. One-shot —
   * the next block resolves by correlation alone.
   */
  private darkUnanchored = false;
  /**
   * ... and they got there by a transit (a portal or teleport whose arrival
   * room was unlit — see onDarkArrival): somewhere the departure's town says
   * nothing about, so the next block is a fresh entry. Set only with
   * darkUnanchored, and cleared with it.
   */
  private darkTransit = false;
  /**
   * No wilderness survey since the last login: the hex position the owner
   * passes as the anchor is the hex localizer's position from its LAST
   * survey, which after a login can belong to another session altogether
   * (the player traveled with another client, or logged out in a town the
   * portal network delivered them to). 8 of the 17 hex-anchor collisions the
   * corpus replay learned were seeded that way — Tobermore's Servants
   * Quarters learned for the Eris hex 0:7,5 at a login
   * (session_2026-07-31T06-20-22-318.log:9), the Eris Assembly Hall for the
   * Cove hex 0:-9,25 (07-04T13-54-29-349.log:12) — so until a survey places
   * the player again, town entries neither use nor learn anchors.
   */
  private anchorStale = false;
  /** The ways in typed outdoors (townDoorways.ts) */
  private readonly enters = new EnterTracker();
  /** On a boat (see onBoardBoat), else null */
  private boat: BoatTrip | null = null;
  /** How the player reached the current room, while it is known */
  private arrival: Arrival | null = null;
  /** Room numbers the game sent since the last login */
  private numsSeen = new Set<string>();
  private numberEra: NumberEra = 'unknown';
  /** Rooms that fit their message but came back with another number,
   *  since the last login */
  private staleMisses = 0;
  /** Saved numbers the game sent again, since the last login */
  private numsBack = 0;
  /** This session counted a renumbering on the map (renumbering()) */
  private renumberedNow = false;
  /**
   * Visits, for Room.Info (see TownRoom.numFirm): a room block that puts
   * the engine in another room than the last one starts a new visit. A
   * number is confirmed only on a later visit than the one that stamped
   * it: a second message on the same visit (the login burst, then the
   * answer to the client's greeting) repeats the engine's one guess.
   */
  private visit = 0;
  /** The room of the current visit */
  private visitAt: TownPos | null = null;
  /** The next block is the first after a login: it continues the visit of
   *  the saved position when it resumes there */
  private loginVisit = false;
  /** The room this visit stamped (from a login, the saved position: it may
   *  have been stamped just before the logout) */
  private stampedIn: VisitMark | null = null;
  /** The room a message's number put or kept the position in, this visit:
   *  another number on the same visit means the player has moved on */
  private settledIn: VisitMark | null = null;
  /**
   * The room's text came again since settledIn, with no move to explain it:
   * the player may have stepped unseen into a look-alike, so the settle no
   * longer vouches for the room the next move leaves (Arrival.fromSettled).
   * The next settle clears it.
   */
  private settleDoubted = false;
  /**
   * What the game's messages said of each room's number while the engine
   * stood in the room, since the map was loaded: the visits that confirmed
   * it and the visits that contradicted it (see doubtNumber). Kept over
   * logins (clearing it at each one measured slightly worse in town-sim)
   */
  private verdicts = new WeakMap<TownRoom, { confirmed: Set<number>; contradicted: Set<number> }>();
  /**
   * Rooms without a number that a message moved the position off, since
   * the map was loaded (kept over logins, like verdicts): the numbered
   * room it moved to, and the visits it did so on (see isCopyOf)
   */
  private movedOff = new WeakMap<TownRoom, { to: TownRoom; visits: Set<number> }>();
  /**
   * Exits that messages showed leading elsewhere than the map has them,
   * from a room no message had settled on that visit, since the map was
   * loaded: by room and exit, the room they led to and the visits that
   * showed it (see mayRepoint)
   */
  private relinkVotes = new WeakMap<TownRoom, Map<string, { to: number; visits: Set<number> }>>();

  constructor(private map: TownMapStore) {}

  /** True while the player is on a boat (whose rooms are not mapped) */
  get aboard(): boolean {
    return this.boat !== null;
  }

  get pendingMoves(): readonly TownMove[] {
    return this.queue;
  }

  /** Where the player stands, when the localizer knows: inside a town, not
   *  lost, not in an unmapped dark room */
  private where(): TownPos | null {
    return this.active && !this.lost && !this.darkUnanchored ? this.map.pos : null;
  }

  /**
   * What trackCommand would queue for this command right now — a move, a
   * look, or nothing — without queueing it: the live walk executor tells
   * the player's own moves from its steps by it. Exit words count only
   * where the map has them (see exitWordMove), as when tracked.
   */
  classifyCommand(command: string, now: number): TownMove | null {
    if (!this.active) return null;
    return classifyTownCommand(command, now) ?? this.exitWordMove(command, now);
  }

  /** Track an outgoing command. Only queues while indoors. */
  trackCommand(command: string, now: number): boolean {
    if (this.boat) {
      this.noteBoatCommand(command, now);
      return false;
    }
    if (!this.active) {
      this.enters.onCommand(command, now);
      return false;
    }
    const move = this.classifyCommand(command, now);
    if (!move) {
      // A bare Enter reaches here as '' (the input's raw-send fallback) and
      // draws no reply at all — counting it would leave a reply owed forever
      const cmd = command.trim();
      if (cmd && !APP_SYNC_COMMANDS.has(cmd)) this.sends++;
      const norm = cmd.replace(/\s+/g, ' ');
      if (norm === PLANE_SHIFT) this.teleportSend = this.sends;
      this.noteDoorOpen(norm);
      this.noteDoorClose(norm);
      return false;
    }
    if (this.queue.length >= QUEUE_MAX_LEN) return true; // full: drop the newest (see QUEUE_MAX_LEN)
    this.sendsBefore.set(move, this.sends);
    this.queue.push(move);
    return true;
  }

  /**
   * Door state after a crossing. A door crossing (the /door built-in, a
   * walk's door step) fires unlock / open / MOVE / close / lock blind, so
   * the arrival block prints BEFORE the close runs and lists the door just
   * crossed as open — and touchRoom recorded it so: of 1,440 corpus door
   * opens sent after an exits line, 112 found the door the line called open
   * closed, 104 of them the door the player had just come through and
   * closed (none the other way round). A walk leaving by that door sent a
   * bare move into it ("The gate is closed." — walk stopped at step one;
   * session_2026-07-04T20-38-50-676.log:1317-1344). Commands run in order,
   * so a close sent while moves are queued runs in the room the LAST of
   * them lands in: it rides on that move (closeAfter) and the door is
   * recorded shut — both sides — once the move lands (the /door sequence's
   * "close <reverse> door" is the door just crossed). With nothing queued it
   * is the current room's door, shut now. A close without a direction
   * ("close trapdoor": 5 DF sends, all with nothing queued) names the
   * room's one door with that noun. Only closes are trusted (see
   * TownMapStore.markDoorClosed).
   */
  private noteDoorClose(cmd: string): void {
    const m = DOOR_CLOSE_RE.exec(cmd);
    if (!m) return;
    this.opened = null;
    const [, first, last] = m;
    const dir: TownDir | undefined = TOWN_DIR_ALIASES[first ?? last];
    if (dir) {
      const queued = this.queue[this.queue.length - 1];
      if (queued) {
        (queued.closeAfter ??= []).push(dir);
        return;
      }
      const pos = this.where();
      if (pos) this.map.markDoorClosed(pos, dir);
      return;
    }
    const pos = this.queue.length === 0 ? this.where() : null;
    const room = this.map.room(pos);
    if (!pos || !room?.doorNouns) return;
    const doors = (Object.entries(room.doorNouns) as [TownDir, string][]).filter(
      ([, noun]) => noun === last
    );
    if (doors.length === 1) this.map.markDoorClosed(pos, doors[0][0]);
  }

  /**
   * A door the player opens by hand: the step after it is a plain one
   * (doorAhead), not one that closes and locks it behind them. No exits line
   * tells of it, and the command alone is no proof (it may be locked), so
   * the map is left as it is: the walker would send a bare move into it.
   */
  private noteDoorOpen(cmd: string): void {
    const m = DOOR_OPEN_RE.exec(cmd);
    const ahead = m && this.roomAhead();
    if (!m || !ahead?.room) return;
    const { town, room } = ahead;
    const [, first, last] = m;
    const named = room.doorDirs.filter((d) => doorCommandNoun(room.doorNouns?.[d]) === last);
    const dir = TOWN_DIR_ALIASES[first ?? last] ?? (named.length === 1 ? named[0] : undefined);
    if (dir && room.doorDirs.includes(dir)) this.opened = { townId: town.id, roomId: room.id, dir };
  }

  /** The game says a door is locked: it did not open */
  onDoorLocked(): void {
    this.opened = null;
  }

  /**
   * A bare exit word ("hole", "path", "mudschool", "backroom") moves the
   * player where the room's exits line lists it — and is no move anywhere
   * else, so only the map can classify it. It counts as a move when a room
   * the command may run in offers the word: the current room, or ANY room
   * the moves still queued lead to over known links. Which one it runs in
   * depends on which queued moves succeed (a walk pipelines its next step
   * before the previous one is confirmed, Bill types ahead, and a queued
   * move may yet fail and leave the player where they are), so every room
   * on that path counts. A room offers the words its latest exits line
   * lists and the ones it has been walked through: some exits come and go
   * with the room's state (Syphe's Gem Shop lists "hole" only after "move
   * mat", and not when you come back up through it —
   * session_2026-07-25T20-28-24-529.log:2138-2149 /
   * session_2026-07-05T15-39-35-835.log:3187-3191), and findPath routes a
   * walk through the walked link either way. A movement verb may lead the
   * word ("lead path"), as on "out". Tracking a word that then fails costs
   * nothing — DartMUD answers "What ?" and onUnknownCommand pops it — while
   * an untracked move leaves its room block unexplained: "hole" out of the
   * Gem Shop made Main Entrance a "jumped" floater with no route from the
   * shop down the hole, and the way back up was a relocalization
   * (session_2026-07-05T15-39-35-835.log:2954-3191). A word no room on the
   * path offers is left alone.
   */
  private exitWordMove(command: string, now: number): TownMove | null {
    const pos = this.where();
    const town = pos ? this.map.get(pos.townId) : undefined;
    const here = pos ? town?.rooms.get(pos.roomId) : undefined;
    if (!town || !here) return null;
    const cmd = command.trim().replace(/\s+/g, ' ');
    const space = cmd.indexOf(' ');
    const verb = space > 0 && DIR_MOVE_VERBS.has(cmd.slice(0, space)) ? cmd.slice(0, space) : null;
    const word = verb ? cmd.slice(space + 1) : cmd;
    if (!/^[a-z]+$/.test(word)) return null;
    const offers = (r: TownRoom) =>
      r.namedExits.includes(word) || typeof r.namedLinks[word] === 'number';
    let room: TownRoom = here;
    for (let i = 0; !offers(room); i++) {
      const m = this.queue[i];
      if (!m) return null;
      if (m.kind === 'look') continue;
      const next: number | undefined =
        m.kind === 'dir' ? room.links[m.dir] : room.namedLinks[m.cmd];
      const nextRoom = next !== undefined ? town.rooms.get(next) : undefined;
      if (!nextRoom) return null;
      room = nextRoom;
    }
    return verb
      ? { kind: 'named', cmd: word, at: now, verb }
      : { kind: 'named', cmd: word, at: now };
  }

  /**
   * The room the next command sent will run in: the one the player stands
   * in, or the one the moves still on their way lead to. No `room` when the
   * last of them goes where nobody has been (`from` and `dir` tell which it
   * was); null when even that is not known.
   */
  private roomAhead(): { town: Town; room?: TownRoom; from?: TownRoom; dir?: TownDir } | null {
    const pos = this.boat ? null : this.where();
    const town = pos ? this.map.get(pos.townId) : undefined;
    let room = pos ? town?.rooms.get(pos.roomId) : undefined;
    if (!town || !room) return null;
    let from: TownRoom | undefined;
    let dir: TownDir | undefined;
    for (const m of this.queue) {
      if (m.kind === 'look') continue;
      if (!room) return null;
      from = room;
      dir = m.kind === 'dir' ? m.dir : undefined;
      const next: number | undefined =
        m.kind === 'dir' ? room.links[m.dir] : room.namedLinks[m.cmd];
      room = next === undefined ? undefined : town.rooms.get(next);
    }
    return { town, room, from, dir };
  }

  /** The door this move would meet, with the words the game knows it by on
   *  both sides; null when the map knows of none */
  doorAhead(command: string): DoorAhead | null {
    const move = classifyTownCommand(command, 0);
    if (move?.kind !== 'dir') return null;
    const { dir } = move;
    const ahead = this.roomAhead();
    const room = ahead?.room;
    if (!ahead || !room?.doorDirs.includes(dir)) return null;
    const far = room.links[dir];
    const noun = room.doorNouns?.[dir];
    const farRoom = far === undefined ? undefined : ahead.town.rooms.get(far);
    return {
      dir,
      open:
        room.openDoorDirs.includes(dir) ||
        (this.opened?.townId === ahead.town.id &&
          this.opened.roomId === room.id &&
          this.opened.dir === dir),
      noun: doorCommandNoun(noun),
      farNoun: doorCommandNoun(farRoom?.doorNouns?.[TOWN_REVERSE[dir]] ?? noun),
      outdoors:
        !farRoom &&
        !!ahead.town.ways?.some(
          (w) => w.roomId === room.id && !!w.out && TOWN_DIR_ALIASES[w.out.cmd] === dir
        ),
    };
  }

  /**
   * "open w door" where the exits line calls it a gate (or a trapdoor, a
   * curtain): some gates only answer to their own word (doorCommandNoun), so
   * the player's "door" becomes that. Anything else stays as it is.
   */
  withDoorWord(command: string): string {
    const m = DOOR_COMMAND_RE.exec(command);
    const ahead = m && this.roomAhead();
    if (!m || !ahead) return command;
    const dir = TOWN_DIR_ALIASES[m[2]];
    // (Just gone through where nobody has been: the door behind is the one gone through)
    const noun = ahead.room
      ? ahead.room.doorNouns?.[dir]
      : ahead.dir && TOWN_REVERSE[ahead.dir] === dir
        ? ahead.from?.doorNouns?.[ahead.dir]
        : undefined;
    const word = doorCommandNoun(noun);
    return word === 'door' ? command : `${m[1]} ${word}${command.slice(m[0].length)}`;
  }

  /** A movement failure arrived — the oldest pending move never happened.
   *  `shut`: a closed door stopped it, whatever the map had it down as */
  onMoveFailed(shut = false): void {
    const move = this.shiftMove();
    const pos = this.where();
    if (shut) this.opened = null;
    if (shut && pos && move?.kind === 'dir') this.map.markDoorClosed(pos, move.dir);
  }

  /**
   * A group leader moved the player (TOWN_FORCED_MOVE_RE: "Esira leads you
   * up.", "Arthur leads you enter clearing."); `text` is the move as a
   * command ("up", "enter clearing", "path"). The arrival block comes next,
   * ahead of anything the player has queued, so the move goes to the FRONT
   * of the queue and the block resolves — and links — like a typed move.
   * Unrecognized, every led step was a block nothing explained: the 18 led
   * town moves of the DF corpus only resolved because their rooms were
   * already linked (session_2026-09-17T02-43-52-553.log:12325 "Esira leads
   * you up." -> Landing, "corrected" with an empty queue); into an unmapped
   * room it made a floater with no link, and with moves of the player's own
   * queued, the led room was filed under the player's move. The forced
   * move draws no reply of its own (see canDrawWhat). Returns true when
   * queued.
   */
  onForcedMove(text: string, now: number): boolean {
    if (this.boat) {
      // A leader taking the party off the boat ("... leads you exit.")
      this.noteBoatCommand(text, now);
      return false;
    }
    if (!this.active) return false;
    const cmd = text.trim().replace(/\s+/g, ' ');
    // A bare word the leader walked is an exit word ("path", "beach") —
    // proven by the move itself, so no room has to list it first
    const move: TownMove | null =
      classifyTownCommand(cmd, now) ??
      (/^[a-z]+$/.test(cmd) ? { kind: 'named', cmd, at: now } : null);
    if (!move || move.kind === 'look') return false;
    move.forced = true;
    this.queue.unshift(move);
    if (this.queue.length > QUEUE_MAX_LEN) this.queue.pop(); // drop the newest (see QUEUE_MAX_LEN)
    return true;
  }

  /**
   * An unlit room: "It is pitch black." printed INSTEAD of the room block
   * (TOWN_DARK_RE). The head move happened — it just shows nothing — so it
   * is consumed here: a look stays put, a move along a walked link advances
   * blindly to that room. Unconsumed, it claimed the next lit block and every
   * later block lined up one move late (Soriktos at night,
   * session_2026-08-17T16-59-49-147.log:1654-1808: three relocalizations,
   * seven stale moves queued at the citadel gates, and the Parade Ground
   * filed one room behind).
   *
   * A step with no walked link enters a room no block will ever describe,
   * and the localizer no longer knows where the player stands. Going "lost"
   * there stalled mapping for good (relocalization only ever recognizes
   * mapped rooms, so a walk on into unmapped streets — or out of town into a
   * dark wilderness, which prints no survey — stayed lost room after room).
   * Instead the next block resolves once, by correlation alone (see
   * resolveBlock): a known room is recognized, an unknown one becomes an
   * honest floater, a room in another town takes the entry path.
   *
   * Right after a transit line (portal, teleport) the dark line is the
   * transit's own arrival: the command that moved the player was consumed
   * by the transit line, so no queued move is spent. The arrival room is
   * unknown and so is the town — the next lit block enters fresh, and
   * nothing is learned about the transit. Read as an ordinary dark step,
   * the line spent a typed-ahead move, the dark steps after it
   * blind-advanced along the DEPARTURE room's walked links, and the lit
   * block, still taken for the transit's arrival, was marked a portal room
   * and learned as the portal's destination, overwriting the real one
   * (dm-2025-12-26.txt:13748, the hub's north portal at night: ten
   * pitch-black steps to a lit Gatehouse; the next daylight trip would have
   * missed the remembered Forecourt and entered a fragment among its twins).
   * The way back of a teleport is still its departure (teleportReturn).
   *
   * Returns what the line did (see DarkArrival) — the replay ignores it; the
   * live walk executor confirms or abandons the walk's dark step by it.
   */
  onDarkArrival(now: number): DarkArrival {
    if (this.portalJump || this.pendingTeleport) {
      if (this.pendingTeleport) this.map.teleportReturn = this.pendingTeleport.from;
      this.portalJump = false;
      this.pendingPortalFrom = null;
      this.pendingTeleport = null;
      this.darkUnanchored = true;
      this.darkTransit = true;
      return 'transit';
    }
    if (!this.active) return 'none';
    this.expireQueue(now);
    // (The continuity gap keeps running: unlit steps can be travel no survey
    // reports, like a boat ride — out of a gate into a dark wilderness)
    const move = this.shiftMove();
    if (!move) return 'none';
    if (move.kind === 'look') return 'look';
    const pos = this.where();
    const town = pos ? this.map.get(pos.townId) : undefined;
    const current = pos ? town?.rooms.get(pos.roomId) : undefined;
    if (!town || !current) return 'unknown'; // lost / already unanchored: stays so
    const linked = move.kind === 'dir' ? current.links[move.dir] : current.namedLinks[move.cmd];
    if (linked !== undefined && town.rooms.has(linked)) {
      this.map.pos = { townId: town.id, roomId: linked };
      return 'advanced';
    }
    this.darkUnanchored = true;
    return 'unknown';
  }

  /**
   * A messaged teleport (TELEPORT_TRANSIT_RE: plane shift, temple pool) —
   * like a portal transit, the next room block is the arrival, somewhere
   * the current room says nothing about. Unlike portals there is no portal
   * room to mark and no destination memory per room: these teleports are
   * two-way, so the arrival lands on the room the previous teleport left
   * when it matches (TownMapStore.teleportReturn), and otherwise is a fresh
   * town entry. Moves typed after the teleport command run at the
   * destination and stay queued (session_2026-08-28T16-24-18-048.log:9175:
   * "plane shift", then "s" before the transit line — the s walks from the
   * Eris OOC Entrance to the Post Office): every move sent before the
   * command has been answered by the time this line arrives, and the
   * command itself is the last queued "enter pool", or the last "plane
   * shift" sent (no move, so its place among the moves was noted). With
   * neither, nothing queued is attributable.
   */
  onTeleport(): void {
    this.boat = null; // the teleport took the player off the boat
    this.pendingTeleport = { from: this.where() };
    this.portalJump = false; // the newest transit line wins
    this.pendingPortalFrom = null;
    let cut = -1;
    for (let i = 0; i < this.queue.length; i++) {
      const m = this.queue[i];
      if (m.kind === 'named' && isTeleportCommand(m.cmd)) cut = i;
    }
    const sent = this.teleportSend;
    this.teleportSend = null;
    if (cut < 0 && sent !== null) {
      // The shift is non-move send number `sent`: queued moves sent before
      // it (fewer non-move sends ahead of them) were answered already
      while (
        cut + 1 < this.queue.length &&
        (this.sendsBefore.get(this.queue[cut + 1]) ?? 0) < sent
      ) {
        cut++;
      }
      if (sent > this.answered) this.answered = sent; // the transit is its reply
    }
    if (cut >= 0) this.consumeMoves(cut + 1);
    else if (sent === null) this.queue = [];
  }

  /**
   * DartMUD answered a command with "What ?" or "<Verb> what?"
   * (UNKNOWN_COMMAND_RE; `verb` is the captured verb, null for "What ?").
   * Replies arrive in command order, so the reply belongs to the OLDEST
   * command still unanswered — which may be an ordinary command: typos and
   * misfired object commands draw the same reply ("activate portal" before
   * the `port` alias's "enter portal"; a failing "spp" before a dead "out").
   *  - "<Verb> what?" names its command: the oldest queued move sent with
   *    that verb failed ("Enter what?"). No such move → an ordinary command.
   *  - "What ?" fails the queue head only when it can draw one (a named or
   *    verb-prefixed move) and every non-move command sent before it is
   *    accounted for; otherwise the reply is credited to the oldest of those
   *    ("activate portal" → "What ?", "enter portal" → "What ?": the first
   *    reply is activate's, the second pops the portal command).
   * Errs toward NOT popping: a dead move left queued is caught by the queue
   * repair when the next block arrives, while popping a move that worked
   * leaves its block unexplained. Returns true when a queued move was failed.
   */
  onUnknownCommand(verb: string | null = null): boolean {
    if (!this.active) {
      this.enters.onUnknownCommand(verb);
      return false;
    }
    if (verb) {
      const v = verb.toLowerCase();
      const i = this.queue.findIndex((m) => replyVerb(m) === v);
      if (i >= 0) {
        this.noteAnswered(this.queue.splice(i, 1)[0]);
        return true;
      }
      this.creditReply();
      return false;
    }
    const head = this.queue[0];
    if (head && canDrawWhat(head) && (this.sendsBefore.get(head) ?? 0) <= this.answered) {
      this.shiftMove();
      return true;
    }
    // Credited to an ordinary command while the head could have drawn it:
    // if that guess is wrong, every later reply is attributed one command
    // early — the head may be dead and the tries queued with it (one alias,
    // "eg" = enter glade / graveyard / grave) can no longer be told apart
    if (head && canDrawWhat(head)) for (const m of this.queue) this.doubtful.add(m);
    this.creditReply();
    return false;
  }

  /** A reply went to one of the non-move commands still awaiting theirs */
  private creditReply(): void {
    if (this.answered < this.sends) this.answered++;
  }

  /** Every command sent before an answered move has been answered too */
  private noteAnswered(m: TownMove): void {
    const before = this.sendsBefore.get(m) ?? 0;
    if (before > this.answered) this.answered = before;
  }

  /** Remove the queue head as answered (consumed, failed or dead) */
  private shiftMove(): TownMove | undefined {
    const m = this.queue.shift();
    if (m) this.noteAnswered(m);
    return m;
  }

  /** Remove the first `n` queued moves as answered */
  private consumeMoves(n: number): void {
    for (let i = 0; i < n; i++) this.shiftMove();
  }

  /**
   * A portal transit line arrived ("You step into the north portal.").
   * Portals bridge distant towns — the NEXT room block must resolve as a
   * fresh town entry instead of being filed into the current town.
   * `dirWord` is the portal named by the transit line ("north"), which
   * identifies WHICH of a room's portals was taken (the hub chamber has
   * seven); departure room + dirWord keys the portal destination memory.
   */
  onPortalTransit(dirWord: string | null = null): void {
    this.boat = null;
    // The room we're leaving through the portal is a portal room
    const from = this.where();
    const room = this.map.room(from);
    if (room) room.portal = true;
    this.pendingPortalFrom = from ? { pos: from, dir: dirWord?.toLowerCase() ?? null } : null;
    this.pendingTeleport = null; // the newest transit line wins
    // Type-ahead survives the transit: when this line arrives every command
    // sent before the portal command has been answered, so moves queued
    // AFTER it run in the destination ("port n", then "w" typed before "You
    // step into the north portal." — 78 of 484 corpus transits). Clearing
    // them filed the next blocks one move behind, onto same-named market
    // twins. The LAST queued portal command is the one that fired: an
    // earlier one failed ("Which one, the southeast portal, ...?" for a bare
    // `port` in the seven-portal hub, then "port n"). With none queued,
    // nothing is attributable.
    let cut = -1;
    for (let i = 0; i < this.queue.length; i++) {
      const m = this.queue[i];
      if (m.kind === 'named' && isPortalCommand(m.cmd)) cut = i;
    }
    if (cut >= 0) this.consumeMoves(cut + 1);
    else this.queue = [];
    this.portalJump = true;
  }

  private portalJump = false;
  private pendingPortalFrom: { pos: TownPos; dir: string | null } | null = null;

  /**
   * A wilderness survey arrived — the player is outside. Deactivate; the
   * map keeps the last position so re-entering resumes instantly. The room
   * we just left is remembered so the hex we emerge onto can be recorded
   * as an anchor (via noteOutdoorPosition once the survey resolves).
   */
  onWilderness(): void {
    this.notedExit = null;
    // (Not from an unmapped dark room: the town exit it would anchor is a
    // room the player has left behind — see onDarkArrival)
    if (this.active && this.map.pos && !this.darkUnanchored) {
      this.pendingExit = this.map.pos;
      // The view is the answer to the oldest move still out
      const cmd = this.lost ? null : wayOutCommand(this.queue[0]);
      // "back" retraces the last step from anywhere: the way out of this
      // room only when its exits line lists it
      const listed = cmd !== 'back' || this.map.room(this.map.pos)?.namedExits.includes('back');
      this.exitCmd = listed ? cmd : null;
    }
    this.active = false;
    this.lost = false;
    this.queue = [];
    // Replies still owed to indoor commands arrive while inactive (ignored):
    // the next town visit starts with nothing owed. Kept, the backlog of
    // commands sent after the last consumed move credited the next visit's
    // first "What ?" replies to them instead of failing dead named moves.
    this.answered = this.sends;
    this.clearTransits();
    // A survey places the player again: hex anchors are current from here on
    this.anchorStale = false;
    // A survey after "You climb out of the rowboat." is the beach the boat
    // put in at: the player is ashore, outdoors. (Any other survey is the
    // view from the boat: rowing prints one every stroke, and so does a
    // "survey" typed aboard.)
    if (this.boat?.leaving === 'sure') this.boat = null;
  }

  /**
   * "You board the boat." (BOAT_BOARD_RE): the player is on a boat, which
   * is no room of the town it is moored in. Rowboats row off to other docks
   * and beaches, and a boat room filed into the town would glue every shore
   * it puts in at onto that town. Until the player is ashore again, room
   * blocks are the boat's and resolve 'aboard' (not mapped, no position):
   * like the wilderness, the town engine is off, and map.pos keeps the room
   * they boarded from. Ashore is the first block that is no boat room after
   * a command that can leave the boat (noteBoatCommand) or after "You climb
   * out of the rowboat." (onLeaveBoat); it enters fresh, as after a portal,
   * since the boat may have put in anywhere. The boarding command is
   * answered and moves typed after it run aboard: nothing stays queued.
   */
  onBoardBoat(): void {
    this.active = false;
    this.lost = false;
    this.queue = [];
    this.answered = this.sends;
    this.pendingExit = null;
    this.clearTransits();
    this.boat = { rooms: new Set(), exits: new Set(), leaving: 'no' };
  }

  /** "You climb out of the rowboat." (BOAT_LEAVE_RE): the next block or
   *  survey is ashore */
  onLeaveBoat(): void {
    if (this.boat) this.boat.leaving = 'sure';
  }

  /**
   * A command sent (or a leader's move) while aboard: an exit word may take
   * the player ashore. "exit" from the galley's Oar Deck lands on North
   * Pier with no line of its own. It may also fail, which the next block
   * tells (the boat's own room again: see boatBlock).
   */
  private noteBoatCommand(command: string, now: number): void {
    const boat = this.boat;
    if (!boat || boat.leaving !== 'no') return;
    const move = classifyTownCommand(command, now);
    let word: string | null = null;
    if (move?.kind === 'named') word = move.cmd;
    else if (!move) {
      // A bare exit word one of the boat's rooms lists, maybe led ("lead plank")
      const cmd = command.trim().replace(/\s+/g, ' ');
      const space = cmd.indexOf(' ');
      word = space > 0 && DIR_MOVE_VERBS.has(cmd.slice(0, space)) ? cmd.slice(space + 1) : cmd;
    }
    if (word && (DISEMBARK_WORDS.has(word) || boat.exits.has(word))) boat.leaving = 'maybe';
  }

  /**
   * A room block while aboard, or a known boat room without the boarding
   * line (a login on the boat): null when it is ashore, else the 'aboard'
   * resolution. The first block after boarding is the boat; so is a room
   * seen aboard this trip after an exit word that failed, and a new room
   * with no exit word sent (the galley's hatch down).
   */
  private boatBlock(block: TownRoomBlock): TownResolution | null {
    if (!this.boat && BOAT_ROOM_NAMES.has(block.name)) this.onBoardBoat();
    const boat = this.boat;
    if (!boat) return null;
    const onBoat =
      boat.rooms.size === 0 ||
      BOAT_ROOM_NAMES.has(block.name) ||
      boat.leaving === 'no' ||
      (boat.leaving === 'maybe' && boat.rooms.has(block.name));
    if (!onBoat) {
      this.boat = null;
      return null;
    }
    boat.rooms.add(block.name);
    for (const w of block.exits.named) boat.exits.add(w);
    boat.leaving = 'no';
    return { kind: 'aboard', pos: null, moved: null };
  }

  /** Forget every transient between a line and the block it announces */
  private clearTransits(): void {
    this.portalJump = false;
    this.pendingPortalFrom = null;
    this.pendingTeleport = null;
    this.teleportSend = null;
    this.darkUnanchored = false;
    this.darkTransit = false;
  }

  /**
   * Call after the hex position resolves following an exit from a town —
   * learns "leaving room R puts you on hex H", so entering from H later
   * localizes instantly.
   */
  noteOutdoorPosition(anchor: string | null): void {
    const exit = this.pendingExit;
    const cmd = this.exitCmd;
    this.pendingExit = null;
    this.exitCmd = null;
    this.notedExit = null;
    if (!exit || !anchor) return;
    const town = this.map.get(exit.townId);
    if (!town || !town.rooms.has(exit.roomId)) return;
    this.map.setAnchor(town, anchor, exit.roomId);
    this.notedExit = { townId: exit.townId, roomId: exit.roomId, anchor };
    if (cmd) learnWay(town, anchor, exit.roomId, 'out', cmd);
  }

  private pendingExit: TownPos | null = null;
  /** The move that made the pending exit (null: not known) */
  private exitCmd: string | null = null;
  /** The anchor the last town exit just learned, until the next survey */
  private notedExit: { townId: number; roomId: number; anchor: string } | null = null;

  /**
   * The game's Room.Info moved the hex position (to `anchor`) before any
   * survey since the last town exit: the hex that exit was noted at was the
   * wrong one, and the anchor it learned moves to where the player is.
   */
  onOutdoorCorrected(anchor: string | null): void {
    const noted = this.notedExit;
    this.notedExit = null;
    if (!noted || !anchor || anchor === noted.anchor) return;
    const town = this.map.get(noted.townId);
    if (!town || !town.rooms.has(noted.roomId)) return;
    if (town.anchors[noted.anchor] === noted.roomId) delete town.anchors[noted.anchor];
    this.map.setAnchor(town, anchor, noted.roomId);
    // The way out just learned leads to that hex, not the one before (an
    // older record of the wrong hex stays, outvoted: see townDoorways)
    const wrong = town.ways?.find((w) => w.hex === noted.anchor && w.roomId === noted.roomId);
    if (wrong?.out) {
      learnWay(town, anchor, noted.roomId, 'out', wrong.out.cmd);
      if (wrong.out.n > 1) wrong.out = { ...wrong.out, n: wrong.out.n - 1 };
      else delete wrong.out;
      remapWays(town, (w) => (w.out || w.in ? w : null));
    }
  }

  /**
   * The hexes leaving the room the player just left has put them on before
   * (its anchors), for the hex localizer to place the first survey out
   * (SurveyInput.exitHexes). Empty when no town exit is pending.
   */
  exitHexes(): { island: number; q: number; r: number }[] {
    const exit = this.pendingExit;
    const town = exit ? this.map.get(exit.townId) : undefined;
    if (!exit || !town) return [];
    const out: { island: number; q: number; r: number }[] = [];
    for (const [key, roomId] of Object.entries(town.anchors)) {
      if (roomId !== exit.roomId) continue;
      const hex = parseHexAnchor(key);
      if (hex) out.push(hex);
    }
    return out;
  }

  /** Reset transient state (reconnect). Map data untouched. */
  /**
   * Rooms of `townId` were folded into others or deleted (the map editor,
   * or a fold here): `remap` gives each removed room the room it became,
   * or null when it is gone. What the localizer remembers follows, so no
   * arrival or pending transit names a room the map no longer has.
   */
  onRoomsRemoved(townId: number, remap: ReadonlyMap<number, number | null>): void {
    const follow = (p: TownPos | null): TownPos | null => {
      if (!p || p.townId !== townId || !remap.has(p.roomId)) return p;
      const to = remap.get(p.roomId);
      return to === null || to === undefined ? null : { townId, roomId: to };
    };
    if (this.arrival) {
      const to = follow(this.arrival.to);
      this.arrival = to ? { ...this.arrival, from: follow(this.arrival.from), to } : null;
    }
    const followMark = (m: VisitMark | null): VisitMark | null => {
      const p = follow(m);
      return p && m ? { ...p, visit: m.visit } : null;
    };
    this.visitAt = follow(this.visitAt);
    this.stampedIn = followMark(this.stampedIn);
    this.settledIn = followMark(this.settledIn);
    this.pendingExit = follow(this.pendingExit);
    if (this.pendingPortalFrom) {
      const pos = follow(this.pendingPortalFrom.pos);
      this.pendingPortalFrom = pos ? { ...this.pendingPortalFrom, pos } : null;
    }
    if (this.pendingTeleport) this.pendingTeleport = { from: follow(this.pendingTeleport.from) };
  }

  reset(): void {
    this.active = false;
    this.lost = false;
    this.arrival = null;
    this.boat = null;
    this.queue = [];
    this.sends = 0;
    this.answered = 0;
    this.pendingExit = null;
    this.exitCmd = null;
    this.enters.clear();
    this.clearTransits();
  }

  /**
   * A login line arrived ("Running under version ..." / "You are already
   * playing, reconnecting to old object" — what useMudConnection fires
   * onCharacterName on). Call it at that line, before the login burst, on
   * the localizer that will resolve the burst: after a character switch,
   * the NEW character's (a fresh localizer trusts anchors). The server
   * session starts over: whatever was queued, owed a reply or announced by
   * a transit line is void, and the first room block is an entry — the
   * resume path matches it against the persisted position (DartMUD logs you
   * in where you logged out). Left active, a re-login's first block was
   * resolved against the previous session's queue and position. Until a
   * survey places the player, the hex position is no anchor (see
   * anchorStale). The teleport return memory is map data and survives.
   */
  onLogin(): void {
    this.reset();
    this.anchorStale = true;
    // A new server session: the game may have rebooted and renumbered
    // every room since the map's numbers were saved
    this.numsSeen.clear();
    this.numberEra = 'unknown';
    this.staleMisses = 0;
    this.numsBack = 0;
    this.renumberedNow = false;
    // DartMUD logs you in where you logged out: a block that resumes the
    // saved position continues its visit, so a number stamped there just
    // before the logout is not confirmed by the login burst's message
    const saved = this.map.pos;
    this.visitAt = saved;
    this.loginVisit = true;
    this.stampedIn = saved ? this.mark(saved) : null;
    this.settledIn = null;
    this.settleDoubted = false;
  }

  /**
   * Resolve a town room block. `anchor` is the hex the player is parked on
   * ("island:q,r"), used to pick/create the town when entering.
   */
  onRoomBlock(block: TownRoomBlock, anchor: string | null, now: number): TownResolution {
    // A town exit still waiting to learn its hex (a survey that waited for
    // its Room.Info) is past: the player is indoors again
    this.pendingExit = null;
    const prev = this.where();
    // Walking in from the hex map (not a login, a transit or a boat)
    const hex =
      this.active ||
      this.anchorStale ||
      this.boat ||
      this.portalJump ||
      this.pendingTeleport ||
      this.darkTransit
        ? null
        : anchor;
    const enterCmd = this.enters.take(now);
    const res = this.resolveBlock(block, this.anchorStale ? null : anchor, now);
    if (hex && enterCmd && res.kind === 'entered' && res.pos) {
      const town = this.map.get(res.pos.townId);
      if (town) learnWay(town, hex, res.pos.roomId, 'in', enterCmd);
    }
    // Doors closed behind this move (see noteDoorClose): this block printed
    // them before the close ran
    if (res.pos && res.kind !== 'lost' && res.moved?.closeAfter) {
      for (const d of res.moved.closeAfter) this.map.markDoorClosed(res.pos, d);
    }
    if (res.pos && res.kind !== 'lost') {
      // Probe the room just LEFT as well: walking straight through unmapped
      // rooms, the current room only ever holds its one back-link (the probe
      // needs two), while the room behind it has just gained its second. A
      // login on a twin Bedchamber (ambiguous entry → fragment town) walked
      // the whole keep-to-market route, 19 rooms over 13 hours of play,
      // before a revisit fused it; probing the previous room fuses it on
      // the second or third step.
      const left =
        prev && prev.townId === res.pos.townId && prev.roomId !== res.pos.roomId ? prev : null;
      const merged = this.tryMergeProbe() ?? (left ? this.tryMergeProbe(left) : undefined);
      if (merged) {
        res.merged = merged;
        res.pos = this.map.pos;
      }
    }
    // Remember how the current room was reached, for a Room.Info that
    // proves it a different room (onRoomInfo re-points the link that led in)
    if (!res.pos || res.kind === 'lost' || res.kind === 'aboard') {
      this.arrival = null;
    } else if (res.kind === 'stationary') {
      // A re-print no look asked for can be a step the engine did not see
      // into a look-alike: the way in is no longer known, and the link that
      // led into the room before must not be re-pointed on its account
      if (!res.moved) {
        this.arrival = null;
        this.settleDoubted = true;
      }
    } else {
      const from = res.merged ? null : prev;
      const created = !res.merged && (res.kind === 'new-room' || res.kind === 'jumped');
      // (Asked before `visit` moves on to the room just entered)
      const fromSettled = !!from && this.thisVisit(this.settledIn, from) && !this.settleDoubted;
      this.arrival = { from, move: res.moved, to: res.pos, created, fromSettled };
    }
    // Another room than the last one: a new visit (see `visit`)
    if (res.pos && res.kind !== 'lost' && res.kind !== 'aboard') {
      const was = prev ?? (this.loginVisit ? this.visitAt : null);
      if (!was || was.townId !== res.pos.townId || was.roomId !== res.pos.roomId) this.visit++;
      this.visitAt = res.pos;
    }
    this.loginVisit = false;
    return res;
  }

  // -------------------------------------------------------------------------
  // GMCP Room.Info
  // -------------------------------------------------------------------------

  /**
   * The game's Room.Info for a town room. It comes after the room text
   * before it (the backend keeps the stream order), so it names the room
   * of the last room block: the one the engine just resolved, by name,
   * exits and neighborhood. Its number names one physical room, and no
   * other room ever had it, but the game can give every room a new one
   * (the test server's senior Bedchamber was b103cf838b65 from Dec 4 to
   * Dec 10 and fb9922e73b6e from Dec 13). So a saved number proves an
   * identity when it comes back, and a different one proves nothing until
   * the session shows whether the numbers are still the game's (NumberEra).
   * And a stamp is only as good as the engine's position when it was made:
   * on a street of identical "Onyx Street" rooms the engine can stand one
   * room off, and the number lands on the wrong look-alike. So a stamp is
   * firm (TownRoom.numFirm) only once a message on a later visit repeated
   * it, and only a firm one is trusted over the engine's position.
   *  - The room the engine has, with no number (or one from before a
   *    reboot, or one never confirmed), takes the message's (stamped). A
   *    number from before a renumbering an earlier session saw, and not
   *    sent since, counts as one from before a reboot (stale).
   *  - The message's number on another room means the player is there:
   *    the position moves to it (moved), and the link the engine just made
   *    to the wrong room is re-pointed. When the two can be one room (same
   *    name, nothing contradicting) and are not near each other (where
   *    twins stand), they are one room mapped twice, and are folded
   *    together with any copies of their neighbors (fused): the larger
   *    part of the map stays where it is. A fold the map contradicts means
   *    the rooms differ (refused).
   *  - The number on a twin of the room the engine has moves the position
   *    only when it is firm; else either room may be the one, and nothing
   *    changes (ambiguous). A room without a number that the position was
   *    moved off to the same twin on two visits is a copy of it, and is
   *    folded into it (isCopyOf).
   *  - A room whose number is still the game's but differs means the
   *    engine is in the wrong room: moved if the number is known, else
   *    left alone (mismatch). A firm number the game contradicts like that
   *    on more visits than it confirms it is no longer firm (doubtNumber).
   *  - A lost engine is placed by the number (relocalized).
   */
  onRoomInfo(info: GmcpRoomInfo): TownRoomInfoResolution {
    const pos = this.map.pos;
    if (info.hex || this.boat || !this.active || !info.num) return { kind: 'ignored', pos };
    const num = info.num;
    const holders = this.map.findRoomsByNum(num);
    const here = this.where() ? this.map.room(pos) : undefined;
    const herePos = here ? pos! : null;
    const isHere = (h: Holder) =>
      herePos !== null && h.room.id === herePos.roomId && h.town.id === herePos.townId;

    // A room carrying the number under another name had it put on it
    // wrongly (an earlier message taken for the wrong room): it loses it
    const named = holders.filter((h) => roomInfoNames(info, h.room.name));
    for (const h of holders) if (!named.includes(h)) clearNum(h.room);
    // A saved number the game sent again: the map's numbers are current
    if (named.length > 0 && !this.numsSeen.has(num)) {
      this.numberEra = 'same';
      this.numsBack++;
      this.doubtRenumbering();
    }
    this.numsSeen.add(num);
    // (and the rooms carrying it carry one of the game's numbers today)
    for (const h of named) this.numSent(h.room);
    const others = named.filter((h) => !isHere(h));
    const known = this.pickHolder(others);

    if (!here || !herePos) {
      // Lost, or stepped into an unmapped dark room: the number places it
      if (!known) return { kind: 'mismatch', pos };
      this.moveTo(posOf(known), null);
      this.settle(posOf(known));
      return { kind: 'relocalized', pos: this.map.pos };
    }
    const hereRef: Holder = { town: this.map.get(herePos.townId)!, room: here };

    const sameName = roomInfoNames(info, here.name);
    if (!sameName || !this.exitsFit(here, info)) {
      // The engine is in another room than the game says. A look-alike of
      // the message's room (its exits differ) means the walk led there
      // instead; a room of another name means its text was missed (the
      // player walked on unseen), and the way into the room the engine
      // has is right
      if (!known) return { kind: 'mismatch', pos };
      this.moveTo(posOf(known), sameName ? here : null);
      if (!sameName) this.arrival = null;
      this.spendWalkedMove(hereRef, posOf(known));
      this.settle(posOf(known));
      return { kind: 'moved', pos: this.map.pos };
    }

    if (here.num === num) {
      // Seen again on a later visit than the one that stamped it: firm
      if (!this.thisVisit(this.stampedIn, herePos) && !this.thisVisit(this.settledIn, herePos)) {
        here.numFirm = true;
      }
      this.verdictsOf(here).confirmed.add(this.visit);
      this.settle(herePos);
      // Any other room with the number was stamped in the wrong place or
      // is a copy of this one
      for (const o of others) {
        if (this.sameRoom(hereRef, o)) continue;
        clearNum(o.room);
      }
      const copies = others.filter((o) => o.room.num === num);
      if (copies.length > 0) return this.fold(hereRef, copies, num);
      // (Every other holder had its number cleared above)
      return { kind: 'confirmed', pos, unseen: holders.length === 1 };
    }

    // A number never confirmed (or not sent since the game last
    // renumbered its rooms), and no room has the message's: it was put on
    // the wrong look-alike (or the room was renumbered), so the room takes
    // the new one. Not when a message already settled the room this visit:
    // then the player has walked on unseen
    if (here.num && !this.holdsFirm(here) && !known && !this.thisVisit(this.settledIn, herePos)) {
      this.stamp(here, herePos, num);
      return { kind: 'stamped', pos };
    }

    // The room's own number, when still the game's, says it is not this one
    const current = (n: string) => this.numsSeen.has(n) || this.numberEra === 'same';
    if (here.num && current(here.num)) {
      if (!known) {
        if (here.numFirm) this.doubtNumber(here);
        return { kind: 'mismatch', pos };
      }
      this.moveTo(posOf(known), here);
      this.spendWalkedMove(hereRef, posOf(known));
      this.settle(posOf(known));
      return { kind: 'moved', pos: this.map.pos };
    }

    if (known) {
      if (this.sameRoom(hereRef, known)) return this.fold(hereRef, [known], num);
      // A look-alike nearby: the engine stood in one of the two when the
      // number was stamped, and that guess is no better than this one
      // unless a later visit confirmed it
      if (this.map.mayBeOneRoom(here, known.room) && !known.room.numFirm) {
        return { kind: 'ambiguous', pos };
      }
      const copyFold = this.isCopyOf(hereRef, known);
      if (copyFold) return this.fold(hereRef, [known], num, copyFold, true);
      this.moveTo(posOf(known), here);
      this.spendWalkedMove(hereRef, posOf(known));
      this.settle(posOf(known));
      return { kind: 'moved', pos: this.map.pos };
    }

    if (here.num) {
      // A confirmed number from before this session, and the message's is new
      this.staleMisses++;
      if (this.numberEra === 'unknown' && this.staleMisses >= NEW_ERA_MISSES) {
        this.renumbering();
      }
      if (this.numberEra !== 'new') return { kind: 'mismatch', pos };
    }
    this.stamp(here, herePos, num);
    return { kind: 'stamped', pos };
  }

  /**
   * A message put the player where the first unanswered move leads from
   * the room the engine had: that move was walked and its text missed (the
   * message follows the text it describes). It is answered. Kept, the next
   * room text was taken for it, and the engine stayed a room behind.
   */
  private spendWalkedMove(from: Holder, to: TownPos): void {
    const head = this.queue[0];
    if (!head || head.kind === 'look' || from.town.id !== to.townId) return;
    const dest = head.kind === 'dir' ? from.room.links[head.dir] : from.room.namedLinks[head.cmd];
    if (dest === to.roomId) this.shiftMove();
  }

  /**
   * The engine stands in `room`, whose firm number is still the game's, and
   * a message named a number no map room has: the engine is in the wrong
   * room, or the number is. A stamp made while the engine stood in the
   * wrong room is confirmed when the same mistake repeats (a wrong link, a
   * look-alike, is taken on every pass), and from then on it pulls a
   * rightly placed engine onto the wrong room. A right number is confirmed
   * on most visits and contradicted on few (the engine arriving here when
   * the player is elsewhere); a wrong one is contradicted every time the
   * engine is right. So once the game has contradicted the number on more
   * visits than it confirmed it since the map was loaded, and on two at
   * least, the number is no longer firm, and the next message can replace
   * it.
   */
  private doubtNumber(room: TownRoom): void {
    const v = this.verdictsOf(room);
    v.contradicted.add(this.visit);
    if (v.contradicted.size >= 2 && v.contradicted.size > v.confirmed.size) {
      delete room.numFirm;
      this.verdicts.delete(room);
    }
  }

  private verdictsOf(room: TownRoom): { confirmed: Set<number>; contradicted: Set<number> } {
    let v = this.verdicts.get(room);
    if (!v) this.verdicts.set(room, (v = { confirmed: new Set(), contradicted: new Set() }));
    return v;
  }

  /**
   * The game renumbered its rooms since the map's numbers were saved (a
   * reboot: see NumberEra). Counted on the map, so that every later session
   * knows the numbers not sent since (stale) for what they are: once a later
   * session found a saved number current again, a leftover from before the
   * renumbering looked current too, drew a mismatch on every visit and
   * never took the room's new number.
   */
  private renumbering(): void {
    this.numberEra = 'new';
    this.renumberedNow = true;
    this.map.renumbered++;
    for (const town of this.map.towns.values()) {
      for (const room of town.rooms.values()) {
        if (room.num && this.numsSeen.has(room.num)) this.numSent(room);
      }
    }
  }

  /**
   * More saved numbers came back this session than missed: the misses that
   * counted a renumbering were the engine in the wrong look-alike, not the
   * game renumbering. Taken back, so later sessions do not take every number
   * not sent since for one from before a renumbering that never was. (A
   * partial reboot, a few rooms renumbered, still counts while more go
   * missing than come back: see test 22.)
   */
  private doubtRenumbering(): void {
    if (!this.renumberedNow || this.numsBack <= this.staleMisses) return;
    this.renumberedNow = false;
    this.map.renumbered--;
    const era = this.map.renumbered;
    for (const town of this.map.towns.values()) {
      for (const room of town.rooms.values()) {
        if ((room.numEra ?? 0) <= era) continue;
        if (era > 0) room.numEra = era;
        else delete room.numEra;
      }
    }
  }

  /** The game sent the room's number: it is one of today's numbers */
  private numSent(room: TownRoom): void {
    if (this.map.renumbered > 0) room.numEra = this.map.renumbered;
  }

  /** A number from before the game's latest renumbering, not sent since:
   *  the game may have given the room another one */
  private stale(room: TownRoom): boolean {
    return !!room.num && (room.numEra ?? 0) < this.map.renumbered;
  }

  /** The room's number is confirmed, and not from before a renumbering */
  private holdsFirm(room: TownRoom): boolean {
    return !!room.numFirm && !this.stale(room);
  }

  /** A message put or kept the position in `at`, this visit (settledIn) */
  private settle(at: TownPos): void {
    this.settledIn = this.mark(at);
    this.settleDoubted = false;
  }

  /** The room takes a number fresh: not firm, and stamped this visit. What
   *  messages said of its old number (verdicts) is not said of this one */
  private stamp(room: TownRoom, at: TownPos, num: string): void {
    if (room.num !== num) this.verdicts.delete(room);
    room.num = num;
    delete room.numFirm;
    this.numSent(room);
    this.stampedIn = this.mark(at);
    this.settle(at);
  }

  /** `p` as of the current visit */
  private mark(p: TownPos): VisitMark {
    return { townId: p.townId, roomId: p.roomId, visit: this.visit };
  }

  /** Does `m` name room `p` on the current visit? */
  private thisVisit(m: VisitMark | null, p: TownPos): boolean {
    return m !== null && m.visit === this.visit && m.townId === p.townId && m.roomId === p.roomId;
  }

  /**
   * Is `here`, a room without a number, a copy of `known`, a look-alike a
   * few links away whose firm number the message names? Copies the engine
   * made near their original survive sameRoom (rooms that close are
   * usually twins) and dropInvented (it only removes a room on the visit
   * that made it), and the engine keeps walking into them. A real twin
   * gets its own number the first time the engine stands in it rightly; a
   * copy never does, because every message there names the original. So a
   * room the messages have moved the position off to the same room on two
   * visits is folded into it, unless:
   *  - the two lead into each other (look-alikes side by side on one
   *    street are two rooms: linkedDirectly);
   *  - the game has contradicted the original's number since the map was
   *    loaded (it may sit on the wrong room: see doubtNumber);
   *  - the fold would be refused (the same exit of the two leads to rooms
   *    that differ: fusePlan's strict mode). On a third such visit the
   *    room is folded alone (ALONE_FUSE): a copy's neighbors are often
   *    copies or wrong turns themselves, which is why they differ, and the
   *    numbers have now named the original three times over. Folding the
   *    neighbors too then cost wrong steps (town-sim); the pair alone cut
   *    duplicates with fewer.
   * Otherwise the position moves to the numbered room, as for any twin.
   * Returns how to fold, or null for no fold.
   */
  private isCopyOf(here: Holder, known: Holder): FuseOptions | null {
    if (here.room.num || here.town !== known.town) return null;
    let off = this.movedOff.get(here.room);
    if (!off || off.to !== known.room) {
      this.movedOff.set(here.room, (off = { to: known.room, visits: new Set() }));
    }
    off.visits.add(this.visit);
    if (off.visits.size < 2 || linkedDirectly(here.room, known.room)) return null;
    if ((this.verdicts.get(known.room)?.contradicted.size ?? 0) > 0) return null;
    // The fold fold() makes: the numbered room is kept, whatever the visits
    // (each walk into the copy counted one there; the original none)
    const [dup, keep] = [here.room, known.room];
    let how: FuseOptions | null = null;
    if (this.map.fusePlan(here.town, dup.id, keep.id, STRICT_FUSE)) how = STRICT_FUSE;
    else if (
      off.visits.size >= COPY_ALONE_VISITS &&
      this.map.fusePlan(here.town, dup.id, keep.id, ALONE_FUSE)
    ) {
      how = ALONE_FUSE;
    }
    if (how) this.movedOff.delete(here.room);
    return how;
  }

  /** The best of several rooms carrying one number: the most visited */
  private pickHolder(list: Holder[]): Holder | undefined {
    let best: Holder | undefined;
    for (const h of list) if (!best || h.room.visits > best.room.visits) best = h;
    return best;
  }

  /**
   * Are two map rooms that the same number points at one room mapped
   * twice? Only when nothing tells them apart (mayBeOneRoom), and they are
   * not within TWIN_STEPS walked links of each other: rooms that close are
   * look-alike neighbors (a street of "Onyx Street" rooms, two Bedchambers
   * behind doors off one hall), and the engine standing in the wrong one
   * is far likelier than a copy.
   */
  private sameRoom(a: Holder, b: Holder): boolean {
    if (!this.map.mayBeOneRoom(a.room, b.room)) return false;
    if (a.town !== b.town) return true;
    return this.map.linkSteps(a.town, a.room.id, b.room.id, TWIN_STEPS) === null;
  }

  /**
   * Do the room's exits, as its latest room text listed them, all appear in
   * the message? The message can list one the text hides (the Coastal
   * Ruins' "down"); in the logs it never left one out (332 of 336 matched
   * exactly, and the other four were a Market or Path next to another).
   */
  private exitsFit(room: TownRoom, info: GmcpRoomInfo): boolean {
    const { dirs, named } = townExitsOf(info);
    return (
      room.exits.every((d) => dirs.includes(d)) && room.namedExits.every((n) => named.includes(n))
    );
  }

  /**
   * Fold map rooms that are one room together: `here` (the room the engine
   * has) and the `copies` (rooms the message's number `num` points at). Within
   * one link component the rooms are folded (fuseRooms); across components
   * or towns one whole component moves onto the other (mergeTowns), the
   * smaller onto the larger so the bulk of the map stays put. The number
   * goes to the room kept, and so does the position.
   *
   * A fold the map contradicts (the same exit of the two leads to rooms
   * that differ: fusePlan's strict mode, or mergeTowns, refuses) means the
   * rooms differ, so only one of them has the number: the room the engine
   * is in, unless it had no number and the copy's is firm. Then the player
   * is in the copy, and the position moves there (no link re-pointed: the
   * two parts of the map disagree). The other room loses the number.
   *
   * `keepCopies`: the copies are the originals and `here` the copy
   * (isCopyOf), so a fold in one component keeps them, never `here`: with
   * ALONE_FUSE the room kept keeps its own exits, and the copy's are the
   * wrong ones.
   */
  private fold(
    here: Holder,
    copies: Holder[],
    num: string,
    how: FuseOptions = STRICT_FUSE,
    keepCopies = false
  ): TownRoomInfoResolution {
    const hereConfirmed = here.room.num === num;
    let keeper = here;
    let folded = 0;
    let merged: TownRoomInfoResolution['merged'];
    const refused: Holder[] = [];
    for (const copy of copies) {
      // Earlier folds may have removed either room already
      if (!copy.town.rooms.has(copy.room.id) || !keeper.town.rooms.has(keeper.room.id)) continue;
      const sameComponent =
        copy.town === keeper.town &&
        this.map.componentOf(copy.town, copy.room.id).has(keeper.room.id);
      if (sameComponent) {
        // The busier room stays (a copy is the engine's later invention)
        const [dup, keep] =
          keepCopies || copy.room.visits > keeper.room.visits ? [keeper, copy] : [copy, keeper];
        const plan = this.map.fusePlan(keep.town, dup.room.id, keep.room.id, how);
        if (!plan) {
          refused.push(copy);
          continue;
        }
        folded += this.map.fuseRooms(keep.town, dup.room.id, keep.room.id, how);
        this.onRoomsRemoved(keep.town.id, plan);
        keeper = keep;
        continue;
      }
      const ownSize = this.map.componentOf(keeper.town, keeper.room.id).size;
      const copySize = this.map.componentOf(copy.town, copy.room.id).size;
      const [from, into] = ownSize > copySize ? [copy, keeper] : [keeper, copy];
      const result = this.map.mergeTowns(from.town, from.room.id, into.town, into.room.id);
      if (!result) {
        refused.push(copy);
        continue;
      }
      folded += result.fused;
      merged = { from: from.town.id, into: into.town.id, ...result };
      keeper = into;
    }

    // Refused: the rooms differ, and only one of them has the number
    const differ = refused.filter((c) => c.town.rooms.has(c.room.id) && c.room.num === num);
    const firm = hereConfirmed ? undefined : this.pickHolder(differ.filter((c) => c.room.numFirm));
    for (const c of differ) if (c !== firm) clearNum(c.room);
    if (firm) {
      const to = posOf(firm);
      this.moveTo(to, here.room, false);
      this.settle(to);
      return { kind: 'moved', pos: this.map.pos };
    }

    const at = posOf(keeper);
    // (A confirmed number of its own is not given up for a refused one)
    if (keeper.room.num !== num && !(keeper.room.num && keeper.room.numFirm)) {
      this.stamp(keeper.room, at, num);
    }
    const p = this.map.pos;
    if (!p || p.townId !== at.townId || p.roomId !== at.roomId) this.moveTo(at, null);
    if (this.arrival) this.arrival = { ...this.arrival, to: at };
    this.visitAt = at;
    this.settle(at);
    if (folded === 0) return { kind: 'refused', pos: this.map.pos };
    return {
      kind: 'fused',
      pos: this.map.pos,
      folded,
      ...(merged ? { merged } : {}),
    };
  }

  /**
   * Put the player in `to`. `wrong`: the room the engine had them in, now
   * known to be another. When the engine had just walked into it by a move
   * from a known room, the link that move made (or followed) is re-pointed
   * at `to` (unless `repoint` is false, or mayRepoint says no): that exit
   * leads there. Never at the room the move left: the move went nowhere,
   * and the exit is no loop. A room the arrival itself created is dropped
   * (dropInvented).
   */
  private moveTo(to: TownPos, wrong: TownRoom | null, repoint = true): void {
    const arrival = this.arrival;
    const walkedIn =
      wrong !== null &&
      arrival !== null &&
      arrival.to.townId === to.townId &&
      arrival.to.roomId === wrong.id;
    const from =
      walkedIn && arrival.from?.townId === to.townId ? this.map.room(arrival.from) : undefined;
    const stayed = from !== undefined && from.id === to.roomId;
    // A move still unanswered: the room texts and the moves may be out of
    // step (a room's text missed, the next one taken for its arrival), and
    // the arrival's move may not be the one that led here. Re-pointed then,
    // a right link went wrong far more often than a wrong one went right
    // (scripts/sim)
    const unanswered = this.queue.some((m) => m.kind !== 'look');
    const move = arrival?.move;
    if (
      walkedIn &&
      from &&
      move &&
      !stayed &&
      repoint &&
      !unanswered &&
      this.mayRepoint(arrival, from, move, to)
    ) {
      if (move.kind === 'dir' && from.links[move.dir] === wrong.id) {
        from.links[move.dir] = to.roomId;
      } else if (move.kind === 'named' && from.namedLinks[move.cmd] === wrong.id) {
        from.namedLinks[move.cmd] = to.roomId;
      }
    }
    this.map.pos = to;
    this.active = true;
    this.lost = false;
    this.darkUnanchored = false;
    this.darkTransit = false;
    // (Back in the room the move left: there was no arrival)
    this.arrival = arrival && !stayed ? { ...arrival, to, created: false } : null;
    this.visitAt = to;
    if (walkedIn && arrival.created && wrong.id !== to.roomId) {
      this.dropInvented(to, wrong, arrival.from);
    }
  }

  /**
   * May a message that put the player in `to` re-point the exit `move`
   * took from `from`? Yes when a message settled `from` on the visit the
   * move left it: the move surely started there. Otherwise the engine may
   * have stood in a look-alike already, and the exit is that room's, not
   * the one the player took: re-pointed at once, as many right links broke
   * as wrong ones were fixed, and later walks followed the broken ones
   * (scripts/sim). Then only once messages have shown that exit leading to
   * `to` on two visits.
   */
  private mayRepoint(arrival: Arrival, from: TownRoom, move: TownMove, to: TownPos): boolean {
    if (arrival.fromSettled) return true;
    if (move.kind === 'look') return false;
    const exit = move.kind === 'dir' ? `dir:${move.dir}` : `named:${move.cmd}`;
    let votes = this.relinkVotes.get(from);
    if (!votes) this.relinkVotes.set(from, (votes = new Map()));
    let vote = votes.get(exit);
    if (!vote || vote.to !== to.roomId) {
      votes.set(exit, (vote = { to: to.roomId, visits: new Set() }));
    }
    vote.visits.add(this.visit);
    return vote.visits.size >= 2;
  }

  /**
   * A room the arrival just created, now known to be another room: left,
   * it is a copy hanging off the departure room (what the map editor flags,
   * TownMapStore.unreachableCopies). It goes, unless anything besides the
   * way in touches it: one visit only, no link of its own but the way
   * back, no link into it from another room, no note, number or portal,
   * no icon the player chose, no anchor, not the entry room.
   */
  private dropInvented(to: TownPos, room: TownRoom, fromPos: TownPos | null): void {
    const { townId } = to;
    const town = this.map.get(townId);
    if (!town || town.rooms.get(room.id) !== room || town.rooms.size < 2) return;
    if (room.visits !== 1 || room.notes || room.num || room.portal) return;
    if (ownIcon(room)) return;
    const fromId = fromPos?.townId === townId ? fromPos.roomId : null;
    const touches = (r: TownRoom) => [...Object.values(r.links), ...Object.values(r.namedLinks)];
    if (touches(room).some((id) => id !== fromId)) return;
    for (const r of town.rooms.values()) {
      if (r.id !== room.id && r.id !== fromId && touches(r).includes(room.id)) return;
    }
    if (town.entryRoomId === room.id || Object.values(town.anchors).includes(room.id)) return;
    // (Named, or its boxes read, while it was taken for a room of its own)
    const real = town.rooms.get(to.roomId);
    if (real && room.label) real.label ??= room.label;
    if (real && room.boxes) real.boxes = joinBoxes(real.boxes, room.boxes);
    this.map.deleteRooms(town, [room.id]);
    this.onRoomsRemoved(townId, new Map([[room.id, null]]));
  }

  /**
   * While fragments exist (same physical town entered from hexes that
   * weren't yet anchored, or a duplicate component grown from a floater),
   * probe whether the room at `probe` (default: the current position) + its
   * linked neighborhood uniquely matches a room elsewhere — if so the pieces
   * physically overlap and are fused (the hex engine's island merge, ported
   * to room graphs). The smaller link COMPONENT moves (ties leave the older
   * one in place): comparing whole towns moved all of Soriktos (184 rooms)
   * into Eris (187) in the shared-store replay, because a 19-room Eris
   * floater component inside it matched. A refused merge is no merge.
   */
  private tryMergeProbe(
    probe: TownPos | null = this.map.pos
  ): ({ from: number; into: number } & TownMergeResult) | undefined {
    if (!probe) return undefined;
    const town = this.map.get(probe.townId);
    const room = town?.rooms.get(probe.roomId);
    if (!town || !room) return undefined;
    const cand = this.map.findMergeCandidate(town, room, 2);
    if (!cand) return undefined;
    const own = this.map.componentOf(town, room.id);
    const other = this.map.componentOf(cand.town, cand.room.id);
    const ownMoves =
      own.size !== other.size
        ? own.size < other.size
        : cand.town === town
          ? Math.min(...own) > Math.min(...other)
          : town.id > cand.town.id;
    const [from, fromRoom, into, intoRoom] = ownMoves
      ? [town, room, cand.town, cand.room]
      : [cand.town, cand.room, town, room];
    const result = this.map.mergeTowns(from, fromRoom.id, into, intoRoom.id);
    return result ? { from: from.id, into: into.id, ...result } : undefined;
  }

  private resolveBlock(block: TownRoomBlock, anchor: string | null, now: number): TownResolution {
    this.expireQueue(now);
    const gap = now - this.lastBlockAt;
    this.lastBlockAt = now;
    const unanchored = this.darkUnanchored; // one-shot (see onDarkArrival)
    const darkTransit = this.darkTransit;
    this.darkUnanchored = false;
    this.darkTransit = false;

    // On a boat, or a boat room without the boarding line: not mapped. The
    // first block ashore enters fresh, as after a portal (no resume:
    // matches() is name-only, and the boat may have put in at a same-named
    // dock elsewhere; no anchor: the hex the boat was rowed to says nothing
    // about the dock's town)
    if (this.boat || BOAT_ROOM_NAMES.has(block.name)) {
      const aboard = this.boatBlock(block);
      if (aboard) return aboard;
      this.active = false;
      return this.enterTown(block, null, now, false);
    }

    // Messaged teleport (plane shift, temple pool): land on the room the
    // previous teleport left when the arrival matches it — the way back —
    // else enter fresh (no resume: the arrival is elsewhere by definition;
    // no anchor: the hex position says nothing about it). No portal flags
    // and no per-room destination memory: see onTeleport. Either way this
    // teleport's departure becomes the remembered way back.
    if (this.pendingTeleport) {
      const { from } = this.pendingTeleport;
      this.pendingTeleport = null;
      const back = this.map.teleportReturn;
      const backRoom = this.map.room(back);
      let res: TownResolution;
      if (back && backRoom && this.map.matches(backRoom, block)) {
        this.active = true;
        this.lost = false;
        this.map.touchRoom(backRoom, block, now);
        this.map.pos = { townId: back.townId, roomId: back.roomId };
        res = { kind: 'entered', pos: this.map.pos, moved: null };
      } else {
        this.active = false;
        // enterTown starts an entry with an empty queue; the type-ahead
        // onTeleport kept runs in this room and must survive it
        const typeAhead = this.queue;
        res = this.enterTown(block, null, now, false);
        this.queue = typeAhead;
      }
      this.map.teleportReturn = from;
      return res;
    }

    // Portal transit ("You step into the north portal.") — we teleported.
    // The arrival room is a fresh entry into whatever town it belongs to:
    // no resume-in-place (identical Portal Chambers would false-match), no
    // link back, and no hex anchor (the hex position is stale indoors).
    if (this.portalJump) {
      this.portalJump = false;
      const from = this.pendingPortalFrom;
      this.pendingPortalFrom = null;
      // Destination memory first: this exact portal has been taken before,
      // so land where it landed then. Entry matching cannot do this — every
      // temple Forecourt is a same-fingerprint twin of the others, so the
      // global match is ambiguous and each trip used to spawn a fresh
      // fragment town that later merge-scarred the real one.
      if (from) {
        const dest = this.map.getPortalDest(from.pos, from.dir);
        if (dest) {
          const destRoom = this.map.get(dest.townId)?.rooms.get(dest.roomId);
          if (destRoom && this.map.matches(destRoom, block)) {
            this.active = true;
            this.lost = false;
            destRoom.portal = true;
            this.map.touchRoom(destRoom, block, now);
            this.map.pos = { townId: dest.townId, roomId: destRoom.id };
            return { kind: 'entered', pos: this.map.pos, moved: null };
          }
        }
      }
      this.active = false;
      // enterTown starts an entry with an empty queue; the type-ahead
      // onPortalTransit kept runs in this room and must survive it
      const typeAhead = this.queue;
      const res = this.enterTown(block, null, now, false);
      this.queue = typeAhead;
      const arrival = this.map.room(res.pos);
      if (arrival) arrival.portal = true; // ... and so is the arrival room
      // Learn (or relearn) where this portal leads for next time.
      if (from && res.pos) this.map.setPortalDest(from.pos, from.dir, res.pos);
      return res;
    }

    // After a transit into an unlit room (see onDarkArrival) the player
    // walked on from a room no block described, in a place the departure's
    // town says nothing about: this block is the next move's arrival — that
    // move is spent — and a fresh entry like the transit's own would have
    // been (no resume, no hex anchor), with no portal mark and nothing
    // learned. Moves typed after it run here and survive the entry.
    if (darkTransit) {
      this.shiftMove();
      this.active = false;
      const typeAhead = this.queue;
      const res = this.enterTown(block, null, now, false);
      this.queue = typeAhead;
      return res;
    }

    if (!this.active) {
      return this.enterTown(block, anchor, now);
    }

    const town = this.map.pos ? this.map.get(this.map.pos.townId) : undefined;
    if (!town || this.lost || !this.map.pos) {
      return this.relocalize(block, town ?? null, anchor, now);
    }
    const current = town.rooms.get(this.map.pos.roomId);
    if (!current) {
      return this.relocalize(block, town, anchor, now);
    }
    // After a step into an unmapped dark room (see onDarkArrival) this block
    // is the NEXT move's arrival, from a room no block ever described: the
    // move says nothing about where it led from `current`. It is consumed,
    // and the queue predicts nothing — correlation alone resolves the block.
    if (unanchored) this.shiftMove();

    // --- Queue repair: drop dead moves before predicting ---
    // Moves die without a recognizable reply all the time: soft failures
    // with room-specific prose ("A very large eunuch ... You decide it's not
    // a good idea to go in there."), named moves answered "What ?" when the
    // reply could not be attributed. A dead head consumes the NEXT move's
    // block: the room lands in the wrong direction, under a false named
    // link, or as a phantom, and every later block is one move behind. Each
    // rule drops a head only on evidence that it cannot explain this block
    // (the block's own exits line, the current room's, a verbatim re-print)
    // — never on suspicion alone, since a move that worked and is dropped
    // leaves its block unexplained.
    const reprint = this.isReprint(current, block);
    let droppedDead = false;
    for (;;) {
      const head = unanchored ? undefined : this.queue[0];
      if (head?.kind === 'named') {
        if (!this.deadNamedHead(head, town, current, block, reprint)) break;
      } else if (head?.kind === 'dir') {
        // Exits sanity: the room's own exits line is ground truth. A move
        // through an exit it doesn't list (and was never walked) is a silent
        // failure — ALL such leading moves are dead, and the next live move
        // explains the block. (A stray "d" at a street corner once built a
        // duplicate street on a phantom floor.) A line listing only named
        // exits counts: "leap east" out of the Sepulcher Entrance ("There is
        // one obvious exit: out.") is a stunt, not an exit — tracked as `e`,
        // it filed the tunnel east under a link the next load cut (the
        // entrance never lists east), and every later leap built another
        // tunnel room.
        if (
          (current.exits.length > 0 || current.namedExits.length > 0) &&
          !current.exits.includes(head.dir) &&
          current.links[head.dir] === undefined
        ) {
          droppedDead = true;
        } else if (!this.deadDirHead(head, town, current, block, reprint)) {
          break;
        }
      } else {
        break;
      }
      this.shiftMove();
    }
    // Dead moves followed by a re-print of where we stand (a look, a
    // failure's re-print): stationary. Only a VERBATIM re-print — the old
    // rule dropped ONE dead move and called any same-NAMED block stationary,
    // swallowing the real move behind it: in the Blue Pearl pool, the
    // shallow end [out,s] with queue [n,n,s] took the middle-of-the-pool
    // block as a re-print, overwrote its own exits, and every later lap
    // minted another "shallow end" one cell further north (12 Pool rooms,
    // 2 real; session_2026-08-25T01-56-18-669.log).
    if (droppedDead && reprint && this.queue[0]?.kind !== 'look') {
      this.map.touchRoom(current, block, now);
      return { kind: 'stationary', pos: this.map.pos, moved: null };
    }

    // --- Try the queue prediction first ---
    const move = unanchored ? undefined : this.queue[0];

    if (move?.kind === 'look') {
      this.shiftMove();
      if (this.map.matches(current, block)) {
        this.map.touchRoom(current, block, now, true);
        return { kind: 'stationary', pos: this.map.pos, moved: move };
      }
      // Look shows a different room?! Fall through to correlation.
    } else if (move?.kind === 'dir') {
      // (Moves through exits current doesn't have were dropped above.)
      const linked = current.links[move.dir];
      let missedLink = false;
      if (linked !== undefined) {
        const dest = town.rooms.get(linked);
        if (dest && this.map.matches(dest, block)) {
          this.shiftMove();
          this.map.touchRoom(dest, block, now, true);
          this.map.pos = { townId: town.id, roomId: dest.id };
          return { kind: 'expected', pos: this.map.pos, moved: move };
        }
        this.linkMisses++;
        missedLink = true;
        // Known link disagrees. Fall into the guarded reuse below — a
        // confident different destination RE-LINKS this exit (healing a
        // stale/wrong link that would misroute walks forever); if nothing
        // confident is found, correlation decides.
      }
      {
        // Frontier: an unmapped exit (or a mispredicting one — see
        // above). Check the grid target first — walking a loop back
        // into mapped territory must reuse the existing room.
        const target = this.map.placementTarget(current, move.dir);
        const gridVec = TOWN_DIR_VEC[move.dir];
        const occupantId = town.grid.get(`${target.x},${target.y},${target.z}`);
        const occupant = occupantId !== undefined ? town.rooms.get(occupantId) : undefined;
        // Reciprocity guards: only reuse a room as the destination of
        // `dir` if its reverse link agrees.
        //  - EXACT-CELL occupants (real loop closure) use the relaxed
        //    rule: reverse link unset, pointing at us, or pointing at a
        //    room with OUR fingerprint (we're standing on a duplicate of
        //    its true neighbor — reusing heals the dup).
        //  - NEAR-CELL candidates use the STRICT rule (unset or us).
        //    Mirror-symmetric buildings (the keep's twin bedroom wings:
        //    identical Vestibules, identical Bedchambers) defeat the
        //    relaxed rule at near range — the other wing's bedroom
        //    points back at a Vestibule that looks exactly like ours.
        const strictReciprocal = (r: TownRoom) => {
          const backId = r.links[TOWN_REVERSE[move.dir]];
          return backId === undefined || backId === current.id;
        };
        // Ground truth from the exits line: we cannot have arrived
        // going `dir` into a room whose own exits don't include the way
        // back. This is what separates two same-named streets whose
        // routes collide on one grid cell (Eris: e,e,e vs s,e,e,e,n end
        // on the same coordinate but in different rooms) — without it
        // they merge and grow exits that don't exist. A recorded link in
        // the return direction also counts: exit sets vary with world
        // state (portcullises, darkness) but a walked link is proof.
        const backDir = TOWN_REVERSE[move.dir];
        const hasReturnExit = (r: TownRoom) =>
          r.exitsEver.length === 0 ||
          r.exitsEver.includes(backDir) ||
          r.links[backDir] !== undefined ||
          r.namedExits.length > 0;
        // The duplicate-healing exception: the candidate's recorded
        // neighbor has OUR fingerprint, i.e. we may be standing on a
        // duplicate of it. Mirror TWINS (the keep's symmetric bedroom
        // wings) also look like that — but twins betray themselves by
        // attaching the SAME physical neighbor on DIFFERENT sides (the
        // north vestibule has the Landing to its south, the south one
        // to its north). A true duplicate's neighbors are duplicate ids,
        // never shared ones.
        const sharedNeighborConflict = (a: TownRoom, b: TownRoom) => {
          for (const [d1, n1] of Object.entries(a.links)) {
            for (const [d2, n2] of Object.entries(b.links)) {
              if (n1 === n2 && d1 !== d2) return true;
            }
          }
          return false;
        };
        // Walked-between proof: a room we hold a direct link with (either
        // direction) is a physically DISTINCT room — the player traveled
        // between them — so it can never be "a duplicate of current" and
        // must not enable the healing exception. Identical twin ROWS
        // (Soriktos' Royal Stables: three word-identical segments in a
        // row, each with word-identical satellite Stalls) otherwise pass
        // the fingerprint test with no shared-neighbor conflict, and one
        // segment steals its neighbor's satellite — silently shifting the
        // player's map frame one cell sideways for the rest of the walk.
        const walkLinked = (a: TownRoom, b: TownRoom) =>
          Object.values(a.links).includes(b.id) || Object.values(b.links).includes(a.id);
        const relaxedReciprocal = (r: TownRoom) => {
          if (strictReciprocal(r)) return true;
          const back = town.rooms.get(r.links[TOWN_REVERSE[move.dir]]!);
          return (
            !!back &&
            back.name === current.name &&
            back.exits.join(',') === current.exits.join(',') &&
            !sharedNeighborConflict(current, back) &&
            !walkLinked(current, back)
          );
        };
        if (
          gridVec &&
          occupant &&
          occupant.id !== current.id &&
          // Name-lenient on purpose: rooms change their exit sets with
          // world state (the Gatehouse loses exits when the portcullis
          // drops) and exact-cell occupancy is already strong evidence.
          this.map.matches(occupant, block) &&
          hasReturnExit(occupant) &&
          relaxedReciprocal(occupant)
        ) {
          // Loop closed — (re)link and move there
          this.shiftMove();
          if (missedLink) this.linkHeals++;
          this.map.link(town, current, move.dir, occupant);
          this.map.touchRoom(occupant, block, now);
          this.map.pos = { townId: town.id, roomId: occupant.id };
          return { kind: 'expected', pos: this.map.pos, moved: move };
        }
        // Loop closure across nudged terrain / diagonal shortcuts: reuse a
        // strictly-matching room near the target before creating. (Grid
        // occupancy alone breaks down after a nudge, and rooms would then
        // duplicate on every lap of a loop.) A room current already links
        // to in a DIFFERENT direction can never be this move's
        // destination (the Landing knows the north wing's vestibule is
        // north — it cannot also be south), and vice versa.
        // ... unless the conflicting link is CONTRADICTED by the rooms'
        // own exits lines (a queue-desync scar, not geometry — see
        // linkContradicted): a poison wrong-direction link must not also
        // get to veto the true arrival forever.
        const alreadyNeighborElsewhere = (r: TownRoom) => {
          for (const [d, id] of Object.entries(current.links) as [TownDir, number][]) {
            if (id === r.id && d !== move.dir && !linkContradicted(current, d, r)) return true;
          }
          for (const [d, id] of Object.entries(r.links) as [TownDir, number][]) {
            if (
              id === current.id &&
              d !== TOWN_REVERSE[move.dir] &&
              !linkContradicted(r, d, current)
            ) {
              return true;
            }
          }
          return false;
        };
        // Near-reuse covers DISPLACED candidates — for CARDINAL moves the
        // exact-cell occupant already got the strictest treatment above,
        // and must not be resurrected here without its return-exit proof.
        // For DIAGONAL moves no occupant judgement ran (diagonals are
        // placement hints, not grid constraints), so the hint-cell
        // occupant is a legitimate candidate here — excluding it meant a
        // diagonal leading back into mapped territory ALWAYS duplicated
        // its destination (Eris market plaza: se from the NW corner
        // re-enters the already-mapped center).
        //
        // FLOOR ground truth: a tracked move's destination floor is exact
        // (lateral moves stay on the floor, u/d shift exactly one), so a
        // candidate on another z can never be this move's destination.
        // findMatchesNear tolerates dz=1 for the z-uncertain correlation
        // paths — here it let mirror-identical floors merge vertically:
        // the keep's 2F Bedchamber, entered n from its Vestibule, reused
        // the 3F Bedchamber directly above (same name+exits; its own
        // Vestibule mirrors ours, so the reciprocity guard passed).
        const cands = this.map
          .findMatchesNear(town, block, target.x, target.y, target.z, NEAR_RADIUS, 4)
          .filter(
            (r) =>
              r.z === target.z &&
              r.id !== current.id &&
              (gridVec === undefined || r.id !== occupantId)
          );
        const guarded = cands.filter((r) => relaxedReciprocal(r) && !alreadyNeighborElsewhere(r));
        // Readable disagreeing descs veto reuse regardless of candidate
        // count — the block itself is saying "not this one" (the plaza
        // lesson, extended to the single-candidate branch: the keep's
        // Bedchambers differ ONLY in prose, name+exits are identical).
        const descVeto = (r: TownRoom) =>
          descUsable(block.desc) && descUsable(r.desc) && !this.map.descAgrees(r, block);
        const bent = this.bentReturn(town, current, move.dir, block);
        let reuse: TownRoom | null = bent;
        if (bent) {
          // (settled: see bentReturn)
        } else if (cands.length <= 1) {
          reuse = guarded.length === 1 && !descVeto(guarded[0]) ? guarded[0] : null;
        } else {
          // Uniform-fingerprint neighborhood (hall of mirrors): several
          // nearby rooms share the block's full fingerprint. Positive
          // identification wins outright: a reverse link pointing at us,
          // or unique description agreement (plaza twins differ mid-desc
          // even when name+exits are identical). Without it, fall back to
          // guard-elimination uniqueness (what stops street-run loops
          // duplicating rooms every lap) — UNLESS descriptions were
          // readable on both sides and the lone survivor's disagrees
          // with the block. An unset reverse link is no proof when the
          // true destination may simply be unmapped: trusting the lone
          // guard-survivor against a disagreeing desc is exactly how the
          // Eris market plaza snapped onto wrong twins and grew false
          // links. Ambiguous → create (duplicates heal; false links
          // cascade).
          const positive = guarded.filter((r) => r.links[backDir] === current.id);
          const byDesc = guarded.filter((r) => this.map.descAgrees(r, block));
          if (positive.length === 1) {
            reuse = positive[0];
          } else if (byDesc.length === 1) {
            reuse = byDesc[0];
          } else if (guarded.length === 1 && !descVeto(guarded[0])) {
            reuse = guarded[0];
          }
        }
        if (reuse) {
          this.shiftMove();
          if (missedLink) this.linkHeals++;
          // (Of a bent way back the other side is not known)
          if (bent) current.links[move.dir] = bent.id;
          else this.map.link(town, current, move.dir, reuse);
          this.map.touchRoom(reuse, block, now);
          this.map.pos = { townId: town.id, roomId: reuse.id };
          return { kind: 'expected', pos: this.map.pos, moved: move };
        }
        if (!missedLink) {
          this.shiftMove();
          const room = this.map.addRoom(town, block, target.x, target.y, target.z, now, move.dir);
          this.map.link(town, current, move.dir, room);
          this.map.pos = { townId: town.id, roomId: room.id };
          return { kind: 'new-room', pos: this.map.pos, moved: move };
        }
        // Mispredicting link with no confident replacement — leave the
        // queue intact and let correlation decide below.
      }
    } else if (move?.kind === 'named') {
      // Commands run in order, so the head is normally the move that
      // printed this block: tries of a multi-try alias that failed before it
      // were answered "What ?" and popped (onUnknownCommand), and later
      // tries run in the NEW room and get their own replies. But when a
      // "What ?" went to an earlier ordinary command instead of this head
      // (doubtful), the head may be dead too, and the alias's tries sent
      // with it are alternatives the block cannot tell apart ("eg" = enter
      // glade / enter graveyard / enter grave: the link was recorded as
      // "enter glade" while "enter grave" was what worked, and a walk would
      // send the command that fails).
      const tries = this.doubtful.has(move) ? this.namedBurst() : [move];
      for (const m of tries) {
        const id = current.namedLinks[m.cmd];
        const dest = id !== undefined ? town.rooms.get(id) : undefined;
        if (dest && dest.id !== current.id && this.map.matches(dest, block)) {
          this.consumeMoves(tries.length);
          this.map.touchRoom(dest, block, now, true);
          this.map.pos = { townId: town.id, roomId: dest.id };
          return { kind: 'expected', pos: this.map.pos, moved: m };
        }
      }
      // A try whose walked link leads elsewhere did not move us; the tries
      // without one are the candidates. Exactly one → its first use.
      const fresh = tries.filter((m) => current.namedLinks[m.cmd] === undefined);
      if (fresh.length === 0) {
        this.linkMisses++;
        // Every walked link disagrees (boats move!) — correlation decides
        // below, consuming the head; the rest of the tries go with it.
        this.queue.splice(1, tries.length - 1);
      } else {
        this.consumeMoves(tries.length);
        const linkWith = fresh.length === 1 ? fresh[0] : null;
        // First use of this named exit: reuse a matching known room
        // (proximity first), else create — unless continuity is broken
        // (a boat/portal carried us away → this is a fresh town entry).
        // Never the current room: a named exit doesn't lead back into the
        // room it leaves (re-prints were dropped above; the old search
        // included current and recorded self-links like "Shady Islet
        // -[enter path]-> Shady Islet").
        const target =
          this.namedTarget(
            this.map.findMatchesNear(
              town,
              block,
              current.x,
              current.y,
              current.z,
              NEAR_RADIUS,
              NAMED_REUSE_MAX + 1
            ),
            current,
            block
          ) ??
          this.namedTarget(this.map.findMatches(town, block, NAMED_REUSE_MAX + 1), current, block);
        if (target) {
          if (linkWith) this.map.linkNamed(current, linkWith.cmd, target);
          this.map.touchRoom(target, block, now);
          this.map.pos = { townId: town.id, roomId: target.id };
          return { kind: 'expected', pos: this.map.pos, moved: linkWith };
        }
        if (gap > CONTINUITY_GAP_MS) {
          this.active = false;
          return this.enterTown(block, anchor, now);
        }
        const created = this.map.addRoom(town, block, current.x, current.y, current.z, now);
        if (linkWith) this.map.linkNamed(current, linkWith.cmd, created);
        this.map.pos = { townId: town.id, roomId: created.id };
        return { kind: 'new-room', pos: this.map.pos, moved: linkWith };
      }
    }

    // --- Correlation fallback (no pending move, or prediction failed) ---
    // Hidden moves along twin-fingerprint streets can masquerade as
    // re-prints: the block matches current by name, but its DESCRIPTION
    // belongs to a linked neighbor. Desc disagreeing with current while
    // agreeing with exactly one strict-matching neighbor means we MOVED
    // (two adjacent "Garrison Road" segments: swallowing the second block
    // as stationary left the position one room behind, and the next link
    // heal then rewired a good link from the wrong room).
    if (
      this.map.matches(current, block) &&
      descUsable(block.desc) &&
      descUsable(current.desc) &&
      !this.map.descAgrees(current, block)
    ) {
      const stepped = this.neighborsOf(town, current).filter(
        (r) => this.map.matchesStrict(r, block) && this.map.descAgrees(r, block)
      );
      if (stepped.length === 1) {
        if (move) this.shiftMove();
        this.map.touchRoom(stepped[0], block, now);
        this.map.pos = { townId: town.id, roomId: stepped[0].id };
        return { kind: 'corrected', pos: this.map.pos, moved: null };
      }
      // No agreeing neighbor — a hidden hop can reach past them. A unique
      // strict + desc-agreeing room NEARBY is still positive identification
      // (in a clone plaza the twins tie on fingerprint but not on desc).
      if (stepped.length === 0) {
        const nearStrict = this.map
          .findMatchesNear(town, block, current.x, current.y, current.z, NEAR_RADIUS, 8)
          .filter((r) => r.id !== current.id);
        const nearDesc = nearStrict.filter((r) => this.map.descAgrees(r, block));
        if (nearDesc.length === 1) {
          if (move) this.shiftMove();
          this.map.touchRoom(nearDesc[0], block, now);
          this.map.pos = { townId: town.id, roomId: nearDesc[0].id };
          return { kind: 'relocalized', pos: this.map.pos, moved: null };
        }
        // Nothing desc-positive anywhere near. In a clone neighborhood
        // (same-fingerprint twins around, none agreeing) "probably still
        // here" is the documented disaster — plant an honest floater
        // instead of keeping a position the desc just contradicted. Only
        // when the block's EXITS disagree with current too: a re-print
        // whose desc merely embeds dynamic content keeps current's exits,
        // and must still fall through to the stationary swallow.
        if (
          nearDesc.length === 0 &&
          nearStrict.length > 0 &&
          !this.map.matchesStrict(current, block)
        ) {
          if (move) this.shiftMove();
          const floater = this.map.addRoom(town, block, current.x, current.y, current.z, now);
          this.map.pos = { townId: town.id, roomId: floater.id };
          return { kind: 'jumped', pos: this.map.pos, moved: null };
        }
      }
    }
    // Identity next: unsolicited re-prints and stale queues are common.
    if (this.map.matches(current, block)) {
      // Consume a stale dir move whose prediction failed (silent failure)
      if (move && move.kind !== 'look') this.shiftMove();
      this.map.touchRoom(current, block, now);
      return { kind: 'stationary', pos: this.map.pos, moved: null };
    }

    // Any linked neighbor matching? (forced moves, desynced queue)
    const matching = this.neighborsOf(town, current).filter((r) => this.map.matches(r, block));
    if (matching.length === 1) {
      if (move) this.shiftMove(); // whatever was queued, this is what happened
      this.map.touchRoom(matching[0], block, now);
      this.map.pos = { townId: town.id, roomId: matching[0].id };
      return { kind: 'corrected', pos: this.map.pos, moved: null };
    }
    if (matching.length > 1) {
      // Several neighbors share the block's name (clone plazas) — a unique
      // strict + description agreement still identifies the destination.
      const byDesc = matching.filter(
        (r) => this.map.matchesStrict(r, block) && this.map.descAgrees(r, block)
      );
      if (byDesc.length === 1) {
        if (move) this.shiftMove();
        this.map.touchRoom(byDesc[0], block, now);
        this.map.pos = { townId: town.id, roomId: byDesc[0].id };
        return { kind: 'corrected', pos: this.map.pos, moved: null };
      }
    }

    // A strict match near the current room? (hidden alias walked us a few
    // rooms; proximity disambiguates duplicate fingerprints like street
    // runs). With several candidates, a clearly-closest one still wins —
    // snapping near beats spawning yet another duplicate.
    const nearMatches = this.map.findMatchesNear(
      town,
      block,
      current.x,
      current.y,
      current.z,
      NEAR_RADIUS,
      8
    );
    let nearPick: TownRoom | null = nearMatches.length === 1 ? nearMatches[0] : null;
    if (!nearPick && nearMatches.length > 1) {
      // Description tiebreak first: same-fingerprint twins usually differ
      // mid-desc (Eris market plaza) — a unique desc agreement identifies
      // the room outright, regardless of which twin sits closer.
      const byDesc = nearMatches.filter((r) => this.map.descAgrees(r, block));
      if (byDesc.length === 1) nearPick = byDesc[0];
    }
    if (!nearPick && nearMatches.length > 1) {
      const dist = (r: TownRoom) =>
        Math.max(Math.abs(r.x - current.x), Math.abs(r.y - current.y)) +
        Math.abs(r.z - current.z) * 2;
      nearMatches.sort((a, b) => dist(a) - dist(b));
      // Closest-pick is a guess — acceptable when descriptions could not
      // decide, but when both the block's and the winner's descs are
      // readable and DISAGREE, the block itself is saying "not this one"
      // (an unmapped twin in a clone plaza) — snapping anyway is how
      // positions corrupted and false links cascaded in the market plaza.
      const winner = nearMatches[0];
      const veto =
        descUsable(block.desc) && descUsable(winner.desc) && !this.map.descAgrees(winner, block);
      if (!veto && dist(winner) <= 2 && dist(winner) < dist(nearMatches[1])) {
        nearPick = winner;
      }
    }
    if (nearPick) {
      if (move) this.shiftMove();
      this.map.touchRoom(nearPick, block, now);
      this.map.pos = { townId: town.id, roomId: nearPick.id };
      return { kind: 'relocalized', pos: this.map.pos, moved: null };
    }
    // ... or a unique strict match anywhere in town? (Desc agreement breaks
    // fingerprint ties here too — same rule as lost-relocalization.)
    const strict = this.map.findMatches(town, block, 8);
    let strictPick: TownRoom | null = strict.length === 1 ? strict[0] : null;
    if (!strictPick && strict.length > 1) {
      const byDesc = strict.filter((r) => this.map.descAgrees(r, block));
      if (byDesc.length === 1) strictPick = byDesc[0];
    }
    if (strictPick) {
      if (move) this.shiftMove();
      this.map.touchRoom(strictPick, block, now);
      this.map.pos = { townId: town.id, roomId: strictPick.id };
      return { kind: 'relocalized', pos: this.map.pos, moved: null };
    }

    // Generic teleport heuristic (recall spells, mage portals with unknown
    // messages): an unexplainable arrival — nothing pending, nothing
    // matching here — that uniquely entry-grade matches a room in ANOTHER
    // town means we were teleported there. Recall marks are places the
    // player knows well, so the destination is almost always mapped.
    if (!move) {
      const global = this.map.findEntryMatchGlobal(block);
      if (global && global.town.id !== town.id) {
        this.active = false;
        return this.enterTown(block, null, now, false);
      }
    }

    // Continuity gap: an unexplainable room long after the last one means
    // the player TRAVELLED (boat, portal, long idle) — re-enter instead of
    // gluing a foreign room into this town.
    if (gap > CONTINUITY_GAP_MS) {
      this.active = false;
      return this.enterTown(block, anchor, now);
    }

    // Unknown room reached by an unseen move (user alias expanding to
    // movement, forced follow, etc). Create it as a FLOATING room near the
    // current one — no link (we don't know the direction), but the map
    // keeps growing and future sessions relocalize onto it.
    if (move) this.shiftMove();
    const floater = this.map.addRoom(town, block, current.x, current.y, current.z, now);
    this.map.pos = { townId: town.id, roomId: floater.id };
    return { kind: 'jumped', pos: this.map.pos, moved: null };
  }

  // -------------------------------------------------------------------------
  // Entry & relocalization
  // -------------------------------------------------------------------------

  private enterTown(
    block: TownRoomBlock,
    anchor: string | null,
    now: number,
    allowResume = true
  ): TownResolution {
    this.active = true;
    this.lost = false;
    this.queue = [];

    // 0. Resume: DartMUD logs you back in exactly where you logged out, so
    //    the persisted position matching the block means we're still there.
    //    (This is what stops every login from spawning a duplicate town.)
    //    Skipped after a portal transit — the departure and arrival rooms
    //    can be identical twins (Portal Chambers), and we KNOW we moved.
    //    With a hex to go by, the player walked back in from the wilderness
    //    (a login has none), maybe through another doorway of the town on
    //    that hex: a room the block contradicts is not resumed (see
    //    entryContradicts).
    if (allowResume) {
      const last = this.map.room(this.map.pos);
      if (
        last &&
        this.map.pos &&
        this.map.matches(last, block) &&
        !(anchor && this.entryContradicts(last, block))
      ) {
        this.map.touchRoom(last, block, now);
        return { kind: 'entered', pos: this.map.pos, moved: null };
      }
    }

    // 1. Anchor memory: entering from a known hex lands in a known room.
    //    `doorway`: the hex's town and remembered room, when that room has
    //    the block's name but the block contradicts it (another doorway)
    let doorway: { town: Town; room: TownRoom } | null = null;
    if (anchor) {
      const hit = this.map.findTownByAnchor(anchor, block);
      if (hit) {
        const room = hit.town.rooms.get(hit.roomId);
        if (room && this.map.matches(room, block)) {
          if (!this.entryContradicts(room, block)) {
            this.map.touchRoom(room, block, now);
            this.map.pos = { townId: hit.town.id, roomId: room.id };
            return { kind: 'entered', pos: this.map.pos, moved: null };
          }
          doorway = { town: hit.town, room };
        }
        // Same hex, different doorway (gates vs buildings share a hex):
        // a strict match near the remembered room wins.
        if (room) {
          const near = this.map.findMatchesNear(hit.town, block, room.x, room.y, room.z, 4, 2);
          if (near.length === 1) {
            this.map.setAnchor(hit.town, anchor, near[0].id);
            this.map.touchRoom(near[0], block, now);
            this.map.pos = { townId: hit.town.id, roomId: near[0].id };
            return { kind: 'entered', pos: this.map.pos, moved: null };
          }
        }
        // Another doorway of this town: its one room with the block's
        // name, exits and description is the way in, wherever it lies
        // (Kokyo's north and south ends share the city's hex, 16 rows
        // apart on its map; the entry-grade match below can tie on the
        // town's other look-alikes)
        if (doorway) {
          const byDesc = this.map
            .findMatches(doorway.town, block, 8)
            .filter((r) => this.map.descAgrees(r, block));
          if (byDesc.length === 1) {
            this.map.setAnchor(doorway.town, anchor, byDesc[0].id);
            this.map.touchRoom(byDesc[0], block, now);
            this.map.pos = { townId: doorway.town.id, roomId: byDesc[0].id };
            return { kind: 'entered', pos: this.map.pos, moved: null };
          }
        }
      }
    }

    // 2. Entry-grade fingerprint (name + exits + description), unique
    //    across all towns — handles new entrances and lost anchors.
    const global = this.map.findEntryMatchGlobal(block);
    if (global) {
      if (anchor) this.map.setAnchor(global.town, anchor, global.room.id);
      this.map.touchRoom(global.room, block, now);
      this.map.pos = { townId: global.town.id, roomId: global.room.id };
      return { kind: 'entered', pos: this.map.pos, moved: null };
    }

    // 2b. The hex leads into a known town, through a doorway not mapped
    //     yet: a new room of that town, beside the room the hex remembered
    //     (unlinked: how it connects is not known yet). A fresh town here
    //     would start a second copy of the whole town, grown room by room
    //     as the player walks on.
    if (doorway && anchor) {
      const { town, room: near } = doorway;
      const room = this.map.addRoom(town, block, near.x, near.y, near.z, now);
      this.map.setAnchor(town, anchor, room.id);
      this.map.pos = { townId: town.id, roomId: room.id };
      return { kind: 'entered', pos: this.map.pos, moved: null };
    }

    // 3. Unknown entrance — start a fresh town. If it is actually part of
    //    an existing town, the structural merge probe will fuse them once
    //    a couple of rooms are walked.
    const town = this.map.createTown(block.name);
    const room = this.map.addRoom(town, block, 0, 0, 0, now);
    town.entryRoomId = room.id;
    if (anchor) this.map.setAnchor(town, anchor, room.id);
    this.map.pos = { townId: town.id, roomId: room.id };
    return { kind: 'entered', pos: this.map.pos, moved: null };
  }

  /**
   * An entry's remembered room (the position the player left, or the room
   * a hex anchor names) has the block's name, but the block's exits AND its
   * readable description both say it is another room. A town's hex can
   * have several doorways, and an anchor learned on the way out names the
   * room left by, not the one "enter" leads into: walking out of Kokyo's
   * south end lands on the city's hex, and "enter city" from that hex leads
   * to the bridge at its north end, another "Dirt Road". Taken by name, the
   * bridge was filed into the south room, overwrote its exits and prose, and
   * a second copy of the city grew south of it
   * (session_2026-12-03T00-20-20-161.log:788). Exits alone change with
   * doors and descriptions with dynamic prose, so it takes both (as
   * descAgrees says, a disagreeing description may veto a guess).
   */
  private entryContradicts(room: TownRoom, block: TownRoomBlock): boolean {
    return (
      !this.map.matchesStrict(room, block) &&
      descUsable(block.desc) &&
      descUsable(room.desc) &&
      !this.map.descAgrees(room, block)
    );
  }

  /** Distinct rooms current links to (directional + named). */
  private neighborsOf(town: Town, current: TownRoom): TownRoom[] {
    const ids = new Set<number>();
    for (const id of Object.values(current.links)) {
      if (id !== undefined) ids.add(id);
    }
    for (const id of Object.values(current.namedLinks)) ids.add(id);
    const out: TownRoom[] = [];
    for (const id of ids) {
      const r = town.rooms.get(id);
      if (r) out.push(r);
    }
    return out;
  }

  private relocalize(
    block: TownRoomBlock,
    town: Town | null,
    anchor: string | null,
    now: number
  ): TownResolution {
    this.queue = [];
    if (town) {
      const matches = this.map.findMatches(town, block, 8);
      let hit = matches.length === 1 ? matches[0] : null;
      if (!hit && matches.length > 1) {
        // Duplicate fingerprints town-wide — a unique description
        // agreement still identifies the room (recovers inside clone
        // plazas instead of staying lost).
        const byDesc = matches.filter((r) => this.map.descAgrees(r, block));
        if (byDesc.length === 1) hit = byDesc[0];
      }
      if (hit) {
        this.lost = false;
        this.map.touchRoom(hit, block, now);
        this.map.pos = { townId: town.id, roomId: hit.id };
        return { kind: 'relocalized', pos: this.map.pos, moved: null };
      }
      this.lost = true;
      return { kind: 'lost', pos: null, moved: null };
    }
    // No town context at all — treat as an entry
    this.active = false;
    return this.enterTown(block, anchor, now);
  }

  // -------------------------------------------------------------------------
  // Queue repair
  // -------------------------------------------------------------------------

  /** The block is a verbatim re-print of `current`: same name and exits,
   *  and no readable description disagreement. */
  private isReprint(current: TownRoom, block: TownRoomBlock): boolean {
    return (
      this.map.matchesStrict(current, block) &&
      (!descUsable(block.desc) || !descUsable(current.desc) || this.map.descAgrees(current, block))
    );
  }

  /**
   * A dir head the block cannot be the destination of. A room whose exits
   * line omits the way back is very unlikely to be where the head move led:
   * soft failures with room-specific flavor text leave their dead move at
   * the head, and consuming it for the NEXT move's block wires a poison link
   * that the twin-guards then defend forever (Soriktos: the Blue Pearl's
   * one-exit Garden Courtyard spent days wired WEST of the Salon, and every
   * true southern arrival duplicated it). Genuinely non-reciprocal arrivals
   * exist (~2% of corpus moves: sloped trails where "down" returns as
   * "north", the Ancient Temple's Eye), so the head is only dropped for a
   * strictly BETTER explanation: a later queued move whose way back the
   * block lists, or a verbatim re-print of the current room. A recorded link
   * whose destination matches keeps the head (a walked link proves the exit
   * even when a state-truncated exits line hides it). A block WITH named
   * exits can have been reached with the way back being one of them ("n"
   * into a building whose only exit is "out"), so there only a re-print
   * judges: a dead "d" ("You try to descend into the hold, but an awful
   * stench repels you.") otherwise filed the galley deck's look re-print as
   * a phantom deck one floor down.
   */
  private deadDirHead(
    head: Extract<TownMove, { kind: 'dir' }>,
    town: Town,
    current: TownRoom,
    block: TownRoomBlock,
    reprint: boolean
  ): boolean {
    const hasNamed = block.exits.named.length > 0;
    if (current.links[head.dir] === undefined && this.explainedByLaterMove(town, current, block)) {
      return true;
    }
    if (hasNamed ? !reprint : block.exits.dirs.length === 0) return false;
    if (block.exits.dirs.includes(TOWN_REVERSE[head.dir])) return false;
    const linked = current.links[head.dir];
    const dest = linked !== undefined ? town.rooms.get(linked) : undefined;
    if (dest && this.map.matches(dest, block)) return false;
    if (reprint) return true;
    return this.queue.some(
      (m, i) => i > 0 && m.kind === 'dir' && block.exits.dirs.includes(TOWN_REVERSE[m.dir])
    );
  }

  /**
   * Does the block show the room the next queued move leads to from here,
   * over a link already walked? Then an unmapped exit ahead of it went
   * nowhere, with a reply no pattern knows ("w" into the petshop's back
   * room: "You aren't allowed back there."): taken for the unmapped exit's
   * room, the block was filed as a second Northwest Corner and the map ran
   * one step behind from there on. Only on a readable description that
   * agrees, and only a room with no look-alike: the unmapped exit may well
   * lead to the twin of a mapped neighbor.
   */
  private explainedByLaterMove(town: Town, current: TownRoom, block: TownRoomBlock): boolean {
    const next = this.queue[1];
    if (!next || next.kind === 'look' || !descUsable(block.desc)) return false;
    const id = next.kind === 'dir' ? current.links[next.dir] : current.namedLinks[next.cmd];
    const dest = id !== undefined ? town.rooms.get(id) : undefined;
    if (!dest || dest.id === current.id || !descUsable(dest.desc)) return false;
    if (!this.map.matchesStrict(dest, block) || !this.map.descAgrees(dest, block)) return false;
    for (const r of town.rooms.values()) {
      if (r.id !== dest.id && r.name === dest.name && this.map.matchesStrict(r, block))
        return false;
    }
    return true;
  }

  /**
   * A named head that cannot have printed this block. Named moves fail with
   * replies the movement-failure patterns never covered ("What ?" — popped
   * by onUnknownCommand when it can be attributed, but not always), and a
   * dead one used to claim the next block as its "first use": 27 of the 38
   * named links in the corpus replay were false, three of them in Bill's
   * live save (Forecourt -[enter portal]-> a phantom Market, which then
   * overwrote the plaza center with the SE corner's exits).
   *  - A portal command still queued has failed by construction: a working
   *    portal prints its transit line, and onPortalTransit consumes the
   *    command before the arrival block.
   *  - "out" / "back" / "exit" are words the exits line LISTS: a room whose
   *    exits line lacks the word cannot be left that way (the Armory: a dead
   *    "out" filed the Bailey reached next by "door s" as a new Bailey).
   *  - A verbatim re-print of current: the move went nowhere (a following
   *    look's output). Never a self-link.
   *  - A later queued direction that current really has and whose way back
   *    the block lists explains the block better — unless the block lists a
   *    named exit: a named move's destination has one as often as not, so
   *    the block fits both moves ("enter inn" lands in a lobby with "out,
   *    north, and south"; dropping the head for the "n" typed ahead to the
   *    corridor linked the lobby NORTH of the street, and the corridor became
   *    a floater). deadDirHead gates its rule the same way.
   * A walked link from current whose destination matches keeps the head.
   */
  private deadNamedHead(
    head: NamedMove,
    town: Town,
    current: TownRoom,
    block: TownRoomBlock,
    reprint: boolean
  ): boolean {
    if (isPortalCommand(head.cmd)) return true;
    if (
      LISTED_NAMED_EXITS.has(head.cmd) &&
      (current.exitsEver.length > 0 || current.namedExits.length > 0) &&
      !current.namedExits.includes(head.cmd)
    ) {
      return true;
    }
    const linked = current.namedLinks[head.cmd];
    const dest = linked !== undefined ? town.rooms.get(linked) : undefined;
    if (dest && dest.id !== current.id && this.map.matches(dest, block)) return false;
    if (reprint) return true;
    if (!dest && this.explainedByLaterMove(town, current, block)) return true;
    if (block.exits.named.length > 0) return false;
    return this.queue.some(
      (m, i) =>
        i > 0 &&
        m.kind === 'dir' &&
        block.exits.dirs.includes(TOWN_REVERSE[m.dir]) &&
        (current.exits.includes(m.dir) || current.links[m.dir] !== undefined)
    );
  }

  /**
   * The room a first step `dir` out of `current` leads to when the two rooms
   * are joined by exits that are no opposites: up the foyer's east stairs to
   * the balcony, whose northwest leads down to the foyer again (Segliz).
   * Everything else here takes the way back for the opposite direction, so
   * each visit to the balcony made another foyer, street and balcony.
   * Known from the exit already walked between them, the other way around:
   * one of the two rooms lists no way straight back. The text must be that
   * room's, word for word, and only one room may fit.
   */
  private bentReturn(
    town: Town,
    current: TownRoom,
    dir: TownDir,
    block: TownRoomBlock
  ): TownRoom | null {
    const lacks = (r: TownRoom, d: TownDir) =>
      r.exitsEver.length > 0 && r.namedExits.length === 0 && !r.exitsEver.includes(d);
    const fits: TownRoom[] = [];
    for (const r of town.rooms.values()) {
      if (r.id === current.id || r.links[TOWN_REVERSE[dir]] === current.id) continue;
      const bent = (Object.entries(r.links) as [TownDir, number][]).some(
        ([d, id]) =>
          id === current.id &&
          r.exitsEver.includes(d) &&
          current.links[TOWN_REVERSE[d]] !== r.id &&
          (lacks(current, TOWN_REVERSE[d]) || lacks(r, TOWN_REVERSE[dir]))
      );
      if (!bent || !this.map.matchesStrict(r, block)) continue;
      if (!descUsable(block.desc) || !descUsable(r.desc) || !this.map.descAgrees(r, block)) {
        continue;
      }
      fits.push(r);
    }
    return fits.length === 1 ? fits[0] : null;
  }

  /** The named moves at the queue head sent in one burst with it (one alias
   *  expansion — see NAMED_BURST_MS) */
  private namedBurst(): NamedMove[] {
    const head = this.queue[0] as NamedMove;
    let n = 1;
    while (
      n < this.queue.length &&
      this.queue[n].kind === 'named' &&
      Math.abs(this.queue[n].at - head.at) <= NAMED_BURST_MS
    ) {
      n++;
    }
    return this.queue.slice(0, n) as NamedMove[];
  }

  /**
   * The room a first-use named exit may reuse among the strict matches `rs`
   * (more than NAMED_REUSE_MAX: the search hit its limit, too many
   * look-alikes to judge — create instead). Never current: a named exit
   * doesn't lead back into the room it leaves. But current still COUNTS as a
   * look-alike — when it shares the block's fingerprint, two physical rooms
   * already wear it, and a lone other match is no likelier the destination
   * than an unmapped third twin. So:
   *  - a unique description agreement identifies the room (same-fingerprint
   *    twins differ in prose: the Bailey's west and east ends);
   *  - otherwise only a LONE look-alike, current not among them, is reused —
   *    and not when both descriptions are readable and disagree (the
   *    frontier's single-candidate veto: the block itself says "not this
   *    one"). Excluding current before counting turned "current + one twin"
   *    into a unique reuse: from a market side, a door onto an unmapped third
   *    side was filed onto the twin two cells away, and touchRoom overwrote
   *    that twin's description — the plaza's hall-of-mirrors corruption.
   */
  private namedTarget(rs: TownRoom[], current: TownRoom, block: TownRoomBlock): TownRoom | null {
    if (rs.length > NAMED_REUSE_MAX) return null;
    const cands = rs.filter((r) => r.id !== current.id);
    const byDesc = cands.filter((r) => this.map.descAgrees(r, block));
    if (byDesc.length === 1) return byDesc[0];
    if (rs.length !== 1 || cands.length !== 1) return null;
    const lone = cands[0];
    const descVeto =
      descUsable(block.desc) && descUsable(lone.desc) && !this.map.descAgrees(lone, block);
    return descVeto ? null : lone;
  }

  private expireQueue(now: number): void {
    while (this.queue.length > 0 && now - this.queue[0].at > QUEUE_MAX_AGE) {
      this.shiftMove();
    }
  }
}
