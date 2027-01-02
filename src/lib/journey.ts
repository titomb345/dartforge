/**
 * Journeys — trips between the world map and the town maps with one click:
 * out of the town the player is in, over the hexes, into another town and on
 * to a room there, or to a hex from inside a town.
 *
 * planJourney works out the next leg from where the player stands now, and
 * the executor does that leg and plans again, so every leg starts from what
 * the map says then, not from what it said at the click. The walks inside a
 * town and over the hexes are the click-to-walk executors' (townWalk.ts,
 * hexWalk.ts), with their rules; only the steps between a room and a hex
 * (townDoorways.ts) are made here. A trip stops at anything it did not
 * expect, and clicking again goes on from there. The one thing it carries on
 * after is a correction of the map (the game's room numbers and hex ids do
 * that at any time): the route is planned again, a few times at most.
 *
 * A character that can light the Star Knights' portals (portals.ts) also
 * goes through those the map knows both ends of, where that is shorter. A
 * portal that stays dead sends the trip on foot from there.
 *
 * A plain class like the walks, so it can be tested without React
 * (scripts/town-tests/test-journey.ts); useMapTracker owns one.
 */

import { buildDoorSequence, doorCommandNoun } from './doorSequence';
import {
  cellKey,
  crossable,
  type HexMapStore,
  type HexPos,
  type HexReach,
  type HexRoute,
} from './hexMap';
import type { HexWalkExecutor } from './hexWalk';
import type { Direction } from './hexUtils';
import { portalCommands, type PortalLink } from './portals';
import { realTimers, type Timers } from './timers';
import { townDoorways, type Doorway } from './townDoorways';
import type { TownLineEvent } from './townLineEvents';
import { classifyTownCommand, type TownResolution } from './townLocalizer';
import type { Town, TownMapStore, TownPos } from './townMap';
import { TOWN_DIR_ALIASES } from './townParser';
import { STILL_MOVING_MS, type TownWalkExecutor } from './townWalk';
import { WALK_STEP_TIMEOUT } from './walkPacing';

export type JourneyTarget =
  | { kind: 'room'; townId: number; roomId: number }
  | { kind: 'hex'; hex: HexPos };

/** Where the player stands, when the map knows */
export type JourneyPlace = { kind: 'room'; pos: TownPos } | { kind: 'hex'; hex: HexPos };

export type JourneyLeg =
  | { kind: 'arrived' }
  /** Walk to a room of the town the player is in */
  | { kind: 'rooms'; roomId: number }
  /** From this room out to the world map */
  | { kind: 'leave'; cmd: string }
  | { kind: 'hexes'; path: Direction[]; to: HexPos }
  /** From this hex into a town, the target's or one with a portal on the way
   *  (commands to try) */
  | { kind: 'enter'; townId: number; cmds: string[] }
  /** Through a portal of this room */
  | { kind: 'portal'; dir: string | null };

