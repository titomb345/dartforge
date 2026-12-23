/**
 * Hex localizer — decides where the player is after each survey.
 *
 * Strategy ("paint & correlate"):
 *  - Every survey shows a patch of 1/7/19 hexes of terrain around the player.
 *  - A FIFO queue of pending movement commands predicts where the player
 *    should be.
 *  - The patch is correlated against the already-painted map at the
 *    predicted position, the current position, and all 6 neighbors. The
 *    best-matching shift wins — so the mapper self-corrects even when
 *    commands are lost, movement is forced (follow/flee), or spammed.
 *  - When nothing fits (teleport/recall/login elsewhere), the localizer goes
 *    "lost" and attempts global relocalization by searching the whole map
 *    for a unique patch match. If none exists, mapping continues on a fresh
 *    island that merges back into the main map when a later survey matches.
 *
 * GMCP (onRoomInfo): the game's Room.Info for a hex lists the address of
 * each of the six neighbors, and those addresses never change (see
 * gmcpRoom.ts). Learned onto the map's cells, they place the player
 * exactly wherever any of them is known again: after a portal, in uniform
 * desert, with a one-hex view, at night. Room.Info comes on a 4-second
 * beat, so it checks and corrects what the surveys decided:
 *  - addresses that agree with the position confirm it, and the rest of
 *    the six are learned there (with the neighbors' terrain, which fills in
 *    the ring a one-hex view cannot see);
 *  - addresses that put the player elsewhere move the position there, or
 *    join two islands they prove are one;
 *  - while Room.Info is coming, a survey that would search the whole map
 *    by terrain waits for it instead (heldSurvey), and is painted where
 *    the addresses say. Only when none is known does the terrain search
 *    run, as before. A survey still waiting when the player moves on (the
 *    next survey, a building) is dropped, not guessed at: the message
 *    describes the room the player is in when it comes. Stepping out of a
 *    town gate and straight back in once started a stray island this way.
 * An address learned in the wrong place would place the player wrongly
 * every time, so none is learned where the game's terrain contradicts the
 * map, and while a terrain search's match (which can be wrong in look-alike
 * country) is unconfirmed, what is learned is provisional: it never moves
 * an address learned before, does not count as evidence for the position
 * it was learned at, and moves with the position when a known address
 * corrects it.
 */

import type { Direction, HexCoord } from './hexUtils';
import { applyDirection, getDirectionOffset, oppositeDirection, parseDirection } from './hexUtils';
import type { HexTerrainType } from './hexTerrainPatterns';
import type { ParsedHexArt } from './hexArtParser';
import { HexMapStore, type HexPos } from './hexMap';
import { ROOM_INFO_HEX_DIRS, type GmcpRoomInfo } from './gmcpRoom';

// ---------------------------------------------------------------------------
// Tuning constants
// ---------------------------------------------------------------------------

/** Pending moves older than this are dropped (ms) */
const QUEUE_MAX_AGE = 20_000;
/** Max queued pending moves */
const QUEUE_MAX_LEN = 12;
/** Minimum known (already-painted) overlap hexes required to judge a candidate */
const MIN_EVIDENCE = 3;
/** Minimum overlap for a global relocalization match */
const RELOC_MIN_OVERLAP = 6;
/** A queued move consumed by an identity match must be at least this stale (ms) */
const STALE_MOVE_AGE = 5_000;
/**
 * Surveys that must fit a terrain search's placement before what was learned
 * since counts as sure (see `unconfirmed`): each one a wide view that fits
 * its hex exactly, where no neighbouring hex fits, on painted ground.
 */
const GUESS_CONFIRM_FITS = 4;
/**
 * A match by terrain (a search of the whole map, or a join by terrain) is
 * only as good as what is painted under the view there. It must cover
 * MATCH_MIN_OVERLAP known hexes, or show MATCH_MIN_TERRAINS terrains, and
 * never only one: in country of one or two terrains a smaller match is
 * often a hex off, and a view whose other terrains fall on unpainted
 * ground fits any stretch of the one terrain at the map's edge (in the
 * fuzz, every search that matched hexes of one terrain was wrong, and most
 * that matched under a dozen of two).
 */
const MATCH_MIN_OVERLAP = 12;
const MATCH_MIN_TERRAINS = 3;
/**
 * A join by terrain (tryMergeProbe) cannot be undone, so on top of that the
 * two islands, laid over each other there, differ on no more than one hex
 * per MERGE_AGREE_PER_DIFFER that agree (at least one: a misread hex, a
 * piece's own slip): a view can match exactly where the rest of the two
 * pieces says it is wrong (in the replayed logs, 3 or 4 of a dozen hexes).
 * Any stricter, and big pieces built with a few slips of their own stay
 * apart for good.
 */
const MERGE_AGREE_PER_DIFFER = 4;
/**
 * And the hexes a match by terrain agrees on must be more than chance:
 * each counts as many bits as its terrain is rare on the map (-log2 of its
 * share: a hex of the plains that cover most of it says little, a rare one
 * a lot), and together they beat log2 of the places the match could fall
 * by chance by MATCH_SPARE_BITS (one chance match in 256). For a join, the
 * hexes the two islands agree on, against the larger island's size: where
 * the pieces overlap only under the view, a dozen hexes of two terrains
 * matched by chance, and in the fuzz most joins in country of two terrains
 * were wrong. For a search, the hexes under the view, against the whole
 * map: there 12 to 18 hexes of two terrains matched with 3 bits or less to
 * spare, and in the fuzz 24 of 26 placements short of the bar were wrong.
 * Joins with 6 to 8 bits to spare were still a coin toss in the fuzz (7
 * right, 6 wrong), and a wrong join cannot be undone, while a piece kept
 * apart waits for Room.Info's addresses to join it. In the old-log corpus
 * every join has 9.4 bits to spare and every search 10.
 */
const MATCH_SPARE_BITS = 8;
/**
 * Room.Info comes on a 4-second beat while the player moves. A wait for one
 * this long with none coming means the game stopped sending them (a
 * reconnect does): surveys are placed by terrain again (ms).
 */
const ROOM_INFO_LAPSE_MS = 9_000;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PendingMove {
  dir: Direction;
  at: number;
  /** "back": the opposite of the move before it (re-aimed by rebaseBacks) */
  back?: true;
}

export interface SurveyInput {
  /** Parsed hex art, or null when the survey produced no readable art (blind) */
  art: ParsedHexArt | null;
  description: string;
  now: number;
  /**
   * The survey is the first one out of a town, and leaving the room the
   * player left from has put them on these hexes before (its town anchors,
   * on any island). See placeAtExit.
   */
  exitHexes?: readonly HexPos[];
}

export type ResolutionKind =
  | 'first' // very first survey — map origin established
  | 'expected' // matched the queue prediction
  | 'stationary' // identity match (look/manual survey)
  | 'corrected' // view correlation overrode the prediction
  | 'frontier' // no painted evidence nearby — trusted the movement chain
  | 'ambiguous' // several positions fit — trusted the movement chain
  | 'exited' // first survey out of a town: on a hex leaving that room led to before
  | 'relocalized' // was lost; found a unique global match
  | 'new-island' // was lost; started a fresh island
  | 'blind' // no art — advanced along the movement chain
  | 'lost'; // could not resolve; position unknown until relocalized

export interface SurveyResolution {
  kind: ResolutionKind;
  pos: HexPos | null;
  moved: Direction | null;
  /** Number of already-painted hexes that disagreed with this survey */
  conflicts: number;
  /** Islands merged during this survey (from → into) */
  merged?: { from: number; into: number };
}

export type RoomInfoKind =
  | 'ignored' // not a hex, or indoors: nothing to do
  | 'learned' // no address known yet: learned around the position
  | 'confirmed' // known addresses agree with the position
  | 'corrected' // they put the player elsewhere on the same island: moved
  | 'merged' // they put the player on another island: the islands joined
  | 'relocalized' // position was unknown: placed by address
  | 'unplaced' // position unknown and no address known
  | 'unconfirmed' // the position is a terrain search's, unconfirmed: learned provisionally
  | 'deferred' // none of the addresses known, moves still queued: nothing learned yet
  | 'repaired' // the terrain proved known addresses wrong: forgotten, relearned here
  | 'conflict'; // the evidence disagrees: nothing changed or learned

