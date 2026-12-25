/**
 * The Star Knights' portals: which character can use them, and the commands.
 *
 * Only some characters can light a portal ("activate portal"), and nothing
 * the game sends says who. So a character counts as able once it was seen
 * doing it: "You touch the north portal." and then "A sheet of silvery-white
 * fire suddenly appears in the north portal." Stepping through one proves
 * nothing (somebody else may have lit it), nor does touching one that stays
 * dead ("You touch the northwest portal but nothng happens.").
 *
 * Where each portal leads is the town map's (TownMapStore.portalDests).
 */

import type { TownPos } from './townMap';

/** A portal the map knows both ends of */
export interface PortalLink {
  from: TownPos;
  /** Which of the room's portals ("north"), null where there is only one */
  dir: string | null;
  to: TownPos;
}

const TOUCH_RE = /^(?:> )*You touch the (?:(\w+) )?portal\.\s*$/;
const LIT_RE =
  /^(?:> )*A sheet of silvery-white fire suddenly appears in the (?:(\w+) )?portal\.\s*$/;
/** An unlit portal, or none at all: "enter portal" goes nowhere */
export const PORTAL_SHUT_RE =
  /^(?:> )*(?:The portal has not been activated|There is no such portal here)\.\s*$/;

/** The fire follows the touch at once */
const LIT_WITHIN_MS = 3_000;

/** Tells when the player's own touch lit a portal */
export class PortalUse {
  private touched: { word: string; at: number } | null = null;

  /** One output line: true when it shows the player lighting a portal */
  onLine(line: string, now: number): boolean {
    const touch = TOUCH_RE.exec(line);
    if (touch) {
      this.touched = { word: touch[1] ?? '', at: now };
      return false;
    }
    if (!this.touched) return false;
    const lit = LIT_RE.exec(line);
    if (!lit) return false;
    const { word, at } = this.touched;
    if (word !== (lit[1] ?? '')) return false;
    this.touched = null;
    return now - at <= LIT_WITHIN_MS;
  }
}

/** What takes the player through (lighting a lit one does no harm) */
export function portalCommands(dir: string | null): string[] {
  const name = dir ? `${dir} portal` : 'portal';
  return [`activate ${name}`, `enter ${name}`];
}
