/**
 * Feeds a simulated script (script.ts) to the REAL town engine, the way the
 * live app wires it (useMapTracker.ts) and the replay harness does
 * (scripts/lib/townReplay.ts):
 *  - every command the client sent goes to TownLocalizer.trackCommand;
 *  - every server line goes to dispatchTownLine (transits, "What ?"...) and
 *    to a RoomParser, whose move failures go to onMoveFailed while the town
 *    engine is active (the hex parser's 'move-failed' wiring);
 *  - room text goes to onRoomBlock as the TownParser's block, with the hex
 *    the hex engine last placed the player on as the anchor;
 *  - a wilderness survey calls onWilderness, then noteOutdoorPosition with
 *    that hex (the hex engine itself is not simulated: a survey is placed
 *    or not, by the script's anchorKnown);
 *  - a login line calls onLogin, after an app restart on a store that went
 *    through serialize/deserialize and a fresh localizer (live: map file
 *    saved, loaded, new TownLocalizer);
 *  - Room.Info goes to onRoomInfo(parseRoomInfo(json)), only in the run with
 *    Room.Info on.
 *
 * Ground truth: which true room each map room stands for. Every block the
 * engine resolves is a vote: "map room M is true room T" for the block's
 * true room. A map room's label is the true room with the most votes (the
 * first one voted on a tie). When the engine folds or merges rooms, the
 * votes go with them; to see where they go without changing the engine,
 * the store's fuseRooms, mergeTowns and deleteRooms are wrapped on the
 * instance (observation only: the wrapper calls the real method with the
 * same arguments). mergeTowns does not say which room became which, so its
 * wrapper tags the moving rooms' notes for the length of the call (merges
 * copy notes into the rooms they keep, and nothing in a merge reads them)
 * and reads the tags back.
 *
 * Scored after every player action (a 'check' event in the town):
 *  right / wrong (the engine's room is labeled with another true room) /
 *  lost (no position: inactive, lost, or a room that does not exist).
 */
import { RoomParser } from '../../src/lib/roomParser';
import { TownLocalizer, type TownMove, type TownResolution } from '../../src/lib/townLocalizer';
import { TownMapStore, type Town, type TownPos, type TownRoom } from '../../src/lib/townMap';
import { parseRoomInfo } from '../../src/lib/gmcpRoom';
import { dispatchTownLine } from '../../src/lib/townLineEvents';
import { gridAudit } from '../lib/townReplay';
import type { Script, SimEvent } from './script';
import type { World } from './world';

const key = (townId: number, roomId: number) => `${townId}:${roomId}`;

/** Votes: which true rooms each map room's blocks came from */
class Provenance {
  private votes = new Map<string, Map<number, number>>();

  vote(pos: TownPos, truth: number): void {
    const k = key(pos.townId, pos.roomId);
    let v = this.votes.get(k);
    if (!v) this.votes.set(k, (v = new Map()));
    v.set(truth, (v.get(truth) ?? 0) + 1);
  }

  of(townId: number, roomId: number): Map<number, number> | undefined {
    return this.votes.get(key(townId, roomId));
  }

  /** The true room the map room stands for (most votes; the first on a tie) */
  label(townId: number, roomId: number): number | null {
    const v = this.votes.get(key(townId, roomId));
    if (!v) return null;
    let best: number | null = null;
    let most = 0;
    for (const [t, n] of v) {
      if (n > most) {
        best = t;
        most = n;
      }
    }
    return best;
  }

  /** Room `from` became room `to`: its votes go there */
  move(from: string, to: string): void {
    if (from === to) return;
    const v = this.votes.get(from);
    if (!v) return;
    this.votes.delete(from);
    let into = this.votes.get(to);
    if (!into) this.votes.set(to, (into = new Map()));
    for (const [t, n] of v) into.set(t, (into.get(t) ?? 0) + n);
  }

  /** The engine deleted the room (dropInvented, the map editor) */
  drop(k: string): void {
    this.votes.delete(k);
  }

