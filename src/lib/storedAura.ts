/**
 * How much aura a focus holds, by counting what goes into it, since the game
 * never says. `channel N` takes N percent of the aura you have, and most of
 * that arrives. A powercast at your spell casting level costs as much as your
 * spell casting count. All of it is an estimate: the game names the aura only
 * by its color, and each color covers a stretch.
 */
import type { AuraLevel } from './auraPatterns';

/** One scint: the least aura that shows as scintillating */
export const SCINT = 1149;
/** What of a channel comes out of the focus again */
const KEPT = 0.87;
/** The middle of what each color stands for, best first (as AURA_LEVELS) */
const HOLDS = [
  SCINT,
  ...[1095, 991, 893, 801, 715, 635, 560, 491, 428, 369, 316, 267, 224],
  ...[185, 150, 119, 93, 71, 52, 36, 24, 14, 8, 4, 1, 0],
];

export const auraHeld = (level: AuraLevel | null): number => (level ? HOLDS[level.severity] : 0);

/** What a channel of this power adds to the focus */
export const channelAdds = (power: number, aura: AuraLevel | null): number =>
  (auraHeld(aura) * Math.min(power, 100) * KEPT) / 100;

const oneDigit = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');
export const scints = (stored: number): string => oneDigit(stored / SCINT);
/** `castCost`: the spell casting count; 0 when it is not known */
export const casts = (stored: number, castCost: number): string => oneDigit(stored / castCost);

/** "about 3.1 scints, enough for 2.7 powercasts" */
export function sayStored(stored: number, castCost: number): string {
  if (stored <= 0) return 'nothing stored';
  const n = scints(stored);
  const much = `about ${n} scint${n === '1' ? '' : 's'}`;
  if (castCost <= 0) return much;
  const c = casts(stored, castCost);
  return `${much}, enough for ${c} powercast${c === '1' ? '' : 's'}`;
}

/** "my pearl" and "pearl" are one thing */
const noun = (item: string) => item.trim().toLowerCase().split(/\s+/).pop() ?? '';
export const sameItem = (a: string, b: string) => noun(a) !== '' && noun(a) === noun(b);

/** The item name echoed back isn't always what was typed, so match the stem only. */
export const CHANNEL_OK = /You channel (?:some )?power to /;
/** Some of the power went to waste, which is worth seeing. */
export const CHANNEL_WASTED = /dissipates/;
/** The game says "You appear to have no aura."; the shorter form is accepted too. */
export const CHANNEL_NO_AURA = /You (?:appear to )?have no aura\./;
/** The channel went off but nothing was stored. The next try usually works. */
export const CHANNEL_LOST = /None of the power got outside your head\./;
export const CHANNEL_REFUSED = /You cannot channel to /;
/** The discharge gave you the stored power ("You feel some power enter you."). */
export const DISCHARGE_OK = /You feel .*power enter you/;
/** The focus had nothing in it. */
export const DISCHARGE_EMPTY = /You feel nothing\./;

/** A command without its answer by now will not get one */
const FORGET_MS = 60_000;

interface Waiting {
  item: string;
  /** What it adds; null: a discharge */
  adds: number | null;
  at: number;
}

/**
 * Hears every channel and discharge, whoever sent it (typed, /autochannel,
 * /autopowercast), and says what the game's answer did to the focus.
 */
export class StoreReader {
  private waiting: Waiting[] = [];

  sent(command: string, aura: AuraLevel | null, now: number): void {
    const channel = /^channel\s+(\d+)\s+(\S.*)$/i.exec(command.trim());
    const item = channel?.[2] ?? /^discharge\s+(\S.*)$/i.exec(command.trim())?.[1];
    if (!item) return;
    this.waiting = this.waiting.filter((w) => now - w.at < FORGET_MS);
    this.waiting.push({
      item,
      adds: channel ? channelAdds(Number(channel[1]), aura) : null,
      at: now,
    });
  }

  /** `adds` null: it is empty now */
  feedLine(line: string): { item: string; adds: number | null } | null {
    if (this.waiting.length === 0) return null;
    const discharged = DISCHARGE_OK.test(line) || DISCHARGE_EMPTY.test(line);
    const worked = CHANNEL_OK.test(line);
    const answers =
      worked || CHANNEL_NO_AURA.test(line) || CHANNEL_LOST.test(line) || CHANNEL_REFUSED.test(line);
    if (!discharged && !answers) return null;
    const i = this.waiting.findIndex((w) => (w.adds === null) === discharged);
    if (i < 0) return null;
    const [{ item, adds }] = this.waiting.splice(i, 1);
    if (discharged) return { item, adds: null };
    // (How much of a wasted one arrived is not known)
    return worked && !CHANNEL_WASTED.test(line) ? { item, adds } : null;
  }

  reset(): void {
    this.waiting = [];
  }
}