export interface JourneyPlan {
  leg: JourneyLeg;
  /** What is left of the trip */
  rooms: number;
  hexes: number;
  /** Hexes that cost concentration */
  rough: number;
  portals: number;
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

/** A way out that ends in the water (a boat shed's) is none on foot */
function dry(door: Doorway, hexes: HexMapStore): boolean {
  const cell = hexes.get(door.hex.island, door.hex.q, door.hex.r);
  return !cell || crossable(cell);
}

/** The next leg on foot (see planJourney) */
function planOnFoot(
  from: JourneyPlace,
  target: JourneyTarget,
  towns: TownMapStore,
  hexes: HexMapStore
): JourneyPlan | { error: string } {
  const goal = target.kind === 'room' ? towns.get(target.townId) : undefined;
  if (target.kind === 'room' && !goal?.rooms.has(target.roomId)) {
    return { error: 'That room is no longer on the map.' };
  }
  const here = from.kind === 'room' ? towns.get(from.pos.townId) : undefined;
  if (from.kind === 'room' && !here) return { error: 'Cannot travel: room unknown.' };

  // Inside the target's town already, with a way through it
  if (from.kind === 'room' && target.kind === 'room' && here === goal) {
    const route = towns.findPath(here!, from.pos.roomId, target.roomId);
    if (route) {
      const leg: JourneyLeg =
        route.length === 0 ? { kind: 'arrived' } : { kind: 'rooms', roomId: target.roomId };
      return { leg, rooms: route.length, hexes: 0, rough: 0, portals: 0 };
    }
  }

  // The hexes the trip over the world map can start from and end at, with
  // the rooms walked before and after
  interface End {
    hex: HexPos;
    rooms: number;
    door?: Doorway;
  }
  const ends = (town: Town, rooms: (d: Doorway) => number | undefined): End[] =>
    townDoorways(town, towns, hexes).flatMap((door) => {
      const n = rooms(door);
      return n === undefined ? [] : [{ hex: door.hex, rooms: n, door }];
    });
  const starts: End[] =
    from.kind === 'hex'
      ? [{ hex: from.hex, rooms: 0 }]
      : ends(here!, (d) =>
          d.out === null || !dry(d, hexes)
            ? undefined
            : towns.findPath(here!, from.pos.roomId, d.roomId)?.length
        );
  if (starts.length === 0) {
    return {
      error: `The map doesn't know the way out of ${here!.name}. Walk out once and it will.`,
    };
  }
  const goals: End[] =
    target.kind === 'hex'
      ? [{ hex: target.hex, rooms: 0 }]
      : ends(goal!, (d) =>
          d.enter.length === 0 ? undefined : towns.findPath(goal!, d.roomId, target.roomId)?.length
        );
  if (goals.length === 0) {
    const known = townDoorways(goal!, towns, hexes).some((d) => d.enter.length > 0);
    return {
      error: known
        ? `No known route to that room from the way into ${goal!.name}.`
        : `The map doesn't know the way into ${goal!.name}. Walk in once and it will.`,
    };
  }

  let best: { start: End; goal: End; route: HexRoute; cost: number } | null = null;
  for (const start of starts) {
    for (const end of goals) {
      const route = hexes.findRoute(start.hex, end.hex);
      if (!route) continue;
      const cost = route.cost + start.rooms + end.rooms;
      if (!best || cost < best.cost) best = { start, goal: end, route, cost };
    }
  }
  if (!best) return { error: 'No known way there over land.' };

  const { start, goal: end, route } = best;
  let leg: JourneyLeg;
  if (from.kind === 'room') {
    const door = start.door!;
    leg =
      from.pos.roomId === door.roomId
        ? { kind: 'leave', cmd: door.out! }
        : { kind: 'rooms', roomId: door.roomId };
  } else if (route.dirs.length > 0) {
    leg = { kind: 'hexes', path: route.dirs, to: end.hex };
  } else {
    leg =
      end.door && goal
        ? { kind: 'enter', townId: goal.id, cmds: end.door.enter }
        : { kind: 'arrived' };
  }
  return {
    leg,
    rooms: start.rooms + end.rooms,
    hexes: route.dirs.length,
    rough: route.rough,
    portals: 0,
  };
}

/**
 * The next leg from `from` to `target`, or why there is none. `portals` are
 * those the character can take (none: on foot).
 */
export function planJourney(
  from: JourneyPlace,
  target: JourneyTarget,
  towns: TownMapStore,
  hexes: HexMapStore,
  portals: readonly PortalLink[] = []
): JourneyPlan | { error: string } {
  const foot = planOnFoot(from, target, towns, hexes);
  if (portals.length === 0) return foot;
  const best = nearest(reachAll(from, towns, hexes, portals), (r) =>
    target.kind === 'hex'
      ? hexCosts(r.hexes.get(cellKey(target.hex.island, target.hex.q, target.hex.r)))
      : r.rooms.get(target.townId)?.get(target.roomId)
  );
  if (!best?.first) return foot;
  const { first, rooms, hexes: n, rough, portals: through } = best;
  const totals = { rooms, hexes: n, rough, portals: through };
  if (
    from.kind === 'room' &&
    from.pos.townId === first.from.townId &&
    from.pos.roomId === first.from.roomId
  ) {
    return { leg: { kind: 'portal', dir: first.dir }, ...totals };
  }
  const there = planOnFoot(from, { kind: 'room', ...first.from }, towns, hexes);
  return 'error' in there ? foot : { leg: there.leg, ...totals };
}

/** What a trip to a room takes */
export interface TravelDistance {
  rooms: number;
  hexes: number;
  /** Hexes that cost concentration */
  rough: number;
  portals: number;
}

/** A distance with what planning weighs it at */
interface Costed extends TravelDistance {
  cost: number;
}

/** What can be reached on foot from one place */
interface FootReach {
  rooms: Map<number, Map<number, Costed>>;
  hexes: Map<string, HexReach>;
}

/** ... and from the far side of a portal, or (`first` null) from the start.
 *  The distance is the one to there. */
interface Stop extends Costed {
  /** The first portal on the way */
  first: PortalLink | null;
  reach: FootReach;
}

/** A portal, weighed in rooms walked */
const PORTAL_COST = 2;

const hexCosts = (at: HexReach | undefined): Costed | undefined =>
  at && { cost: at.cost, rooms: at.first, hexes: at.steps, rough: at.rough, portals: 0 };

/** The start, and the far side of every portal in reach, each the shortest
 *  way (Dijkstra over the portals, on foot in between) */
function reachAll(
  from: JourneyPlace,
  towns: TownMapStore,
  hexes: HexMapStore,
  portals: readonly PortalLink[]
): Stop[] {
  const zero = { cost: 0, rooms: 0, hexes: 0, rough: 0, portals: 0 };
  const stops: Stop[] = [{ ...zero, first: null, reach: reachOnFoot(from, towns, hexes) }];
  const key = (p: TownPos) => `${p.townId}:${p.roomId}`;
  const open = new Map<string, Omit<Stop, 'reach'> & { at: TownPos }>();
  const done = new Set<string>();
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    for (const link of portals) {
      const way = stop.reach.rooms.get(link.from.townId)?.get(link.from.roomId);
      const to = key(link.to);
      if (!way || done.has(to)) continue;
      const cost = stop.cost + way.cost + PORTAL_COST;
      if ((open.get(to)?.cost ?? Infinity) <= cost) continue;
      open.set(to, {
        cost,
        rooms: stop.rooms + way.rooms,
        hexes: stop.hexes + way.hexes,
        rough: stop.rough + way.rough,
        portals: stop.portals + 1,
        first: stop.first ?? link,
        at: link.to,
      });
    }
    let next: string | null = null;
    for (const [k, s] of open) if (next === null || s.cost < open.get(next)!.cost) next = k;
    if (next === null) break;
    const { at, ...way } = open.get(next)!;
    open.delete(next);
    done.add(next);
    stops.push({ ...way, reach: reachOnFoot({ kind: 'room', pos: at }, towns, hexes) });
  }
  return stops;
}