  /** Votes on rooms the store no longer has: the wrappers missed a way rooms
   *  go (a harness bug, never an engine one). Removed once counted. */
  orphans(store: TownMapStore): number {
    let n = 0;
    for (const k of [...this.votes.keys()]) {
      const [t, r] = k.split(':').map(Number);
      if (!store.get(t)?.rooms.has(r)) {
        this.votes.delete(k);
        n++;
      }
    }
    return n;
  }

  /** Follow the engine's folds, merges and deletions on this store */
  attach(store: TownMapStore): void {
    const fuseRooms = store.fuseRooms.bind(store);
    store.fuseRooms = (town, dupId, keepId, opts) => {
      const plan = store.fusePlan(town, dupId, keepId, opts);
      const n = fuseRooms(town, dupId, keepId, opts);
      if (n > 0 && plan) {
        for (const [d, k] of plan) this.move(key(town.id, d), key(town.id, k));
      }
      return n;
    };
    const mergeTowns = store.mergeTowns.bind(store);
    store.mergeTowns = (from, fromRoomId, into, intoRoomId) => {
      const tag = (id: number) => `#sim-room-${id}#`;
      const tagRe = /^#sim-room-(\d+)#$/;
      const moving = store.componentOf(from, fromRoomId);
      for (const id of moving) {
        const r = from.rooms.get(id);
        if (r) r.notes = r.notes ? `${r.notes}\n${tag(id)}` : tag(id);
      }
      try {
        return mergeTowns(from, fromRoomId, into, intoRoomId);
      } finally {
        for (const town of new Set([from, into])) {
          for (const r of town.rooms.values()) {
            if (!r.notes.includes('#sim-room-')) continue;
            const kept: string[] = [];
            for (const line of r.notes.split('\n')) {
              const m = tagRe.exec(line);
              if (m) this.move(key(from.id, Number(m[1])), key(town.id, r.id));
              else kept.push(line);
            }
            r.notes = kept.join('\n');
          }
        }
      }
    };
    const deleteRooms = store.deleteRooms.bind(store);
    store.deleteRooms = (town, ids) => {
      const list = [...ids];
      for (const id of list) if (town.rooms.has(id)) this.drop(key(town.id, id));
      return deleteRooms(town, list);
    };
  }
}

/** What one Room.Info outcome did to the engine's position */
export interface KindTally {
  n: number;
  /** The engine was in the wrong room (or lost) before and in the right one after */
  fixed: number;
  /** Right before, wrong or lost after */
  broke: number;
  /** Wrong or lost before and after */
  stillWrong: number;
}

export interface Violation {
  step: number;
  what: string;
}