export interface RoomInfoResolution {
  kind: RoomInfoKind;
  pos: HexPos | null;
  /** Addresses newly learned onto the map */
  learned: number;
  /** Islands joined (from → into) */
  merged?: { from: number; into: number };
  /** A survey that waited for this message (see heldSurvey), now resolved */
  survey?: SurveyResolution;
  /** 'corrected'/'merged' by spending the queued move: a step no survey
   *  showed (a dark step), the position before it was right */
  stepped?: true;
}

// ---------------------------------------------------------------------------
// Description parsing
// ---------------------------------------------------------------------------

// Direction lists run until the sentence's period: "southeast, and south",
// "northeast, southeast, and south". Tokenizing + parseDirection filtering
// drops "and" and any stray words.
const RIVER_DESC_RE = /\brivers?(?: with an? [a-z ]{1,30}?)? to the ([a-z, ]+)/gi;
const CLIFF_DESC_RE = /\bcliffs? to the ([a-z, ]+)/gi;
const BRIDGE_DESC_RE = /\brivers? with an? [a-z ]{0,20}?bridge to the ([a-z, ]+)/gi;

function parseEdgeDirections(description: string, re: RegExp): Direction[] {
  const dirs: Direction[] = [];
  for (const m of description.matchAll(re)) {
    for (const word of m[1].split(/[^a-z]+/i)) {
      const dir = parseDirection(word);
      if (dir && !dirs.includes(dir)) dirs.push(dir);
    }
  }
  return dirs;
}

/**
 * Extract river directions from a wilderness description. Handles crossing
 * modifiers and multiple river sentences, e.g.
 *   "There is a swift river to the southeast, and south." → [se, s]
 *   "There is a swift river to the north.  There is a swift river with a
 *    fjord to the northwest." → [n, nw]
 *   "...river with a stone bridge to the northeast." → [ne]
 */
export function parseRiverDirections(description: string): Direction[] {
  return parseEdgeDirections(description, RIVER_DESC_RE);
}

/**
 * Extract cliff directions, e.g. "There is a cliff to the northeast,
 * southeast, and south." → [ne, se, s]
 */
export function parseCliffDirections(description: string): Direction[] {
  return parseEdgeDirections(description, CLIFF_DESC_RE);
}

/**
 * Extract BRIDGED river directions — "There is a swift river with a stone
 * bridge to the northeast." → [ne]. A bridge is a zero-concentration
 * crossing over the river edge.
 */
export function parseBridgeDirections(description: string): Direction[] {
  return parseEdgeDirections(description, BRIDGE_DESC_RE);
}

// ---------------------------------------------------------------------------
// Localizer
// ---------------------------------------------------------------------------

/** A survey that waits for Room.Info before a terrain search (onRoomInfo) */
interface HeldSurvey {
  patch: Map<string, HexTerrainType>;
  art: ParsedHexArt;
  description: string;
  now: number;
  /** The queued move the survey answered: once it is placed, the step
   *  "back" retraces (unknown, "back" was not tracked, and with a one-hex
   *  view the map fell a hex behind the player for good) */
  step: Direction | null;
}

export class HexLocalizer {
  private queue: PendingMove[] = [];
  /**
   * The last hex move the player made (a survey placed it, or a blind one
   * advanced along it), or null when unknown: after a terrain search, a
   * building, a fresh login. "back" retraces it. Kept on the map
   * (HexMapStore.lastStep), so it is saved with the position.
   */
  private get lastMove(): Direction | null {
    return this.map.lastStep;
  }
  private set lastMove(dir: Direction | null) {
    this.map.lastStep = dir;
  }
  lost = false;
  /**
   * Room.Info has come for a hex since the last login (onRoomInfo), so the
   * next one is at most a beat away: a survey that would need a terrain
   * search waits for it instead (heldSurvey).
   */
  private roomInfoFlowing = false;
  private heldSurvey: HeldSurvey | null = null;
  /** When the first survey of the current wait for Room.Info came (a
   *  dropped survey's wait goes on in the next one), else null */
  private waitingSince: number | null = null;
  /**
   * The position came from a terrain search (relocalize) and no address
   * has confirmed it yet. Look-alike country can match in the wrong place,
   * and an address learned there would place the player wrongly from then
   * on: what is learned meanwhile is provisional (see the module comment).
   */
  private unconfirmed = false;
  /** Addresses learned while unconfirmed, in this session */
  private provisional = new Set<string>();
  /** Surveys that fitted the unconfirmed placement since it was made (see
   *  GUESS_CONFIRM_FITS) */
  private guessFits = 0;
  /**
   * The last survey's view and the hex it was placed on, `verified` when the
   * map there already matched it in full and no neighbouring hex did (the
   * terrain singled the hex out). Room.Info corrections check against it.
   * Null once the position moves without a survey.
   */
  private lastView: { patch: Map<string, HexTerrainType>; at: HexPos; verified: boolean } | null =
    null;
  /**
   * True after a town/building room was seen and until the next survey.
   * While indoors, direction commands move you through ROOMS, not hexes —
   * they must not enter the queue, and their failures must not mark the
   * outdoor hex the map is still parked on.
   */
  indoors = false;

  constructor(private map: HexMapStore) {}

  get pendingMoves(): readonly PendingMove[] {
    return this.queue;
  }

  /**
   * Track an outgoing command. Recognizes bare hex directions and
   * prefixed movement forms ("lead ne", "row s", "sneak nw", "swim se").
   */
  trackCommand(command: string, now: number): boolean {
    const trimmed = command.trim().toLowerCase();
    let dirWord = trimmed;
    const spaceIdx = trimmed.indexOf(' ');
    if (spaceIdx > 0) {
      const prefix = trimmed.slice(0, spaceIdx);
      if (
        prefix !== 'lead' &&
        prefix !== 'row' &&
        prefix !== 'sneak' &&
        prefix !== 'swim' &&
        prefix !== 'go'
      ) {
        return false;
      }
      dirWord = trimmed.slice(spaceIdx + 1).trim();
    }
    if (dirWord === 'back') return this.trackBack(now);
    const dir = parseDirection(dirWord);
    if (!dir) return false;
    if (this.indoors) return false; // room movement, not hex movement
    this.pushMove(dir, now);
    return true;
  }

  /**
   * "back" (the numpad's + by default) returns the player to the hex they
   * came from: the opposite of the last move, queued or made. Untracked it
   * left the map one hex behind the player, and in a one-hex view every
   * step after painted the wrong hex (Dec 2026, by the Soriktos gate).
   * With no last move known (after a terrain search, or a town, which
   * "back" walks into) it is not tracked: the survey places it.
   */
  private trackBack(now: number): boolean {
    if (this.indoors) return false;
    const prev = this.queue.length > 0 ? this.queue[this.queue.length - 1].dir : this.lastMove;
    if (!prev) return false;
    this.queue.push({ dir: oppositeDirection(prev), at: now, back: true });
    if (this.queue.length > QUEUE_MAX_LEN) this.queue.shift();
    return true;
  }

  /**
   * Re-aim each queued "back" from the move before it: a move ahead of it
   * failed or went another way than queued. One with no move before it
   * known is dropped (the survey places it).
   */
  private rebaseBacks(): void {
    if (!this.queue.some((m) => m.back)) return;
    let prev = this.lastMove;
    this.queue = this.queue.filter((m) => {
      if (m.back) {
        if (!prev) return false;
        m.dir = oppositeDirection(prev);
      }
      prev = m.dir;
      return true;
    });
  }

  /** A forced movement happened (led/dragged by another player). */
  trackForcedMove(dir: Direction, now: number): void {
    this.pushMove(dir, now);
  }

  private pushMove(dir: Direction, now: number): void {
    this.queue.push({ dir, at: now });
    if (this.queue.length > QUEUE_MAX_LEN) this.queue.shift();
  }