/** The shortest way to a place `find` looks up in what each stop reaches */
function nearest(
  stops: readonly Stop[],
  find: (reach: FootReach) => Costed | undefined
): (Costed & { first: PortalLink | null }) | null {
  let best: (Costed & { first: PortalLink | null }) | null = null;
  for (const stop of stops) {
    const way = find(stop.reach);
    if (!way || (best && best.cost <= stop.cost + way.cost)) continue;
    best = {
      cost: stop.cost + way.cost,
      rooms: stop.rooms + way.rooms,
      hexes: stop.hexes + way.hexes,
      rough: stop.rough + way.rough,
      portals: stop.portals,
      first: stop.first,
    };
  }
  return best;
}

/**
 * How far every room of the map is from where the player stands, as
 * planJourney would go there: town id -> room id -> distance (rooms it finds
 * no way to are left out). One pass over the hexes and the rooms, for lists
 * of many places (roomSearch.ts), and one more for each portal in reach.
 */
export function travelDistances(
  from: JourneyPlace,
  towns: TownMapStore,
  hexes: HexMapStore,
  portals: readonly PortalLink[] = []
): Map<number, Map<number, TravelDistance>> {
  const stops = reachAll(from, towns, hexes, portals);
  const out = new Map<number, Map<number, TravelDistance>>();
  for (const town of towns.towns.values()) {
    const rooms = new Map<number, TravelDistance>();
    for (const id of town.rooms.keys()) {
      const best = nearest(stops, (r) => r.rooms.get(town.id)?.get(id));
      if (!best) continue;
      const { rooms: n, hexes: h, rough, portals: p } = best;
      rooms.set(id, { rooms: n, hexes: h, rough, portals: p });
    }
    out.set(town.id, rooms);
  }
  return out;
}