export interface RunResult {
  roomInfo: boolean;
  /** Player actions scored in a town */
  steps: number;
  right: number;
  wrong: number;
  lost: number;
  /** Map rooms, towns, and true rooms the player stood in */
  mapRooms: number;
  towns: number;
  trueRooms: number;
  /** Map rooms beyond the first labeled with the same true room */
  dup: number;
  /** Map rooms the engine used for two true rooms (see GLUE_*) */
  glued: number;
  /** Map links, and those the world does not have (wrong destination or no such exit) */
  links: number;
  badLinks: number;
  /** Map rooms with a number, those whose number is another room's, and old ones */
  numbered: number;
  numWrong: number;
  numStale: number;
  /** Room.Info outcomes by TownRoomInfoKind */
  kinds: Record<string, KindTally>;
  /** Room block outcomes by TownResolutionKind */
  blockKinds: Record<string, number>;
  folded: number;
  violations: Violation[];
  crash: Violation | null;
  /** Harness check: votes the wrappers lost track of (must stay 0) */
  orphanVotes: number;
  /** Steps scored wrong (for the trace) */
  wrongSteps: number[];
  /** Steps where a Room.Info put a right engine in the wrong room, by kind */
  brokeAt: { step: number; kind: string }[];
  /**
   * Links a Room.Info re-pointed (moveTo: "the exit that led into the wrong
   * room leads to the right one"), by what the world says of the link before
   * and after: fixed (wrong to right), broke (right to wrong), other (wrong
   * to wrong). `pending`: of the broken ones, how many while a move the
   * player sent after arriving was still unanswered (they may have walked on);
   * `walkedOn`: of those, how many moved the engine to exactly the room the
   * first unanswered move leads to from the room it had
   */
  relinks: { fixed: number; broke: number; other: number; pending: number; walkedOn: number };
  relinkBrokeAt: number[];
  /** Re-pointed links by outcome, whether a Room.Info had confirmed the
   *  room the link leaves on the visit the move left from, and whether a
   *  move was pending */
  relinkTable: Record<string, number>;
  /**
   * Wrong steps by the outcome of the last Room.Info since the engine went
   * wrong: 'none' (no message yet: a fresh error waiting for the beat, or a
   * room whose message never comes because it did not change), or its kind.
   * Wrong after 'confirmed' or 'stamped' means a number is on the wrong
   * room; after 'mismatch' or 'ambiguous' the engine was told and stayed
   */
  wrongAfter: Record<string, number>;
  /** Wrong stretches by the player action that started them (the check's
   *  action word: move, walk, unseen, recall, login...) */
  wrongStarts: Record<string, number>;
  /** Wrong stretches that began on an ordinary move or walk whose room text
   *  the client saw, by cause: the engine's first queued move was not the
   *  one the player made ("queue out of step"), it followed a link the
   *  world does not have (and whether a Room.Info had re-pointed that link),
   *  or another resolution (new room, loop closure, correlation) */
  wrongStartHow: Record<string, number>;
  /** Map rooms per true room with more than one (diagnosis) */
  dupDetail: string[];
  gluedDetail: string[];
  /** Duplicate copies (all but the most-sighted map room of a true room) by
   *  their number (none, the room's own, another room's, an old one), where
   *  they are relative to the main room, and how often the engine visited */
  dupKinds: Record<string, number>;
}

/** A result with nothing counted yet */
export function emptyResult(roomInfo: boolean): RunResult {
  return {
    roomInfo,
    steps: 0,
    right: 0,
    wrong: 0,
    lost: 0,
    mapRooms: 0,
    towns: 0,
    trueRooms: 0,
    dup: 0,
    glued: 0,
    links: 0,
    badLinks: 0,
    numbered: 0,
    numWrong: 0,
    numStale: 0,
    kinds: {},
    blockKinds: {},
    folded: 0,
    violations: [],
    crash: null,
    orphanVotes: 0,
    wrongSteps: [],
    brokeAt: [],
    relinks: { fixed: 0, broke: 0, other: 0, pending: 0, walkedOn: 0 },
    relinkBrokeAt: [],
    relinkTable: {},
    wrongAfter: {},
    wrongStarts: {},
    wrongStartHow: {},
    dupDetail: [],
    gluedDetail: [],
    dupKinds: {},
  };
}

/** A map room is glued when a second true room has at least this many votes... */
const GLUE_MIN_VOTES = 2;
/** ... and at least this share of the top one's */
const GLUE_MIN_SHARE = 0.25;

export interface RunOptions {
  roomInfo: boolean;
  /** Print events whose step falls in [from, to] */
  trace?: { from: number; to: number } | null;
  log?: (line: string) => void;
  /** Called after every event, to look at the engine's state (diagnosis
   *  scripts: the step is the next check's, `label` names map rooms) */
  inspect?: (
    ev: SimEvent,
    step: number,
    engine: {
      store: TownMapStore;
      loc: TownLocalizer;
      label: (townId: number, roomId: number) => number | null;
    }
  ) => void;
}