  /**
   * A movement-failure message arrived — drop the oldest pending move.
   * Hard failures (physical terrain) also record a blocked edge — but never
   * while indoors, where failures belong to rooms, not hexes.
   */
  onMoveFailed(hard: boolean): Direction | null {
    const failed = this.queue.shift();
    if (hard && failed && this.map.pos && !this.lost && !this.indoors) {
      this.map.markBlocked(this.map.pos, failed.dir);
    }
    this.rebaseBacks();
    return failed?.dir ?? null;
  }

  /**
   * A non-hex room (town/dungeon) was entered. The move that led inside is
   * recorded as a blocked hex edge (that direction enters a building, not
   * the neighboring hex — walks must not route through it), pending moves
   * are dropped, and the localizer goes indoors until the next survey.
   * `markEntry` false: no hex move led inside (stepping off a boat onto a
   * dock; the pending moves are the boat's rows).
   */
  onTownRoom(now: number, markEntry = true): void {
    // A survey still waiting for Room.Info was a step outside and back: the
    // position stays unknown (the next survey outside waits in its place)
    this.dropHeld();
    // The wait for Room.Info ends here: a stay in town is no lapse (kept,
    // the first survey out after a minute indoors searched by terrain at
    // once and started a stray island at the gate)
    this.waitingSince = null;
    this.lastView = null;
    if (markEntry && !this.indoors && this.map.pos && !this.lost) {
      const head = this.queue[0];
      if (head && now - head.at < 5_000) {
        this.map.markBlocked(this.map.pos, head.dir);
      }
    }
    this.queue = [];
    this.lastMove = null; // "back" from the first hex out walks into the town
    this.indoors = true;
  }

  /**
   * "You board the boat." The boat sits on the hex the player stood on, and
   * "row <dir>" moves it across hexes: hex moves count again, from here.
   * Its rooms are no building (the owner keeps them from onTownRoom while
   * the town engine says aboard): a look inside the rowboat flipped the map
   * indoors, and the next survey back out.
   */
  onBoardBoat(): void {
    this.queue = [];
    this.lastMove = null;
    this.waitingSince = null;
    this.indoors = false;
  }

  /**
   * A move the server answered with a room, not a view (a rowboat pulling
   * into a harbor): the queued move happened. Advance along it without
   * painting, like a survey whose art could not be read.
   */
  onUnseenMove(now: number): SurveyResolution {
    return this.onSurvey({ art: null, description: '', now });
  }

  /** Reset transient state (as a new localizer on an app restart). Map data
   *  is untouched, the last step included (it is saved with the position;
   *  a fresh login forgets it, onLogin). */
  reset(): void {
    this.queue = [];
    this.lastView = null;
    this.lost = false;
    this.indoors = false;
    this.roomInfoFlowing = false;
    this.heldSurvey = null;
    this.waitingSince = null;
    this.unconfirmed = false;
    this.provisional.clear();
  }

  /**
   * A login line arrived: a new server session. Whether it sends Room.Info
   * has to be seen again (a reconnect to a character still in the game
   * gets none). A survey still waiting for one is dropped: the position
   * stays unknown, and the session's first survey finds it. `resumed`
   * ("reconnecting to old object"): the character never left the game, and
   * its "back" still retraces the last step taken before the link dropped
   * (seen Dec 15 2026: "back" eleven minutes after a reconnect walked north
   * after the last "s" before it); a fresh login forgets it.
   */
  onLogin(resumed = false): void {
    this.dropHeld();
    // A move sent as the link dropped may never have reached the game
    this.queue = [];
    this.lastView = null;
    this.waitingSince = null;
    this.roomInfoFlowing = false;
    if (!resumed) this.lastMove = null;
  }

  /** True while a survey waits for Room.Info to place it */
  get waitingForRoomInfo(): boolean {
    return this.heldSurvey !== null;
  }

  /** Forget a survey waiting for Room.Info: the player moved on before it
   *  came, and the message will describe where they are by then. The
   *  position stays unknown. */
  private dropHeld(): void {
    if (!this.heldSurvey) return;
    this.heldSurvey = null;
    this.lost = true;
  }

  /**
   * Resolve a survey. This is the single entry point that updates position
   * and paints the map.
   */
  onSurvey(input: SurveyInput): SurveyResolution {
    const { art, description, now } = input;
    const wasIndoors = this.indoors;
    this.indoors = false; // surveys only happen in the wilderness
    this.expireQueue(now);
    this.rebaseBacks();
    // The player moved on before Room.Info placed the last survey: this one
    // waits in its place (relocalizeOrHold)
    this.dropHeld();

    // --- Blind survey (no art): advance along the chain without painting ---
    if (!art || art.hexes.size === 0) {
      const move = this.queue.shift();
      if (move && this.map.pos && !this.lost) {
        const n = applyDirection(this.map.pos, move.dir);
        this.map.pos = { island: this.map.pos.island, q: n.q, r: n.r };
        this.lastMove = move.dir;
        this.lastView = null;
        return { kind: 'blind', pos: this.map.pos, moved: move.dir, conflicts: 0 };
      }
      if (this.lost || move) this.lastMove = null;
      return { kind: this.lost ? 'lost' : 'blind', pos: this.map.pos, moved: null, conflicts: 0 };
    }

    const patch = art.hexes;

    // --- First survey ever: establish origin ---
    if (this.map.size === 0) {
      this.map.pos = { island: 0, q: 0, r: 0 };
      this.queue.shift();
      this.lastMove = null;
      const conflicts = this.paint(patch, art, description, now);
      return { kind: 'first', pos: this.map.pos, moved: null, conflicts };
    }

    // --- First survey out of a town: where leaving that room led before ---
    if (wasIndoors && input.exitHexes?.length) {
      const exited = this.placeAtExit(input.exitHexes, patch, art, description, now);
      if (exited) return exited;
    }

    // --- No position (fresh session on an existing map) or lost: relocalize ---
    if (!this.map.pos || this.lost) {
      return this.relocalizeOrHold(patch, art, description, now);
    }

    const pos = this.map.pos;

    // --- Score candidate shifts ---
    const expectedDir = this.queue.length > 0 ? this.queue[0].dir : null;
    const expected: HexCoord = expectedDir ? applyDirection(pos, expectedDir) : pos;

    interface Candidate {
      coord: HexCoord;
      dir: Direction | null;
      known: number;
      match: number;
    }

    const candidates: Candidate[] = [];
    const seen = new Set<string>();
    const addCandidate = (coord: HexCoord, dir: Direction | null) => {
      const key = `${coord.q},${coord.r}`;
      if (seen.has(key)) return;
      seen.add(key);
      const { known, match } = this.score(pos.island, coord, patch);
      candidates.push({ coord, dir, known, match });
    };

    addCandidate(pos, null);
    for (const dir of ['n', 'ne', 'se', 's', 'sw', 'nw'] as Direction[]) {
      addCandidate(applyDirection(pos, dir), dir);
    }

    const tolerance = (known: number) => (known >= 6 ? 1 : 0);
    const isGood = (c: Candidate) =>
      c.known >= MIN_EVIDENCE && c.known - c.match <= tolerance(c.known);

    const expectedCand = candidates.find(
      (c) => c.coord.q === expected.q && c.coord.r === expected.r
    )!;
    const good = candidates.filter(isGood);
    // Nothing painted at the chain's hex contradicts the view, though too
    // little may be painted there to judge it (after one-hex views, a wide
    // view finds a hex or two ahead and the whole trail behind). When other
    // hexes fit too, the terrain decides nothing and the chain still wins:
    // taken as a failed move, the map fell a hex behind and painted every
    // view after it one off.
    const fitsExpected = expectedCand.known - expectedCand.match <= tolerance(expectedCand.known);

    let accepted: Candidate;
    let kind: ResolutionKind;

    if (isGood(expectedCand)) {
      accepted = expectedCand;
      kind = expectedCand.dir === null ? 'stationary' : 'expected';
    } else if (good.length === 1) {
      accepted = good[0];
      kind = 'corrected';
    } else if (good.length === 0) {
      const maxKnown = Math.max(...candidates.map((c) => c.known));
      // No move queued, and what is painted where the player stands says
      // the view is not here: they were moved without a command (a portal,
      // a boat, another way out of a building), and a view this small
      // cannot see where to. Kept, the position started a trail from the
      // wrong hex, painted over what was there (farmland by a port city
      // became mountains in a Sep 2026 log), and Room.Info, finding the
      // trail's own paint around it, learned six addresses on it
      const movedUnasked = this.queue.length === 0 && expectedCand.known > expectedCand.match;
      if (maxKnown < MIN_EVIDENCE && !movedUnasked) {
        // Frontier — nothing painted around here yet; trust the chain
        accepted = expectedCand;
        kind = 'frontier';
      } else {
        // Solid evidence contradicts every nearby position (or the hex
        // underfoot does, above) — we teleported
        return this.relocalizeOrHold(patch, art, description, now, true);
      }
    } else {
      // Multiple positions fit (uniform terrain) — prefer the chain
      const identity = good.find((c) => c.dir === null);
      accepted = (fitsExpected ? expectedCand : null) ?? identity ?? good[0];
      kind = 'ambiguous';
    }

    // --- Reconcile the queue with what actually happened ---
    if (this.queue.length > 0) {
      if (accepted.dir !== null) {
        // Find the accepted direction near the head of the queue and drop
        // everything up to and including it. This resyncs after a missed
        // survey or an unrecognized silent failure instead of staying
        // permanently one move behind.
        const searchDepth = Math.min(this.queue.length, 3);
        let matched = -1;
        for (let i = 0; i < searchDepth; i++) {
          if (this.queue[i].dir === accepted.dir) {
            matched = i;
            break;
          }
        }
        if (matched >= 0) this.queue.splice(0, matched + 1);
        else this.queue.shift(); // forced/unexpected move — drop the stale head
      } else if (now - this.queue[0].at > STALE_MOVE_AGE) {
        this.queue.shift(); // move silently failed / never happened
      }
    }

    // Auto-heal stale blocked marks: we just moved through this edge, so it
    // clearly isn't blocked (marks can go stale from mis-attribution).
    if (accepted.dir !== null) {
      const fromCell = this.map.getAt(pos);
      if (fromCell?.blocked.includes(accepted.dir)) {
        this.map.unmarkBlocked(pos, accepted.dir);
      }
    }

    this.map.pos = { island: pos.island, q: accepted.coord.q, r: accepted.coord.r };
    if (accepted.dir !== null) this.lastMove = accepted.dir;
    // Landmarks scatter when placed from low-confidence positions; terrain
    // painting self-heals, landmark placement doesn't — so gate it.
    const confident = kind !== 'ambiguous' && kind !== 'frontier';
    const conflicts = this.paint(patch, art, description, now, confident);

    // While on a secondary island, probe for a merge with the rest of the map
    const merged = this.tryMergeProbe(patch, now);

    // The terrain singled this hex out: the map there matched the view in
    // full before it was painted, and no neighbouring hex did
    const verified =
      good.length === 1 &&
      good[0] === accepted &&
      accepted.known >= RELOC_MIN_OVERLAP &&
      accepted.known === accepted.match;
    this.lastView = merged ? null : { patch, at: this.map.pos, verified };
    // Enough of those on a terrain search's placement show it right: what
    // was learned since is kept (a later contradiction, a teleport or a
    // hex the old map painted wrong, no longer throws it away)
    if (this.unconfirmed && verified && this.isDistinctive(patch)) {
      if (++this.guessFits >= GUESS_CONFIRM_FITS) this.endGuess(false);
    }

    return {
      kind,
      pos: this.map.pos,
      moved: accepted.dir,
      conflicts,
      ...(merged ? { merged } : {}),
    };
  }