function reachOnFoot(from: JourneyPlace, towns: TownMapStore, hexes: HexMapStore): FootReach {
  const here = from.kind === 'room' ? towns.get(from.pos.townId) : undefined;
  const inside =
    here && from.kind === 'room'
      ? towns.walkDistances(here, from.pos.roomId)
      : new Map<number, number>();
  const starts: { hex: HexPos; cost: number }[] = [];
  if (from.kind === 'hex') starts.push({ hex: from.hex, cost: 0 });
  else if (here) {
    for (const door of townDoorways(here, towns, hexes)) {
      const rooms = inside.get(door.roomId);
      if (door.out !== null && rooms !== undefined && dry(door, hexes))
        starts.push({ hex: door.hex, cost: rooms });
    }
  }
  const reach = hexes.reachFrom(starts);

  const out = new Map<number, Map<number, Costed>>();
  for (const town of towns.towns.values()) {
    const best = new Map<number, Costed>();
    for (const door of townDoorways(town, towns, hexes)) {
      const at = reach.get(cellKey(door.hex.island, door.hex.q, door.hex.r));
      if (!at || door.enter.length === 0) continue;
      for (const [roomId, n] of towns.walkDistances(town, door.roomId)) {
        const cost = at.cost + n;
        if ((best.get(roomId)?.cost ?? Infinity) <= cost) continue;
        best.set(roomId, {
          cost,
          rooms: at.first + n,
          hexes: at.steps,
          rough: at.rough,
          portals: 0,
        });
      }
    }
    // Inside this town already: on foot wherever that goes
    if (town === here) {
      for (const [id, n] of inside) {
        best.set(id, { cost: n, rooms: n, hexes: 0, rough: 0, portals: 0 });
      }
    }
    out.set(town.id, best);
  }
  return { rooms: out, hexes: reach };
}

/** "2 portals, 32 hexes (7 rough), 21 rooms" ('' for no distance) */
export function describeDistance({ portals, hexes, rough, rooms }: TravelDistance): string {
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts: string[] = [];
  if (portals > 0) parts.push(count(portals, 'portal', 'portals'));
  if (hexes > 0) {
    parts.push(count(hexes, 'hex', 'hexes') + (rough > 0 ? ` (${rough} rough)` : ''));
  }
  if (rooms > 0) parts.push(count(rooms, 'room', 'rooms'));
  return parts.join(', ');
}

// ---------------------------------------------------------------------------
// Executor
// ---------------------------------------------------------------------------

/** How long a trip waits for the map to know where the player is after a
 *  step outdoors (Room.Info comes every 4 seconds) */
const PLACE_WAIT_MS = 12_000;
/** How often it looks again while it waits */
const LOOK_AGAIN_MS = 300;
/** Pause before planning again after a map correction: the walk's last
 *  moves land first */
const REPLAN_MS = 1_500;
const MAX_REPLANS = 5;
/** Doorways and portals one trip may pass (out of one town, through two
 *  portals, out and into another; the rest is room for a detour): more
 *  means it goes in circles */
const MAX_CROSSINGS = 10;

/** Walk endings a trip plans again after (see TownWalkExecutor.cancel) */
const REPLAN_AFTER: ReadonlySet<string> = new Set(['map corrected', 'map changed']);

export interface JourneyDeps {
  towns(): TownMapStore;
  hexes(): HexMapStore;
  /** Where the player is: null when the map doesn't know (or not yet) */
  place(): JourneyPlace | null;
  /** When the oldest move still unanswered was sent (null: none) */
  oldestMove(): number | null;
  townWalk(): TownWalkExecutor;
  hexWalk(): HexWalkExecutor;
  send(cmd: string): Promise<void>;
  sendsHeld(): boolean;
  doorKeys(): number;
  /** The portals this character can take (absent: none) */
  portals?(): readonly PortalLink[];
  echo(message: string): void;
  /** The trip started, moved on or ended */
  changed(): void;
  /** The trip ended before its goal, for a reason */
  stopped?(reason: string): void;
  now?(): number;
  timers?: Timers;
}

/** The trip under way, for the map panel */
export interface Trip {
  label: string;
  target: JourneyTarget;
  /** Rooms and hexes still to go */
  left: number;
}