/** Run one script through a fresh engine */
export function runScript(world: World, script: Script, opts: RunOptions): RunResult {
  const log = opts.log ?? ((l: string) => console.log(l));
  const prov = new Provenance();
  let store = new TownMapStore();
  prov.attach(store);
  let loc = new TownLocalizer(store);
  const failures = new RoomParser((ev) => {
    // (useMapTracker: a move failure indoors pops the town queue)
    if (ev.type === 'move-failed' && loc.active) loc.onMoveFailed();
  });
  let anchor: string | null = null;
  /** Outcome of the last Room.Info since the engine went wrong ('none':
   *  none yet); null while the engine is right */
  let episode: string | null = null;
  /** The last room text the engine saw, for wrongStartHow: its first
   *  queued move, where the engine stood (its label) and where that move's
   *  link led, and how it was resolved */
  let lastBlock: {
    step: number;
    head: string | null;
    before: number | null;
    linkKey: string | null;
    linkTo: number | undefined;
    after: TownPos | null;
    kind: string;
  } | null = null;
  /** The true room at the last check */
  let prevTruth: number | null = null;
  /** The engine's visits: the map room ("town:room") and whether a
   *  Room.Info confirmed it during the visit (for relinkTable) */
  let visit: { key: string | null; settled: boolean } = { key: null, settled: false };
  let prevVisit: { key: string | null; settled: boolean } = { key: null, settled: false };
  const posKey = (p: TownPos | null) => (p ? `${p.townId}:${p.roomId}` : null);
  /** Room.Info messages that moved the engine off a map room ("town:room"),
   *  by the room it moved to: evidence the room is a copy */
  const movedOff = new Map<string, Map<string, number>>();
  /** Links Room.Info re-pointed ("town:room:cmd") */
  const repointed = new Set<string>();
  const res = emptyResult(opts.roomInfo);
  res.trueRooms = script.visited.size;
  const seen = new Set<string>();
  let step = 0;
  /** The time of the event being handled */
  let now = 0;
  const t0 = script.events[0]?.t ?? 0;

  const tracing = () => !!opts.trace && step >= opts.trace.from && step <= opts.trace.to;
  const trueName = (id: number | null) =>
    id === null ? 'outdoors' : `T${id} ${world.rooms[id].name}`;
  const mapName = (p: TownPos | null) => {
    if (!p) return 'none';
    const l = prov.label(p.townId, p.roomId);
    return `M${p.townId}.${p.roomId}=${l === null ? '?' : `T${l}`}`;
  };
  const trace = (t: number, text: string) => {
    if (tracing()) log(`[${((t - t0) / 1000).toFixed(3).padStart(9)}s] #${step} ${text}`);
  };

  /** The room the engine says the player is in, when it says one */
  const enginePos = (): TownPos | null => {
    if (!loc.active || loc.lost) return null;
    const p = store.pos;
    return p && store.room(p) ? p : null;
  };
  type Status = 'right' | 'wrong' | 'lost';
  const status = (truth: number): Status => {
    const p = enginePos();
    if (!p) return 'lost';
    return prov.label(p.townId, p.roomId) === truth ? 'right' : 'wrong';
  };

  const violate = (sig: string, what: string) => {
    if (seen.has(sig)) return;
    seen.add(sig);
    res.violations.push({ step, what });
    trace(now, `!! ${what}`);
  };

  /** Invariants after every engine call */
  const audit = (afterInfo: boolean) => {
    const p = store.pos;
    if (p && !store.room(p))
      violate(`pos:${p.townId}:${p.roomId}`, `position on missing room ${mapName(p)}`);
    const nums = new Map<string, string[]>();
    for (const town of store.towns.values()) {
      const inTown = new Map<string, number[]>();
      for (const r of town.rooms.values()) {
        for (const [dir, id] of Object.entries(r.links)) {
          if (id !== undefined && !town.rooms.has(id)) {
            violate(
              `link:${town.id}:${r.id}:${dir}:${id}`,
              `link ${town.id}.${r.id} ${dir} -> missing ${id}`
            );
          }
        }
        for (const [cmd, id] of Object.entries(r.namedLinks)) {
          if (!town.rooms.has(id)) {
            violate(
              `named:${town.id}:${r.id}:${cmd}:${id}`,
              `link ${town.id}.${r.id} '${cmd}' -> missing ${id}`
            );
          }
        }
        if (r.num) {
          const list = inTown.get(r.num) ?? [];
          list.push(r.id);
          inTown.set(r.num, list);
          const all = nums.get(r.num) ?? [];
          all.push(`${town.id}.${r.id}`);
          nums.set(r.num, all);
        }
      }
      if (afterInfo) {
        for (const [num, ids] of inTown) {
          if (ids.length > 1) {
            violate(
              `num:${town.id}:${num}:${ids.join(',')}`,
              `number ${num} on ${ids.length} rooms of town ${town.id}: ${ids.map((id) => mapName({ townId: town.id, roomId: id })).join(' ')}`
            );
          }
        }
      }
      const grid = gridAudit(town);
      if (grid.sharedCells > 0 || grid.gridErrors > 0) {
        violate(
          `grid:${town.id}:${grid.sharedCells}:${grid.gridErrors}`,
          `grid of town ${town.id}: ${grid.sharedCells} shared cells, ${grid.gridErrors} index errors`
        );
      }
    }
    if (afterInfo) {
      for (const [num, where] of nums) {
        const towns = new Set(where.map((w) => w.split('.')[0]));
        if (towns.size > 1)
          violate(
            `numx:${num}:${where.join(',')}`,
            `number ${num} in ${towns.size} towns: ${where.join(' ')}`
          );
      }
    }
    res.orphanVotes += prov.orphans(store);
  };

  const restart = () => {
    store = TownMapStore.deserialize(JSON.parse(JSON.stringify(store.serialize())));
    prov.attach(store);
    loc = new TownLocalizer(store);
  };

  const handle = (ev: SimEvent) => {
    switch (ev.kind) {
      case 'send': {
        const queued = loc.trackCommand(ev.cmd, ev.t);
        trace(ev.t, `send '${ev.cmd}'${queued ? '' : ' (not a town move)'}`);
        break;
      }
      case 'line': {
        dispatchTownLine(ev.text, loc, ev.t);
        failures.feedLine(ev.text);
        trace(ev.t, `line "${ev.text}"`);
        audit(false);
        break;
      }
      case 'block': {
        if (ev.missed) {
          trace(ev.t, `block ${trueName(ev.room)} MISSED by the client`);
          break;
        }
        const head = loc.pendingMoves[0];
        const headCmd = head ? moveCmd(head) : null;
        const p0 = enginePos();
        const r0 = p0 ? store.room(p0) : undefined;
        const r: TownResolution = loc.onRoomBlock(ev.block, anchor, ev.t);
        if (posKey(enginePos()) !== visit.key) {
          prevVisit = visit;
          visit = { key: posKey(enginePos()), settled: false };
        }
        lastBlock = {
          step,
          head: headCmd,
          before: p0 ? prov.label(p0.townId, p0.roomId) : null,
          linkKey: p0 && headCmd ? `${p0.townId}:${p0.roomId}:${headCmd}` : null,
          linkTo: r0 && headCmd ? linkOf(r0, headCmd) : undefined,
          after: r.pos,
          kind: r.kind,
        };
        res.blockKinds[r.kind] = (res.blockKinds[r.kind] ?? 0) + 1;
        if (r.pos && r.kind !== 'lost' && r.kind !== 'aboard') prov.vote(r.pos, ev.room);
        trace(
          ev.t,
          `block ${trueName(ev.room)} -> ${r.kind} ${mapName(r.pos)}${r.merged ? ` (merged ${r.merged.fused} into town ${r.merged.into})` : ''}`
        );
        audit(false);
        break;
      }
      case 'survey': {
        loc.onWilderness();
        anchor = ev.anchorKnown ? ev.hex : null;
        loc.noteOutdoorPosition(anchor);
        trace(ev.t, `survey ${ev.hex}${ev.anchorKnown ? '' : ' (hex engine lost)'}`);
        audit(false);
        break;
      }
      case 'info': {
        if (!opts.roomInfo) break;
        const info = parseRoomInfo(ev.json);
        if (!info) throw new Error(`Room.Info did not parse: ${ev.json}`);
        const before = ev.room === null ? null : status(ev.room);
        const linksBefore = snapshotLinks(store);
        const moves = loc.pendingMoves.filter((m) => m.kind !== 'look');
        const pending = moves.length > 0;
        const herePos = store.pos;
        const hereRoom = herePos ? store.room(herePos) : undefined;
        const r = loc.onRoomInfo(info);
        if (r.kind === 'moved' && herePos && store.pos && posKey(store.pos) !== posKey(herePos)) {
          const from = posKey(herePos)!;
          const m = movedOff.get(from) ?? new Map<string, number>();
          const to = posKey(store.pos)!;
          m.set(to, (m.get(to) ?? 0) + 1);
          movedOff.set(from, m);
        }
        if (episode !== null) episode = r.kind;
        if (!r.folded) {
          // (A fold moves links wholesale; only plain re-points are counted)
          const p = store.pos;
          const headTo = hereRoom && moves[0] ? linkOf(hereRoom, moveCmd(moves[0])) : undefined;
          const walkedOn = !!p && !!herePos && p.townId === herePos.townId && headTo === p.roomId;
          for (const change of changedLinks(store, linksBefore)) {
            repointed.add(change.key);
            const ok = (to: number) =>
              linkRight(world, prov, change.townId, change.roomId, change.cmd, to);
            const [wasRight, nowRight] = [ok(change.was), ok(change.now)];
            const settled =
              `${change.townId}:${change.roomId}` === prevVisit.key && prevVisit.settled;
            const outcome =
              !wasRight && nowRight
                ? 'fixed'
                : wasRight && !nowRight
                  ? 'broke'
                  : wasRight
                    ? 'right to right'
                    : 'wrong to wrong';
            const row = `${outcome}, departure ${settled ? 'confirmed' : 'unconfirmed'}, ${pending ? 'move pending' : 'none pending'}`;
            res.relinkTable[row] = (res.relinkTable[row] ?? 0) + 1;
            if (outcome === 'fixed') res.relinks.fixed++;
            else if (outcome === 'wrong to wrong') res.relinks.other++;
            else if (outcome === 'broke') {
              res.relinks.broke++;
              res.relinkBrokeAt.push(step);
              if (pending) res.relinks.pending++;
              if (walkedOn) res.relinks.walkedOn++;
              const queued = moves.map(moveCmd).join(',');
              const where = walkedOn ? ', the new room is where the first leads' : '';
              trace(
                ev.t,
                `!! Room.Info re-pointed a right link: ${change.townId}.${change.roomId} '${change.cmd}' ` +
                  `${change.was} -> ${change.now}${pending ? ` (moves pending: ${queued}${where})` : ''}`
              );
            }
          }
        }
        const settledKinds = ['confirmed', 'stamped', 'moved', 'fused', 'relocalized', 'refused'];
        if (settledKinds.includes(r.kind)) {
          const k = posKey(enginePos());
          if (k !== visit.key) visit = { key: k, settled: true };
          else visit.settled = true;
        }
        const tally = (res.kinds[r.kind] ??= { n: 0, fixed: 0, broke: 0, stillWrong: 0 });
        tally.n++;
        if (r.folded) res.folded += r.folded;
        let note = '';
        if (ev.room !== null && before !== null) {
          const after = status(ev.room);
          if (after === 'right') episode = null;
          if (before !== 'right' && after === 'right') tally.fixed++;
          else if (before === 'right' && after !== 'right') {
            tally.broke++;
            res.brokeAt.push({ step, kind: r.kind });
          } else if (after !== 'right') tally.stillWrong++;
          note = ` [${before} -> ${after}]`;
        }
        trace(
          ev.t,
          `info(${ev.why}) ${trueName(ev.room)} num=${info.num} -> ${r.kind} ${mapName(enginePos())}${r.folded ? ` folded ${r.folded}` : ''}${note}`
        );
        audit(true);
        break;
      }
      case 'login': {
        if (ev.restart) restart();
        loc.onLogin();
        visit = { key: null, settled: false };
        prevVisit = visit;
        trace(ev.t, `login${ev.restart ? ' (app restarted: map saved and loaded)' : ''}`);
        break;
      }
      case 'logout': {
        trace(
          ev.t,
          `logout${ev.reboot ? ` + reboot (${ev.reboot}: ${ev.renumbered} rooms renumbered)` : ''}`
        );
        break;
      }
      case 'check': {
        if (ev.truth !== null) {
          res.steps++;
          const s = status(ev.truth);
          res[s]++;
          if (s === 'right') episode = null;
          else if (episode === null) {
            episode = 'none';
            const what =
              ev.action.split(' ')[0] +
              (ev.action.includes('(room text missed)')
                ? ' missed'
                : ev.action.includes('(stopped')
                  ? ' stopped'
                  : '');
            res.wrongStarts[what] = (res.wrongStarts[what] ?? 0) + 1;
            if (what === 'move' || what === 'walk') {
              const cmd = ev.action.split(' ')[1];
              const b = lastBlock;
              let why: string;
              if (!b || b.step !== ev.step) why = 'no room text (a failed move)';
              else if (b.before === null || b.before !== prevTruth)
                why = 'engine already off before the text';
              else if (b.head !== cmd) why = 'queue out of step';
              else if (b.kind === 'expected' && b.after && b.after.roomId === b.linkTo) {
                why =
                  b.linkKey && repointed.has(b.linkKey)
                    ? 'followed a link Room.Info re-pointed'
                    : 'followed a wrong link';
              } else why = `other (${b.kind})`;
              res.wrongStartHow[why] = (res.wrongStartHow[why] ?? 0) + 1;
            }
          }
          if (s === 'wrong') {
            res.wrongSteps.push(ev.step);
            res.wrongAfter[episode!] = (res.wrongAfter[episode!] ?? 0) + 1;
          }
          prevTruth = ev.truth;
          trace(
            ev.t,
            `check ${ev.action}: player in ${trueName(ev.truth)}, engine ${mapName(enginePos())} ${s === 'right' ? 'ok' : s.toUpperCase()}`
          );
        } else trace(ev.t, `check ${ev.action}: outdoors`);
        step = ev.step + 1;
        break;
      }
    }
  };

  for (const ev of script.events) {
    now = ev.t;
    try {
      handle(ev);
      opts.inspect?.(ev, step, { store, loc, label: (t, r) => prov.label(t, r) });
    } catch (e) {
      const err = e as Error;
      res.crash = {
        step,
        what: `${err.message}\n${(err.stack ?? '').split('\n').slice(1, 6).join('\n')}`,
      };
      trace(ev.t, `CRASH ${err.message}`);
      break;
    }
  }

  finish(world, store, prov, res, movedOff);
  return res;
}