  // -------------------------------------------------------------------------
  // Correlation scoring
  // -------------------------------------------------------------------------

  /**
   * Compare the patch against the painted map centered at `center`.
   * Returns how many patch hexes were already known and how many matched.
   */
  private score(
    island: number,
    center: HexCoord,
    patch: Map<string, HexTerrainType>
  ): { known: number; match: number } {
    let known = 0;
    let match = 0;
    for (const [rel, terrain] of patch) {
      if (terrain === 'unknown') continue;
      const comma = rel.indexOf(',');
      const dq = Number(rel.slice(0, comma));
      const dr = Number(rel.slice(comma + 1));
      const cell = this.map.get(island, center.q + dq, center.r + dr);
      if (!cell || cell.terrain === 'unknown') continue;
      known++;
      if (cell.terrain === terrain) match++;
    }
    return { known, match };
  }

  // -------------------------------------------------------------------------
  // Global relocalization & islands
  // -------------------------------------------------------------------------

  /** Is this patch distinctive enough to identify a position globally? */
  private isDistinctive(patch: Map<string, HexTerrainType>): boolean {
    if (patch.size < 7) return false;
    const terrains = new Set<HexTerrainType>();
    for (const t of patch.values()) {
      if (t !== 'unknown') terrains.add(t);
    }
    return terrains.size >= 2;
  }

  /**
   * Search the map for positions matching the patch.
   * `onlyIsland` restricts the search to one island; `excludeIsland` skips one.
   * Returns matches capped at `limit` (early-exits once exceeded).
   */
  private globalMatches(
    patch: Map<string, HexTerrainType>,
    opts: { onlyIsland?: number; excludeIsland?: number },
    limit: number
  ): HexPos[] {
    const centerTerrain = patch.get('0,0');
    if (!centerTerrain || centerTerrain === 'unknown') return [];
    const seeds = this.map.keysWithTerrain(centerTerrain);
    if (!seeds) return [];

    // The view's known hexes, read once for every seed (score's reading)
    const dqs: number[] = [];
    const drs: number[] = [];
    const terrains: HexTerrainType[] = [];
    for (const [rel, terrain] of patch) {
      if (terrain === 'unknown') continue;
      const comma = rel.indexOf(',');
      dqs.push(Number(rel.slice(0, comma)));
      drs.push(Number(rel.slice(comma + 1)));
      terrains.push(terrain);
    }
    /** score() finds known >= RELOC_MIN_OVERLAP and known === match here,
     *  told from its first differing hex on (most seeds differ early) */
    const fits = (island: number, q: number, r: number): boolean => {
      let known = 0;
      for (let i = 0; i < terrains.length; i++) {
        const cell = this.map.get(island, q + dqs[i], r + drs[i]);
        if (!cell || cell.terrain === 'unknown') continue;
        if (cell.terrain !== terrains[i]) return false;
        known++;
      }
      return known >= RELOC_MIN_OVERLAP;
    };

    const matches: HexPos[] = [];
    for (const key of seeds) {
      const cand = this.map.parseKey(key);
      if (opts.onlyIsland !== undefined && cand.island !== opts.onlyIsland) continue;
      if (opts.excludeIsland !== undefined && cand.island === opts.excludeIsland) continue;
      if (fits(cand.island, cand.q, cand.r)) {
        matches.push(cand);
        if (matches.length > limit) break;
      }
    }
    return matches;
  }

  /**
   * Find a unique anchor position for the patch. The primary island is
   * consulted first — a unique match there wins even when duplicated
   * fragments exist on smaller islands. Falls back to a globally unique
   * match across all islands. The one match must tell places apart
   * (matchTells): a spot that fits for lack of painted ground is no answer,
   * and for a search (no island left out), neither is one that fits as
   * often as chance would (MATCH_SPARE_BITS; a join checks that over the
   * whole overlap, mergeSupported).
   */
  private findUniqueAnchor(
    patch: Map<string, HexTerrainType>,
    excludeIsland?: number
  ): HexPos | null {
    const primary = this.map.primaryIsland();
    const told = (at: HexPos) =>
      this.matchTells(at, patch, excludeIsland === undefined) ? at : null;
    if (excludeIsland === undefined || primary !== excludeIsland) {
      const inPrimary = this.globalMatches(patch, { onlyIsland: primary }, 1);
      if (inPrimary.length === 1) return told(inPrimary[0]);
      if (inPrimary.length > 1) return null; // ambiguous even on the mainland
    }
    const anywhere = this.globalMatches(
      patch,
      excludeIsland === undefined ? {} : { excludeIsland },
      1
    );
    return anywhere.length === 1 ? told(anywhere[0]) : null;
  }