interface Journey {
  target: JourneyTarget;
  label: string;
  /** Rooms and hexes after the leg under way */
  rest: number;
  /** The step between a room and a hex, or through a portal, under way
   *  (`through`: the portal took the player, the room is still to come) */
  crossing: {
    kind: 'leave' | 'enter' | 'portal';
    cmds: string[];
    next: number;
    through?: boolean;
    /** The town an 'enter' goes into */
    townId?: number;
  } | null;
  /** A portal stayed dead: no more of them on this trip */
  onFoot: boolean;
  /** Tell the player what the trip takes when it is planned next */
  announce: boolean;
  crossings: number;
  replans: number;
  /** Waiting for the player's position since */
  waitingSince: number | null;
}

export class JourneyExecutor {
  private journey: Journey | null = null;
  /** The trip's own command is going out (it is not the player's) */
  private sending = false;
  private crossWhenSent = false;
  private timer: unknown = null;
  private readonly timers: Timers;

  constructor(private readonly deps: JourneyDeps) {
    this.timers = deps.timers ?? realTimers;
  }

  /** The trip under way (null: none) */
  get trip(): Trip | null {
    const j = this.journey;
    if (!j) return null;
    const { label, target, rest } = j;
    return { label, target, left: rest + this.legLeft() };
  }