/** End-state measures: duplicates, glued rooms, wrong links, numbers */
function finish(
  world: World,
  store: TownMapStore,
  prov: Provenance,
  res: RunResult,
  movedOff: Map<string, Map<string, number>>
): void {
  const byTruth = new Map<number, { town: Town; room: TownRoom; votes: number }[]>();
  for (const town of store.towns.values()) {
    res.towns++;
    for (const r of town.rooms.values()) {
      res.mapRooms++;
      const label = prov.label(town.id, r.id);
      if (label === null) continue;
      const list = byTruth.get(label) ?? [];
      list.push({ town, room: r, votes: prov.of(town.id, r.id)!.get(label)! });
      byTruth.set(label, list);
      glue(town, r, label, prov, res);
      links(world, town, r, label, prov, res);
      if (r.num) {
        res.numbered++;
        const w = world.rooms[label];
        if (w.num !== r.num) {
          if (w.oldNums.includes(r.num)) res.numStale++;
          else res.numWrong++;
        }
      }
    }
  }
  for (const [t, list] of byTruth) {
    if (list.length < 2) continue;
    res.dup += list.length - 1;
    const w = world.rooms[t];
    const numOf = (r: TownRoom) =>
      !r.num
        ? 'no number'
        : r.num === w.num
          ? 'own number'
          : w.oldNums.includes(r.num)
            ? 'old number'
            : "another room's number";
    list.sort((a, b) => b.votes - a.votes);
    const [main, ...copies] = list;
    for (const c of copies) {
      const where =
        c.town !== main.town
          ? 'other town'
          : store.componentOf(c.town, c.room.id).has(main.room.id)
            ? 'linked to the main copy'
            : 'same town, unlinked part';
      const visits =
        c.room.visits <= 1 ? '1 visit' : c.room.visits <= 3 ? '2-3 visits' : '4+ visits';
      const off = movedOff.get(`${c.town.id}:${c.room.id}`);
      const toMain = off?.get(`${main.town.id}:${main.room.id}`) ?? 0;
      const evidence = !off
        ? 'never moved off by Room.Info'
        : toMain >= 2
          ? 'moved off to the main copy 2+ times'
          : toMain === 1
            ? 'moved off to the main copy once'
            : 'moved off elsewhere';
      const k = `${numOf(c.room)}, ${where}, ${visits}, ${evidence}`;
      res.dupKinds[k] = (res.dupKinds[k] ?? 0) + 1;
    }
    const show = (x: { town: Town; room: TownRoom; votes: number }) =>
      `${x.town.id}.${x.room.id}(${numOf(x.room)}, ${x.votes} sightings, ${x.room.visits} visits)`;
    res.dupDetail.push(`T${t} ${w.name}: ${list.map(show).join(' ')}`);
  }
}