  /** Does what is painted under the view `patch` at `at` say enough for a
   *  match by terrain there (see MATCH_MIN_OVERLAP), and for a search
   *  across the whole map, more than chance (MATCH_SPARE_BITS)? */
  private matchTells(at: HexPos, patch: Map<string, HexTerrainType>, search: boolean): boolean {
    let known = 0;
    let bits = 0;
    const shown = new Set<HexTerrainType>();
    for (const [rel, terrain] of patch) {
      if (terrain === 'unknown') continue;
      const [dq, dr] = rel.split(',').map(Number);
      const t = this.map.get(at.island, at.q + dq, at.r + dr)?.terrain;
      if (!t || t === 'unknown') continue;
      known++;
      shown.add(t);
      bits -= Math.log2(this.map.terrainShare(t));
    }
    if (shown.size < 2 || (known < MATCH_MIN_OVERLAP && shown.size < MATCH_MIN_TERRAINS))
      return false;
    return !search || bits >= Math.log2(this.map.knownCount) + MATCH_SPARE_BITS;
  }

  /**
   * The position is unknown or contradicted. While Room.Info is coming,
   * wait for it (onRoomInfo places the survey by address, or by terrain
   * when no address is known); otherwise search by terrain now. Either way
   * the moves queued so far are spent: whatever they did, this survey is
   * where they led. A wait that has gone on past ROOM_INFO_LAPSE_MS with
   * no message (the surveys that waited before this one were dropped)
   * means none is coming: search by terrain, as before Room.Info.
   */
  private relocalizeOrHold(
    patch: Map<string, HexTerrainType>,
    art: ParsedHexArt,
    description: string,
    now: number,
    contradicted = false
  ): SurveyResolution {
    // A survey contradicting a terrain search's guess shows it wrong
    if (contradicted && this.unconfirmed) this.endGuess(true);
    if (this.roomInfoFlowing && this.waitingSince !== null) {
      if (now - this.waitingSince > ROOM_INFO_LAPSE_MS) this.roomInfoFlowing = false;
    }
    if (!this.roomInfoFlowing) {
      this.waitingSince = null;
      return this.relocalize(patch, art, description, now);
    }
    this.waitingSince ??= now;
    const step = this.queue[0]?.dir ?? null;
    this.queue = [];
    this.lastMove = null;
    this.lost = true;
    this.heldSurvey = { patch, art, description, now, step };
    return { kind: 'lost', pos: null, moved: null, conflicts: 0 };
  }

  /** Do the queued moves lead from `pos` over `to`? */
  private queueReaches(pos: HexPos, to: HexPos): boolean {
    let at = pos;
    return this.queue.some((move) => samePos((at = applyDirectionPos(at, move.dir)), to));
  }

  /**
   * A correction from `pos` to `best` spends the queued move (see
   * onRoomInfo): true when it was the step that led there (a dark step).
   */
  private spendHead(pos: HexPos, best: HexPos): boolean {
    const head = this.queue[0];
    if (!head) return false;
    this.queue.shift();
    const stepped = samePos(applyDirectionPos(pos, head.dir), best);
    this.lastMove = stepped ? head.dir : null;
    this.rebaseBacks();
    return stepped;
  }

  /**
   * An unconfirmed stretch (see `unconfirmed`) ends without an address
   * confirming it. `wrong`: a survey or the game's terrain contradicted the
   * guess it started from, so the addresses it learned sit in the wrong
   * place and are forgotten (kept, they would place the player there on
   * every later visit, and "confirm" the same wrong guess). Otherwise (a
   * new placement, a building, a reconnect) they stay: nothing showed the
   * guess wrong, and addresses learned from scratch have no other way to
   * become known.
   */
  private endGuess(wrong: boolean): void {
    if (wrong) for (const addr of this.provisional) this.map.forgetAddr(addr);
    this.provisional.clear();
    this.unconfirmed = false;
  }

  /**
   * Cells around `pos` the map knows by another address than the game
   * gives for that neighbor (the stretch's own provisional ones aside): the
   * player is not where the map says.
   */
  private ringClashes(pos: HexPos, info: GmcpRoomInfo): number {
    let clashes = 0;
    for (const dir of ROOM_INFO_HEX_DIRS) {
      const addr = info.neighbors[dir];
      if (!addr) continue;
      const n = applyDirection(pos, dir);
      const have = this.map.get(pos.island, n.q, n.r)?.addr;
      if (have && have !== addr && !this.provisional.has(have)) clashes++;
    }
    return clashes;
  }

  /**
   * Search the whole map by terrain. `fresh`: the survey is the latest
   * word (moves queued before it are spent); false for a held survey
   * resolved later, when the queue holds moves sent after it.
   */
  private relocalize(
    patch: Map<string, HexTerrainType>,
    art: ParsedHexArt,
    description: string,
    now: number,
    fresh = true
  ): SurveyResolution {
    // Wherever this puts the player, the hex they came from is unknown, and
    // the view is not checked against neighbours (see lastView)
    this.lastMove = null;
    this.lastView = null;
    if (this.isDistinctive(patch)) {
      const anchor = this.findUniqueAnchor(patch);
      if (anchor) {
        this.map.pos = anchor;
        this.lost = false;
        this.unconfirmed = true;
        this.guessFits = 0;
        // (What the last unconfirmed stretch learned stays as it is)
        this.provisional.clear();
        if (fresh) this.queue = [];
        const conflicts = this.paint(patch, art, description, now);
        return { kind: 'relocalized', pos: this.map.pos, moved: null, conflicts };
      }
      // No unique match: start a fresh island and keep mapping
      return this.startIsland(patch, art, description, now, fresh);
    }

    // Patch too weak to identify anything — stay lost, don't paint
    this.lost = true;
    return { kind: 'lost', pos: null, moved: null, conflicts: 0 };
  }

  /**
   * A fresh island at the survey, to keep mapping where nothing places the
   * player. Its frame is new, so addresses learned on it are right relative
   * to it, and join it to the rest once one of them turns up there.
   */
  private startIsland(
    patch: Map<string, HexTerrainType>,
    art: ParsedHexArt,
    description: string,
    now: number,
    fresh: boolean
  ): SurveyResolution {
    const island = this.map.nextIsland++;
    this.map.pos = { island, q: 0, r: 0 };
    this.lost = false;
    this.unconfirmed = false;
    this.provisional.clear();
    if (fresh) this.queue = [];
    const conflicts = this.paint(patch, art, description, now);
    return { kind: 'new-island', pos: this.map.pos, moved: null, conflicts };
  }

  /**
   * The first survey out of a town. The position is still the hex the town
   * was entered from, which is the wrong one whenever the player leaves by
   * another gate; the town map knows where leaving this room put them
   * before (`hexes`: its anchors). The one the view fits is taken, before
   * any search of the whole map. The fit is lenient where the view is wide
   * (a quarter of the known hexes may differ: a few hexes painted wrong by
   * steps tracked wrong in a one-hex view once made every search fail by
   * the Soriktos gate and start a stray island each time), exact where it
   * is not, and the view must know something there: a key on an island
   * merged away since knows nothing. Two equally good fits decide nothing.
   * Unless the view fits in full, the position is unconfirmed, like a
   * terrain search's: what Room.Info teaches there is provisional until an
   * address confirms it.
   */
  private placeAtExit(
    hexes: readonly HexPos[],
    patch: Map<string, HexTerrainType>,
    art: ParsedHexArt,
    description: string,
    now: number
  ): SurveyResolution | null {
    let best: { pos: HexPos; known: number; differ: number } | null = null;
    let tie = false;
    for (const pos of hexes) {
      const { known, match } = this.score(pos.island, pos, patch);
      const differ = known - match;
      if (known === 0 || differ > (known >= 4 ? Math.floor(known / 4) : 0)) continue;
      if (best && samePos(best.pos, pos)) continue;
      if (!best || differ < best.differ || (differ === best.differ && known > best.known)) {
        best = { pos, known, differ };
        tie = false;
      } else if (differ === best.differ && known === best.known) {
        tie = true;
      }
    }
    if (!best || tie) return null;
    this.map.pos = { ...best.pos };
    this.lost = false;
    // As sure as a search's match only when the view fits in full, and
    // tells places apart (in country all of one terrain, any anchor fits,
    // and a wrong one would learn six addresses in the wrong place)
    this.unconfirmed =
      best.differ > 0 || best.known < RELOC_MIN_OVERLAP || !this.isDistinctive(patch);
    this.guessFits = 0;
    this.provisional.clear();
    this.queue = [];
    this.lastMove = null;
    this.lastView = null;
    this.waitingSince = null;
    const conflicts = this.paint(patch, art, description, now, best.differ === 0);
    return { kind: 'exited', pos: this.map.pos, moved: null, conflicts };
  }

