/**
 * The walk or trip that stopped before its end, to go on with one click: a
 * fight, a closed door or a step by hand stops a long trip, and finding its
 * goal on the map again is the slow part.
 *
 * Not kept: one the player stopped or gave up, one whose goal they reached
 * some other way, and any after a while.
 */

import type { JourneyPlace, JourneyTarget } from './journey';

/** A stopped walk is offered this long */
export const OFFER_MS = 10 * 60_000;

/** Endings that are the player's own wish */
const NOT_OFFERED: ReadonlySet<string> = new Set(['cancelled', 'new destination']);

export interface WalkGoal {
  target: JourneyTarget;
  label: string;
}

export class StoppedWalk {
  /** Where the last walk asked for goes */
  private goal: WalkGoal | null = null;
  private stopped: (WalkGoal & { at: number }) | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** The player asked for a walk */
  asked(target: JourneyTarget, label: string): void {
    this.goal = { target, label };
    this.stopped = null;
  }

  /** The walk asked for last ended before its goal */
  onStopped(reason: string): void {
    this.stopped = this.goal && !NOT_OFFERED.has(reason) ? { ...this.goal, at: this.now() } : null;
    this.goal = null;
  }

  drop(): void {
    this.goal = null;
    this.stopped = null;
  }

  /** The walk to go on with. `place` is where the player stands (null: not
   *  known), `exists` whether the map still has its goal */
  offer(place: JourneyPlace | null, exists: (target: JourneyTarget) => boolean): WalkGoal | null {
    const s = this.stopped;
    if (!s) return null;
    if (this.now() - s.at >= OFFER_MS || isAt(place, s.target) || !exists(s.target)) {
      this.stopped = null;
      return null;
    }
    return { target: s.target, label: s.label };
  }

  /** `offer` again: going on with it did not get under way */
  keep(goal: WalkGoal): void {
    this.stopped = { ...goal, at: this.now() };
  }
}

function isAt(place: JourneyPlace | null, target: JourneyTarget): boolean {
  if (!place) return false;
  if (place.kind === 'room')
    return (
      target.kind === 'room' &&
      place.pos.townId === target.townId &&
      place.pos.roomId === target.roomId
    );
  const { hex } = place;
  return (
    target.kind === 'hex' &&
    hex.island === target.hex.island &&
    hex.q === target.hex.q &&
    hex.r === target.hex.r
  );
}