function glue(town: Town, r: TownRoom, label: number, prov: Provenance, res: RunResult): void {
  const v = prov.of(town.id, r.id)!;
  const top = v.get(label)!;
  const others = [...v].filter(
    ([t, n]) => t !== label && n >= GLUE_MIN_VOTES && n >= top * GLUE_MIN_SHARE
  );
  if (others.length === 0) return;
  res.glued++;
  res.gluedDetail.push(
    `${town.id}.${r.id} ${r.name}: T${label} x${top}, ${others.map(([t, n]) => `T${t} x${n}`).join(', ')}`
  );
}

function links(
  world: World,
  town: Town,
  r: TownRoom,
  label: number,
  prov: Provenance,
  res: RunResult
): void {
  const w = world.rooms[label];
  const check = (cmd: string, id: number) => {
    res.links++;
    const dest = prov.label(town.id, id);
    const exit = w.exits.find((e) => e.cmd === cmd);
    if (!exit || exit.to !== dest) res.badLinks++;
  };
  for (const [dir, id] of Object.entries(r.links)) if (id !== undefined) check(dir, id);
  for (const [cmd, id] of Object.entries(r.namedLinks)) check(cmd, id);
}

/** A room's link for a command word: a direction or an exit word */
function linkOf(room: TownRoom, cmd: string): number | undefined {
  return (room.links as Record<string, number | undefined>)[cmd] ?? room.namedLinks[cmd];
}