  /**
   * While more than one island exists, check whether the current patch
   * uniquely matches somewhere on ANOTHER island; if so, the two regions
   * physically overlap — merge them (smaller into larger, so the main
   * map's coordinate frame stays stable). Works in both directions:
   * walking from a side region into the main map's territory, or sailing
   * from the main map into a side region's territory.
   */
  /** May the islands of `pos` and `target` be joined with `pos` on
   *  `target`, where the view `patch` matched (see MATCH_MIN_OVERLAP,
   *  MERGE_AGREE_PER_DIFFER and MATCH_SPARE_BITS)? */
  private mergeSupported(pos: HexPos, target: HexPos, patch: Map<string, HexTerrainType>): boolean {
    if (!this.matchTells(target, patch, false)) return false;
    // Walk the smaller island's cells, looking each up on the other
    const sizes = this.map.islandSizes();
    const flip = (sizes.get(pos.island) ?? 0) > (sizes.get(target.island) ?? 0);
    const [from, onto] = flip ? [target, pos] : [pos, target];
    const dq = onto.q - from.q;
    const dr = onto.r - from.r;
    let agree = 0;
    let differ = 0;
    let bits = 0;
    const bitsOf = new Map<HexTerrainType, number>();
    for (const cell of this.map.cellsOfIsland(from.island)) {
      if (cell.terrain === 'unknown') continue;
      const other = this.map.get(onto.island, cell.q + dq, cell.r + dr)?.terrain;
      if (!other || other === 'unknown') continue;
      if (other !== cell.terrain) {
        differ++;
        continue;
      }
      agree++;
      let b = bitsOf.get(other);
      if (b === undefined) bitsOf.set(other, (b = -Math.log2(this.map.terrainShare(other))));
      bits += b;
    }
    // Against every place the search for the match looked (findUniqueAnchor:
    // every island but the player's), not just the island it fell on: two
    // stray pieces matched after the whole map was searched
    const places = Math.max(
      sizes.get(target.island) ?? 1,
      this.map.knownCount - (sizes.get(pos.island) ?? 0)
    );
    if (bits < Math.log2(places) + MATCH_SPARE_BITS) return false;
    return differ <= Math.max(1, Math.floor(agree / MERGE_AGREE_PER_DIFFER));
  }

  private tryMergeProbe(
    patch: Map<string, HexTerrainType>,
    now: number
  ): { from: number; into: number } | undefined {
    const pos = this.map.pos;
    if (!pos) return undefined;
    const sizes = this.map.islandSizes();
    if (sizes.size < 2) return undefined;
    if (!this.isDistinctive(patch)) return undefined;

    const target = this.findUniqueAnchor(patch, pos.island);
    if (!target) return undefined;
    if (!this.mergeSupported(pos, target, patch)) return undefined;
    // Terrain alone is weak where the land looks alike: the game's ids on
    // either piece must not say they line up elsewhere (a wrong join cannot
    // be undone, and taught later visits the wrong place)
    if (!this.map.addressesAgree(pos.island, pos, target.island, target)) return undefined;

    // The current position (in our frame) and the matched anchor (in the
    // other frame) are the SAME physical hex — merge the smaller island
    // into the larger using that correspondence.
    const ourSize = sizes.get(pos.island) ?? 0;
    const theirSize = sizes.get(target.island) ?? 0;
    let from: number;
    let into: number;
    if (theirSize > ourSize) {
      from = pos.island;
      into = target.island;
      this.map.mergeIslands(from, { q: pos.q, r: pos.r }, into, { q: target.q, r: target.r });
      // mergeIslands translates this.map.pos into the target frame
    } else {
      from = target.island;
      into = pos.island;
      this.map.mergeIslands(from, { q: target.q, r: target.r }, into, { q: pos.q, r: pos.r });
    }
    void now;
    return { from, into };
  }

  // -------------------------------------------------------------------------
  // GMCP Room.Info
  // -------------------------------------------------------------------------