  /** Steps left of the walk under way */
  private legLeft(): number {
    const rooms = this.deps.townWalk().progress?.remaining ?? 0;
    return rooms || (this.deps.hexWalk().progress?.remaining.length ?? 0);
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /** Set out for `target`. False (with a message) when there is no way. */
  start(target: JourneyTarget, label: string): boolean {
    const from = this.deps.place();
    if (!from) {
      this.deps.echo("[Map] The map doesn't know where you are. Type 'look' and try again.");
      return false;
    }
    const plan = planJourney(
      from,
      target,
      this.deps.towns(),
      this.deps.hexes(),
      this.deps.portals?.()
    );
    if ('error' in plan) {
      this.deps.echo(`[Map] ${plan.error}`);
      return false;
    }
    if (plan.leg.kind === 'arrived') {
      this.deps.echo('[Map] You are already there.');
      return false;
    }
    this.cancel();
    this.deps.townWalk().cancel();
    this.deps.hexWalk().cancel();
    this.journey = {
      target,
      label,
      rest: plan.rooms + plan.hexes,
      crossing: null,
      onFoot: false,
      announce: false,
      crossings: 0,
      replans: 0,
      waitingSince: null,
    };
    const takes = describeDistance(plan);
    this.deps.echo(
      `[Map] Traveling to ${label}${takes ? `: ${takes}` : ''}. Move yourself to stop.`
    );
    this.deps.changed();
    this.step();
    return true;
  }

  /** End the trip (with a reason: tell the player) */
  cancel(reason?: string): void {
    if (!this.journey) return;
    this.journey = null;
    this.clearTimer();
    this.deps.townWalk().cancel();
    this.deps.hexWalk().cancel();
    if (reason) {
      this.deps.echo(`[Map] Trip stopped: ${reason}`);
      this.deps.stopped?.(reason);
    }
    this.deps.changed();
  }

  // -------------------------------------------------------------------------
  // What happened
  // -------------------------------------------------------------------------

  /** An outgoing command: a move the trip did not send is the player taking
   *  over (during a walk, that is the walk's to say) */
  onCommand(command: string): void {
    if (!this.journey || this.sending || this.walking()) return;
    const move = classifyTownCommand(command.trim().toLowerCase(), this.now());
    if (move && move.kind !== 'look') this.cancel('manual movement');
  }

  /** A view of the world map, or its place on the map, came in */
  onOutdoors(): void {
    const j = this.journey;
    if (!j || this.walking()) return;
    // (Before going in: someone typed "survey")
    if (j.crossing?.kind === 'enter') return;
    j.crossing = null;
    this.step();
  }

  /**
   * A room resolved. Call it before the town walk's onResolution, and skip
   * that one when this returns true: the room was a doorway's far side, and
   * the walk that may have started from it has not taken a step.
   */
  onRoom(res: TownResolution): boolean {
    const j = this.journey;
    if (!j || this.walking()) return false;
    this.roomWhileCrossing(j, res);
    return true;
  }

  private roomWhileCrossing(j: Journey, res: TownResolution): void {
    if (res.merged && j.target.kind === 'room' && res.merged.from === j.target.townId) {
      this.cancel('map changed');
      return;
    }
    if (!j.crossing) return;
    if (j.crossing.kind === 'portal') {
      if (!j.crossing.through) {
        if (res.kind !== 'stationary') this.cancel('manual movement');
      } else if (!res.pos || res.kind === 'lost') {
        this.cancel('position lost');
      } else {
        // Wherever it led: on from there
        j.crossing = null;
        this.step();
      }
      return;
    }
    if (j.crossing.kind === 'leave') {
      if (res.kind !== 'stationary') this.cancel('that was not the way out');
      return;
    }
    if (!res.pos || res.kind === 'lost') {
      this.cancel('position lost');
    } else if (
      res.pos.townId !== j.crossing.townId &&
      // (The town was folded into another as the player came in)
      !(res.merged?.from === j.crossing.townId && res.merged?.into === res.pos.townId)
    ) {
      this.cancel('that led somewhere else');
    } else {
      j.crossing = null;
      this.step();
    }
  }

  /** Lines the town engine read. Call it before the town walk's: a dark
   *  step that ends the walk's leg is no news of the doorway after it. */
  onLineEvents(events: readonly TownLineEvent[]): void {
    for (const e of events) {
      const j = this.journey;
      if (!j) return;
      if (e.kind === 'portal' && j.crossing?.kind === 'portal') {
        j.crossing.through = true;
      } else if (e.kind === 'portal-shut') {
        this.onPortalShut();
      } else if (e.kind === 'portal' || e.kind === 'teleport' || e.kind === 'board') {
        this.cancel('you were taken elsewhere');
      } else if (this.walking()) {
        continue;
      } else if (e.kind === 'forced-move') {
        this.cancel('someone led you away');
      } else if (e.kind === 'dark' && j.crossing) {
        this.cancel('it is too dark to see where you are');
      } else if (e.kind === 'unknown-command' && j.crossing) {
        this.onUnknownCommand(j.crossing, e.verb, e.failed);
      }
    }
  }

  /** The portal goes nowhere: on foot from here, once the game has answered
   *  whatever else the trip sent */
  private onPortalShut(): void {
    const j = this.journey;
    if (j?.crossing?.kind !== 'portal' || j.crossing.through) return;
    j.crossing = null;
    j.onFoot = true;
    j.announce = true;
    this.after(REPLAN_MS, () => this.step());
  }

  /** "What ?" (`verb` null) or "<Verb> what?" during a crossing */
  private onUnknownCommand(
    crossing: NonNullable<Journey['crossing']>,
    verb: string | null,
    failed: boolean
  ): void {
    const cmd = crossing.cmds[crossing.next - 1];
    if (crossing.kind === 'portal') {
      if (failed) this.onPortalShut();
      return;
    }
    if (crossing.kind === 'leave') {
      // (Not for a key the player doesn't have: that is no failed move)
      if (failed) this.cancel(`the game didn't understand "${cmd}"`);
      return;
    }
    if (verb && !cmd.startsWith(`${verb.toLowerCase()} `)) return;
    if (crossing.next < crossing.cmds.length) this.cross();
    else this.cancel("couldn't find the way in. Go in yourself and the map remembers it.");
  }

  /** A movement failure. Call it before the walks'. */
  onMoveFailed(): void {
    const j = this.journey;
    if (!j?.crossing || this.walking()) return;
    this.cancel(j.crossing.kind === 'enter' ? "the game won't let you in" : 'movement blocked');
  }

  // -------------------------------------------------------------------------
  // Legs
  // -------------------------------------------------------------------------

  private walking(): boolean {
    return this.deps.townWalk().active || this.deps.hexWalk().active;
  }

  private clearTimer(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  private after(ms: number, fn: () => void): void {
    this.clearTimer();
    this.timer = this.timers.set(() => {
      this.timer = null;
      fn();
    }, ms);
  }

  /** Plan the next leg from where the player is, and set out on it */
  private step(): void {
    const j = this.journey;
    if (!j || j.crossing || this.walking()) return;
    this.clearTimer();
    const again = () => this.after(LOOK_AGAIN_MS, () => this.step());
    const now = this.now();
    const from = this.deps.place();
    if (!from) {
      j.waitingSince ??= now;
      if (now - j.waitingSince >= PLACE_WAIT_MS) {
        this.cancel("the map doesn't know where you are");
      } else again();
      return;
    }
    j.waitingSince = null;
    // A move still out would land after the plan was made
    const oldest = this.deps.oldestMove();
    if (this.deps.sendsHeld() || (oldest !== null && now - oldest < STILL_MOVING_MS)) {
      again();
      return;
    }
    const plan = planJourney(
      from,
      j.target,
      this.deps.towns(),
      this.deps.hexes(),
      j.onFoot ? [] : this.deps.portals?.()
    );
    if ('error' in plan) {
      this.cancel(j.announce ? `the portal did not open. ${plan.error}` : plan.error);
      return;
    }
    if (j.announce) {
      j.announce = false;
      const takes = describeDistance(plan);
      this.deps.echo(`[Map] The portal did not open. Going on foot${takes ? `: ${takes}` : ''}.`);
    }
    const { leg } = plan;
    j.rest = plan.rooms + plan.hexes;
    switch (leg.kind) {
      case 'arrived':
        this.journey = null;
        this.deps.echo('[Map] Arrived.');
        this.deps.changed();
        return;
      case 'rooms':
        if (!this.deps.townWalk().start(leg.roomId, (reason) => this.onWalkEnd(j, reason))) {
          this.cancel('no known route');
        }
        this.legStarted(j);
        return;
      case 'hexes':
        this.deps
          .hexWalk()
          .start(leg.path, { q: leg.to.q, r: leg.to.r }, (reason) => this.onWalkEnd(j, reason));
        this.legStarted(j);
        return;
      case 'leave':
      case 'enter':
      case 'portal':
        if (++j.crossings > MAX_CROSSINGS) {
          this.cancel('going in circles');
          return;
        }
        j.crossing = {
          kind: leg.kind,
          cmds:
            leg.kind === 'enter'
              ? leg.cmds
              : leg.kind === 'portal'
                ? portalCommands(leg.dir)
                : [leg.cmd],
          next: 0,
          ...(leg.kind === 'enter' && { townId: leg.townId }),
        };
        this.cross();
        return;
    }
  }

  /** (The leg's own steps are counted by its walk) */
  private legStarted(j: Journey): void {
    if (this.journey !== j) return;
    j.rest = Math.max(0, j.rest - this.legLeft());
    this.deps.changed();
  }

  /** A walk of this trip ended: `reason` null when it arrived */
  private onWalkEnd(j: Journey, reason: string | null): void {
    if (this.journey !== j) return;
    if (reason === null) {
      this.step();
    } else if (REPLAN_AFTER.has(reason) && j.replans < MAX_REPLANS) {
      j.replans++;
      this.after(REPLAN_MS, () => this.step());
    } else {
      this.cancel(reason || undefined);
    }
  }

  /** Send the crossing's next command */
  private cross(): void {
    const j = this.journey;
    const crossing = j?.crossing;
    if (!j || !crossing) return;
    if (this.sending) {
      // The answer beat the send's own promise: go on when it settles
      this.crossWhenSent = true;
      return;
    }
    const cmd = crossing.cmds[crossing.next++];
    this.after(WALK_STEP_TIMEOUT, () => this.cancel('no response from the MUD'));
    this.sending = true;
    void (async () => {
      const all =
        crossing.kind === 'leave'
          ? this.doorCommands(cmd)
          : crossing.kind === 'portal'
            ? crossing.cmds
            : [cmd];
      for (const c of all) {
        if (this.journey !== j) return;
        await this.deps.send(c);
      }
    })()
      .catch(() => {
        if (this.journey === j) this.cancel('send failed');
      })
      .finally(() => {
        this.sending = false;
        const more = this.crossWhenSent;
        this.crossWhenSent = false;
        if (more && this.journey?.crossing === crossing) this.cross();
      });
  }

  /** A way out through a closed door: unlocked and opened first. (Its far
   *  side is a hex: there is no door to close behind.) */
  private doorCommands(cmd: string): string[] {
    const place = this.deps.place();
    const room = place?.kind === 'room' ? this.deps.towns().room(place.pos) : undefined;
    const dir = TOWN_DIR_ALIASES[cmd];
    if (!room || !dir || !room.doorDirs.includes(dir) || room.openDoorDirs.includes(dir)) {
      return [cmd];
    }
    const all = buildDoorSequence(
      cmd,
      this.deps.doorKeys(),
      doorCommandNoun(room.doorNouns?.[dir])
    );
    return all ? all.slice(0, all.indexOf(cmd) + 1) : [cmd];
  }
}