/** Links whose destination changed since the snapshot (still on a room that exists) */
function changedLinks(
  store: TownMapStore,
  before: Map<string, number>
): { key: string; townId: number; roomId: number; cmd: string; was: number; now: number }[] {
  const out = [];
  for (const [key, was] of before) {
    const [t, r, cmd] = key.split(':');
    const room = store.get(Number(t))?.rooms.get(Number(r));
    const now = room ? linkOf(room, cmd) : undefined;
    if (now === undefined || now === was) continue;
    out.push({ key, townId: Number(t), roomId: Number(r), cmd, was, now });
  }
  return out;
}

/** Every link of every room: "town:room:cmd" -> destination room id */
function snapshotLinks(store: TownMapStore): Map<string, number> {
  const out = new Map<string, number>();
  for (const town of store.towns.values()) {
    for (const r of town.rooms.values()) {
      for (const [dir, id] of Object.entries(r.links)) {
        if (id !== undefined) out.set(`${town.id}:${r.id}:${dir}`, id);
      }
      for (const [cmd, id] of Object.entries(r.namedLinks))
        out.set(`${town.id}:${r.id}:${cmd}`, id);
    }
  }
  return out;
}

/** Does the world's exit `cmd` of the map room's true room lead to the true room of `to`? */
function linkRight(
  world: World,
  prov: Provenance,
  townId: number,
  roomId: number,
  cmd: string,
  to: number
): boolean {
  const from = prov.label(townId, roomId);
  const dest = prov.label(townId, to);
  if (from === null || dest === null) return false;
  return world.rooms[from].exits.some((e) => e.cmd === cmd && e.to === dest);
}

/** A queued move as the command word the engine tracked */
function moveCmd(m: TownMove): string {
  return m.kind === 'dir' ? m.dir : m.kind === 'named' ? m.cmd : 'look';
}