  /**
   * The game's Room.Info for the hex the player stands on (the hex of the
   * last survey: it comes after that survey's text). See the file header.
   */
  onRoomInfo(info: GmcpRoomInfo, now: number): RoomInfoResolution {
    // Any Room.Info (a town room's too) says the game is sending them
    this.roomInfoFlowing = true;
    this.waitingSince = null;
    if (!info.hex) return { kind: 'ignored', pos: this.map.pos, learned: 0 };
    // Indoors, the last room text was a town room's: a hex message now is
    // out of step with it (a dark step outside shows no survey, and the
    // town engine still owns the position), so it says nothing safe
    if (this.indoors) return { kind: 'ignored', pos: this.map.pos, learned: 0 };
    const vote = this.addressVote(info);

    // --- A survey waits to be placed ---
    const held = this.heldSurvey;
    if (held) {
      this.heldSurvey = null;
      const at = vote.majority ? vote.best : null;
      if (at && this.terrainFits(at, info)) {
        this.map.pos = at;
        this.lastMove = held.step;
        this.lastView = null;
        this.lost = false;
        this.unconfirmed = false;
        this.provisional.clear();
        // The view is painted only where it fits: a step the surveys never
        // showed between the survey and the message put its hexes one off
        const view = this.score(at.island, at, held.patch);
        const fits = view.known - view.match <= (view.known >= 6 ? 1 : 0);
        const conflicts = fits ? this.paint(held.patch, held.art, held.description, held.now) : 0;
        const survey: SurveyResolution = { kind: 'relocalized', pos: at, moved: null, conflicts };
        const learned = this.learn(info, now);
        return { kind: 'relocalized', pos: this.map.pos, learned, survey };
      }
      // No address known (or none that fits): search by terrain, as before.
      // A match there is unconfirmed: what is learned is provisional
      let survey = this.relocalize(held.patch, held.art, held.description, held.now, false);
      // A view too small to search (one hex), in country none of whose
      // addresses are known: a fresh island, as a wide view gets, which the
      // addresses learned on it join to the rest once the player reaches
      // known ground. Lost, nothing was painted or learned on any step
      // after, and with no address known, nothing could ever place it.
      if (survey.kind === 'lost' && vote.known === 0) {
        survey = this.startIsland(held.patch, held.art, held.description, held.now, false);
      }
      const placed = survey.kind === 'relocalized' || survey.kind === 'new-island';
      if (placed) this.lastMove = held.step;
      // (Moves sent after the survey: the message is for a hex further on)
      const learned =
        placed && this.queue.length === 0 && this.terrainFits(this.map.pos!, info)
          ? this.learn(info, now)
          : 0;
      return { kind: 'unplaced', pos: this.map.pos, learned, survey };
    }

    // --- Position unknown: place it by address ---
    const pos = this.map.pos;
    if (!pos || this.lost) {
      const at = vote.majority ? vote.best : null;
      if (!at || !this.terrainFits(at, info)) {
        return { kind: 'unplaced', pos: null, learned: 0 };
      }
      this.map.pos = at;
      this.lastMove = null;
      this.lastView = null;
      this.lost = false;
      this.unconfirmed = false;
      this.provisional.clear();
      const learned = this.learn(info, now);
      return { kind: 'relocalized', pos: this.map.pos, learned };
    }

    // --- Position known: confirm, correct, or learn ---
    if (vote.known === 0) {
      // None of the six addresses is known. The game's terrain contradicting
      // the position, or cells around it known by other addresses, says the
      // player is not here: nothing is learned (taken, good addresses were
      // overwritten by a far place's), and with plain proof the position is
      // dropped, so the next survey waits for the game to place it.
      const clashes = this.ringClashes(pos, info);
      if (!this.terrainFits(pos, info) || clashes > 0) {
        if (clashes >= 2 || (this.unconfirmed && !this.terrainFits(pos, info))) {
          if (this.unconfirmed) this.endGuess(true);
          this.lost = true;
          this.queue = [];
          this.lastMove = null;
        }
        return { kind: 'conflict', pos, learned: 0 };
      }
      // Moves still queued: the surveys have not caught up with them, or
      // they are out of step (a move that failed with a message not known
      // leaves every survey after it taking the move before its own, which
      // in country of one terrain always fits). Learned now, addresses for
      // country nobody knows yet would be one hex off for good, and pull a
      // right position onto them later. The next message with the queue
      // empty learns them.
      if (this.queue.length > 0) return { kind: 'deferred', pos, learned: 0 };
      const learned = this.learn(info, now);
      return { kind: this.unconfirmed ? 'unconfirmed' : 'learned', pos, learned };
    }
    if (!vote.majority || !vote.best) return { kind: 'conflict', pos, learned: 0 };
    const best = vote.best;
    if (samePos(best, pos)) {
      // What the unconfirmed stretch learned was right
      this.unconfirmed = false;
      this.provisional.clear();
      return { kind: 'confirmed', pos, learned: this.learn(info, now) };
    }
    // The addresses put the player somewhere else. Two or more of them
    // agreeing outvote the surveys, as does one when the position is a
    // terrain search's or the game's terrain fits there better. Never onto
    // a spot whose terrain contradicts the game's.
    const atBest = this.terrainCheck(best, info);
    const atPos = this.terrainCheck(pos, info);
    const better = atBest.known >= 3 && atBest.differ === 0 && atPos.differ > 0;
    // The last survey singled this hex out by terrain, with nothing since
    // that could have moved the player, and its view does not fit where the
    // addresses say: those addresses were learned one hex off (a step that
    // failed unseen in country of one terrain, before any address there was
    // known), and followed they would pull a right position onto them.
    // Forget them and learn the right ones here. (With moves queued, as when
    // walking fast, the player may be further on than the last survey, so
    // then the game's terrain must fit here too, and the addresses' spot
    // must not be on the way the queued moves lead.)
    const view = this.lastView;
    if (
      view?.verified &&
      !this.unconfirmed &&
      (this.queue.length === 0 || (atPos.differ === 0 && !this.queueReaches(pos, best))) &&
      samePos(view.at, pos) &&
      best.island === pos.island
    ) {
      const there = this.score(best.island, best, view.patch);
      if (there.known >= RELOC_MIN_OVERLAP && there.known - there.match >= 2) {
        for (const addr of vote.against(pos)) this.map.forgetAddr(addr);
        return { kind: 'repaired', pos, learned: this.learn(info, now) };
      }
    }
    if ((vote.count >= 2 || this.unconfirmed || better) && atBest.differ <= 1) {
      let merged: { from: number; into: number } | undefined;
      let stepped = false;
      if (best.island !== pos.island && !this.unconfirmed) {
        // A sound position on one island, its address on another: they are
        // one place. Sound means the game's terrain fits it. A step the
        // surveys never showed (a dark step) can have put the player on the
        // queued move's hex: when only that hex fits, the move is spent and
        // the islands join there. When both fit or neither does, the player
        // moves to the address and the islands stay apart (a join one hex
        // off cannot be undone; a later message joins them).
        const head = this.queue[0];
        const steppedPos = head ? applyDirectionPos(pos, head.dir) : null;
        const posFits = atPos.differ === 0;
        const stepFits = steppedPos !== null && this.terrainCheck(steppedPos, info).differ === 0;
        if (posFits && !stepFits) {
          merged = this.joinIslands(pos, best);
        } else if (stepFits && !posFits && head && steppedPos) {
          this.queue.shift();
          this.lastMove = head.dir;
          this.rebaseBacks();
          this.map.pos = steppedPos;
          stepped = true;
          merged = this.joinIslands(steppedPos, best);
        } else {
          // (The queued move is spent, as below: kept, the next survey took
          // it again, and the piece it walked on slipped a hex, to be joined
          // that far off by the next message)
          stepped = this.spendHead(pos, best);
          this.map.pos = best;
        }
      } else {
        // The queued move is spent either way. It took the player one hex
        // on (a dark step: no survey showed it), or, when the correction is
        // not that step, the surveys and the queue fell out of step by a
        // move (a failure whose message is not known, a survey whose text
        // was missed): every survey since took the move before its own,
        // and the head is a move already made. Kept, the next survey took
        // it again, one hex off after every correction in country of one
        // terrain.
        stepped = this.spendHead(pos, best);
        // A terrain search's wrong match: what was learned since moves with it
        if (this.unconfirmed) this.shiftProvisional(pos, best, now);
        this.map.pos = best;
      }
      this.unconfirmed = false;
      this.provisional.clear();
      this.lost = false;
      this.lastView = null;
      const learned = this.learn(info, now);
      return {
        kind: merged ? 'merged' : 'corrected',
        pos: this.map.pos,
        learned,
        ...(merged ? { merged } : {}),
        ...(stepped ? { stepped: true as const } : {}),
      };
    }
    // Plain terrain proof the other way: the game's terrain matches here in
    // full and contradicts the addresses' spot. Those addresses were learned
    // in the wrong place (a step that failed unseen in look-alike country):
    // forget them and learn the right ones here.
    if (!this.unconfirmed && atPos.known >= 4 && atPos.differ === 0 && atBest.differ >= 2) {
      for (const addr of vote.against(pos)) this.map.forgetAddr(addr);
      return { kind: 'repaired', pos, learned: this.learn(info, now) };
    }
    return { kind: 'conflict', pos, learned: 0 };
  }

  /**
   * The hex a Room.Info's known addresses agree on (a majority of them), or
   * null: for the replay tools, which must tell which survey an old log's
   * message belongs to. Changes nothing.
   */
  roomInfoPlace(info: GmcpRoomInfo): HexPos | null {
    if (!info.hex) return null;
    const vote = this.addressVote(info, true);
    return vote.majority ? vote.best : null;
  }

  /**
   * Where the known addresses put the player: each known neighbor address
   * implies the center hex. `best` is the most-voted spot, `majority` true
   * when more than half the known addresses agree on it (ties: none).
   * Provisional addresses count only with `withProvisional`.
   */
  private addressVote(
    info: GmcpRoomInfo,
    withProvisional = false
  ): {
    known: number;
    best: HexPos | null;
    count: number;
    majority: boolean;
    against: (pos: HexPos) => string[];
  } {
    const votes = new Map<string, { pos: HexPos; count: number; addrs: string[] }>();
    let known = 0;
    for (const dir of ROOM_INFO_HEX_DIRS) {
      const addr = info.neighbors[dir];
      if (!addr) continue;
      // A provisional address is no evidence for the guess it was learned at
      if (!withProvisional && this.provisional.has(addr)) continue;
      const cell = this.map.cellByAddr(addr);
      if (!cell) continue;
      known++;
      const o = getDirectionOffset(dir);
      const at: HexPos = { island: cell.island, q: cell.q - o.dq, r: cell.r - o.dr };
      const key = `${at.island}:${at.q},${at.r}`;
      const v = votes.get(key);
      if (v) {
        v.count++;
        v.addrs.push(addr);
      } else {
        votes.set(key, { pos: at, count: 1, addrs: [addr] });
      }
    }
    let best: { pos: HexPos; count: number } | null = null;
    let tie = false;
    for (const v of votes.values()) {
      if (!best || v.count > best.count) {
        best = v;
        tie = false;
      } else if (v.count === best.count) {
        tie = true;
      }
    }
    const count = best?.count ?? 0;
    return {
      known,
      best: tie ? null : (best?.pos ?? null),
      count,
      majority: !tie && count * 2 > known,
      against: (pos) => {
        const out: string[] = [];
        for (const v of votes.values()) if (!samePos(v.pos, pos)) out.push(...v.addrs);
        return out;
      },
    };
  }

  /**
   * How the game's terrain for the hex and its six neighbors compares with
   * the map around `at`: hexes the map knows, and how many of those differ.
   */
  private terrainCheck(at: HexPos, info: GmcpRoomInfo): { known: number; differ: number } {
    let known = 0;
    let differ = 0;
    const check = (q: number, r: number, terrain: HexTerrainType | null | undefined) => {
      if (!terrain) return;
      const cell = this.map.get(at.island, q, r);
      if (!cell || cell.terrain === 'unknown') return;
      known++;
      if (cell.terrain !== terrain) differ++;
    };
    check(at.q, at.r, info.terrain);
    for (const dir of ROOM_INFO_HEX_DIRS) {
      const n = applyDirection(at, dir);
      check(n.q, n.r, info.adjacent[dir]);
    }
    return { known, differ };
  }

  /** The map around `at` does not contradict the game's terrain (one
   *  difference is tolerated: a river overlay, a misread art character) */
  private terrainFits(at: HexPos, info: GmcpRoomInfo): boolean {
    return this.terrainCheck(at, info).differ <= 1;
  }

  /**
   * Learn the six neighbors' addresses around the position, and fill in
   * terrain the map does not have yet from the game's (the ring a one-hex
   * view cannot see). Survey art stays authoritative where it painted. An
   * address this island holds elsewhere moves here: the vote that put the
   * player here outweighed it.
   */
  private learn(info: GmcpRoomInfo, now: number): number {
    const pos = this.map.pos;
    if (!pos || this.lost) return 0;
    let learned = 0;
    const fill = (q: number, r: number, terrain: HexTerrainType | null | undefined) => {
      if (!terrain) return;
      const cell = this.map.get(pos.island, q, r);
      if (!cell || cell.terrain === 'unknown') this.map.paint(pos.island, q, r, terrain, now);
    };
    fill(pos.q, pos.r, info.terrain);
    for (const dir of ROOM_INFO_HEX_DIRS) {
      const n = applyDirection(pos, dir);
      fill(n.q, n.r, info.adjacent[dir]);
      const addr = info.neighbors[dir];
      if (!addr) continue;
      // An address another island holds stays there: it is that island's
      // evidence of being this place, for the merge its votes will carry
      // (taken, each step into its country would erase that evidence)
      const holder = this.map.cellByAddr(addr);
      if (holder && holder.island !== pos.island) continue;
      if (this.unconfirmed) {
        // On a guess: never over an address learned before
        if (holder && !this.provisional.has(addr)) continue;
        const cell = this.map.get(pos.island, n.q, n.r);
        if (cell?.addr && cell.addr !== addr && !this.provisional.has(cell.addr)) continue;
      }
      if (this.map.setAddr(pos.island, n.q, n.r, addr, now)) {
        learned++;
        if (this.unconfirmed) this.provisional.add(addr);
      }
    }
    return learned;
  }

  /**
   * The unconfirmed position `from` was a terrain search's wrong match, and
   * the player is really at `to`: every provisional address moves by the
   * same step (the moves since were tracked from the wrong start), except
   * onto a cell that already has an address of its own.
   */
  private shiftProvisional(from: HexPos, to: HexPos, now: number): void {
    const moves: [string, HexPos][] = [];
    for (const addr of this.provisional) {
      const cell = this.map.cellByAddr(addr);
      this.map.forgetAddr(addr);
      if (!cell || cell.island !== from.island) continue;
      moves.push([
        addr,
        { island: to.island, q: cell.q + to.q - from.q, r: cell.r + to.r - from.r },
      ]);
    }
    this.provisional.clear();
    for (const [addr, at] of moves) {
      if (this.map.get(at.island, at.q, at.r)?.addr) continue;
      this.map.setAddr(at.island, at.q, at.r, addr, now);
    }
  }

  /**
   * The player's hex `pos` and the address-placed `best` are one hex on two
   * islands: join them, the smaller island into the larger (the main map's
   * frame stays put). mergeIslands carries map.pos into the kept frame.
   */
  private joinIslands(pos: HexPos, best: HexPos): { from: number; into: number } {
    const sizes = this.map.islandSizes();
    const ours = sizes.get(pos.island) ?? 0;
    const theirs = sizes.get(best.island) ?? 0;
    if (theirs >= ours) {
      this.map.mergeIslands(pos.island, pos, best.island, best);
      return { from: pos.island, into: best.island };
    }
    this.map.mergeIslands(best.island, best, pos.island, pos);
    return { from: best.island, into: pos.island };
  }

  // -------------------------------------------------------------------------
  // Painting
  // -------------------------------------------------------------------------

  /**
   * Paint the patch at the current position. Returns the conflict count.
   * `confident` gates sticky data (landmarks, river marks) — terrain
   * painting self-heals, those don't.
   */
  private paint(
    patch: Map<string, HexTerrainType>,
    art: ParsedHexArt,
    description: string,
    now: number,
    confident = true
  ): number {
    const pos = this.map.pos;
    if (!pos) return 0;
    let conflicts = 0;

    for (const [rel, terrain] of patch) {
      if (terrain === 'unknown') continue;
      const comma = rel.indexOf(',');
      const dq = Number(rel.slice(0, comma));
      const dr = Number(rel.slice(comma + 1));
      if (this.map.paint(pos.island, pos.q + dq, pos.r + dr, terrain, now)) {
        conflicts++;
      }
    }

    // River marks are sticky (like landmarks) — only place them when the
    // position is confidently resolved, or a single off-by-one survey
    // stamps permanent rivers onto the wrong hexes.
    if (confident) {
      for (const rel of art.rivers) {
        const comma = rel.indexOf(',');
        const dq = Number(rel.slice(0, comma));
        const dr = Number(rel.slice(comma + 1));
        this.map.markRiver(pos.island, pos.q + dq, pos.r + dr);
      }

      // River/cliff edges from art — a heuristic PREVIEW for hexes not yet
      // visited (blue chars / x-c chars along borders and slopes). Never
      // touches visited cells: their edges are owned by their descriptions.
      for (const re of art.riverEdges) {
        this.map.markEdge('river', pos.island, pos.q + re.q, pos.r + re.r, re.dir, 'art');
      }
      for (const ce of art.cliffEdges) {
        this.map.markEdge('cliff', pos.island, pos.q + ce.q, pos.r + ce.r, ce.dir, 'art');
      }
      for (const be of art.bridgeEdges) {
        this.map.markEdge('bridge', pos.island, pos.q + be.q, pos.r + be.r, be.dir, 'art');
      }
    }

    this.map.markVisited(pos.island, pos.q, pos.r, description, now);

    // The description is GROUND TRUTH for the hex we're standing on: it
    // names every river and cliff side ("There is a swift river to the
    // southeast, and south."  "There is a cliff to the northwest.").
    // Replace whatever the art previews guessed — wrong art marks disappear
    // the moment the hex is actually visited.
    if (confident && description) {
      this.map.setVisitedEdges(
        'river',
        pos.island,
        pos.q,
        pos.r,
        parseRiverDirections(description)
      );
      this.map.setVisitedEdges(
        'cliff',
        pos.island,
        pos.q,
        pos.r,
        parseCliffDirections(description)
      );
      this.map.setVisitedEdges(
        'bridge',
        pos.island,
        pos.q,
        pos.r,
        parseBridgeDirections(description)
      );
    }

    if (confident) {
      for (const lm of art.landmarks) {
        if (lm.q === null || lm.r === null) continue;
        this.map.addLandmark(pos.island, pos.q + lm.q, pos.r + lm.r, lm.description, now);
      }
    }

    return conflicts;
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private expireQueue(now: number): void {
    while (this.queue.length > 0 && now - this.queue[0].at > QUEUE_MAX_AGE) {
      this.queue.shift();
    }
  }
}

function samePos(a: HexPos, b: HexPos): boolean {
  return a.island === b.island && a.q === b.q && a.r === b.r;
}

function applyDirectionPos(pos: HexPos, dir: Direction): HexPos {
  const n = applyDirection(pos, dir);
  return { island: pos.island, q: n.q, r: n.r };
}
