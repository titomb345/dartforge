/**
 * What the tellers say of the player's money: "Gordon says in common, 'You
 * have thirty-three thousand gold suns, two groats, and two copper minims
 * deposited here, Mazorn.'", over several lines of text.
 *
 * A bank is known by its room and not by its teller: Snyde was the teller in
 * Eris in July 2026, Gordon is since October. For a day after the reboot of
 * Dec 19 2026 both tellers said "nothing" of accounts that held thousands, so
 * "nothing" never takes the place of a balance.
 */
import { ALL_SYSTEMS, findDenomination, type CurrencySystem } from './currency';

export interface Bank {
  /** The room ("Bank of Eris: The bank at Eris"); null until the game named it */
  place: string | null;
  teller: string;
  /** The id of the currency it deals in */
  system: string;
  /** The balance, in the smallest coin */
  base: number;
  /** When the teller said so */
  at: number;
  /** When the teller last said there was nothing, if that was after `at` */
  nothingAt?: number;
}

export interface TellerWords {
  teller: string;
  /** Whom the teller speaks to: another customer's balance is not ours */
  to: string;
  /** Null: "You have nothing deposited here" */
  balance: { system: CurrencySystem; base: number } | null;
}

const ONES = (
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen ' +
  'fifteen sixteen seventeen eighteen nineteen'
).split(' ');
const TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

/** "thirty-three thousand eight hundred eighty-nine"; null when it is no number */
export function numberFromWords(words: string[]): number | null {
  if (words.length === 0) return null;
  let total = 0;
  let group = 0;
  for (const word of words.flatMap((w) => w.split('-'))) {
    if (ONES.includes(word)) group += ONES.indexOf(word);
    else if (TENS.includes(word)) group += TENS.indexOf(word) * 10;
    else if (word === 'hundred') group *= 100;
    else if (word === 'thousand' || word === 'million') {
      total += group * (word === 'thousand' ? 1000 : 1_000_000);
      group = 0;
    } else if (word !== 'and') return null;
  }
  return total + group;
}

/** "two silver groats": the coin is the last word, its metal may be left out */
function readCoins(text: string): { system: CurrencySystem; base: number } | null {
  const words = text.toLowerCase().trim().split(/\s+/);
  if (words[0] === 'and') words.shift();
  const coin = findDenomination(words.pop() ?? '');
  if (!coin) return null;
  if (coin.denom.metal === words[words.length - 1]) words.pop();
  const count = numberFromWords(words);
  return count === null ? null : { system: coin.system, base: count * coin.denom.baseValue };
}

/** "twelve gold suns and two groats": two coins come without a comma. The
 *  "and" inside a number has no coin before it */
function splitCoins(text: string): string[] {
  const coins: string[] = [];
  let open = '';
  for (const piece of text.split(/ and /)) {
    open = open ? `${open} and ${piece}` : piece;
    if (!findDenomination(open.trim().split(/\s+/).pop() ?? '')) continue;
    coins.push(open);
    open = '';
  }
  return open ? [...coins, open] : coins;
}

function readBalance(text: string): TellerWords['balance'] | undefined {
  if (text === 'nothing') return null;
  const coins = text.split(',').flatMap(splitCoins).map(readCoins);
  const system = coins[0]?.system;
  let base = 0;
  for (const c of coins) {
    // One word not understood: no balance at all rather than a wrong one
    if (!c || c.system !== system) return undefined;
    base += c.base;
  }
  return system && { system, base };
}

const START = /^(?:> )*([^,']+?) says in [^,']+, '(You have .*)$/;
const WHOLE = /^You have (.+) deposited here, ([^']+)\.'$/;
const MAX_LINES = 5;

/** Finds what a teller says in the lines of the game */
export class TellerReader {
  private teller = '';
  private lines: string[] = [];

  feed(line: string): TellerWords | null {
    const start = START.exec(line);
    if (start) {
      this.teller = start[1];
      this.lines = [start[2].trim()];
    } else if (this.lines.length > 0) {
      this.lines.push(line.trim());
    } else return null;

    const text = this.lines.join(' ');
    if (!text.endsWith("'") && this.lines.length < MAX_LINES) return null;
    this.lines = [];
    const said = WHOLE.exec(text);
    const balance = said ? readBalance(said[1]) : undefined;
    return balance === undefined ? null : { teller: this.teller, to: said![2], balance };
  }
}

/** The room's title when it is a bank. Another room is one the player has left:
 *  the game names a room up to 4 seconds after they walk in */
export const bankPlace = (title: string): string | null => (/\bbank\b/i.test(title) ? title : null);

export function learnBalance(
  banks: readonly Bank[],
  said: TellerWords,
  place: string | null,
  now: number
): readonly Bank[] {
  const system = said.balance?.system.id;
  const fits = (b: Bank) => !system || b.system === system;
  const placeFits = (b: Bank) => !place || !b.place || b.place === place;
  const alike = banks.filter((b) => fits(b) && placeFits(b));
  const known =
    (place && alike.find((b) => b.place === place)) ||
    alike.find((b) => b.teller === said.teller) ||
    // A teller not seen before, in a room not named: the one bank it can be
    (system && alike.length === 1 ? alike[0] : undefined);

  if (!said.balance) {
    return known ? banks.map((b) => (b === known ? { ...b, nothingAt: now } : b)) : banks;
  }
  const bank: Bank = {
    place: place ?? known?.place ?? null,
    teller: said.teller,
    system: said.balance.system.id,
    base: said.balance.base,
    at: now,
  };
  return known ? banks.map((b) => (b === known ? bank : b)) : [...banks, bank];
}

/** "Bank: The bank at Soriktos" is "Bank at Soriktos" */
export function bankName(bank: Bank): string {
  if (!bank.place) return `${bank.teller}'s bank`;
  const colon = bank.place.indexOf(':');
  const about = bank.place
    .slice(colon + 1)
    .trim()
    .replace(/^the /i, '');
  const name = /\bbank\b/i.test(about) ? about : bank.place.slice(0, colon).trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function sanitizeBanks(saved: unknown): Bank[] {
  if (!Array.isArray(saved)) return [];
  return saved.filter(
    (b): b is Bank =>
      !!b &&
      typeof b === 'object' &&
      typeof b.teller === 'string' &&
      (b.place === null || typeof b.place === 'string') &&
      ALL_SYSTEMS.some((s) => s.id === b.system) &&
      Number.isFinite(b.base) &&
      Number.isFinite(b.at)
  );
}

const DAY_MS = 86_400_000;

/** "today 8:17 PM", "yesterday 8:17 PM", "Wed 10:17 PM", "Nov 3" */
export function saidWhen(at: number, now: number, hour12: boolean): string {
  const date = new Date(at);
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(at)) / DAY_MS);
  if (days > 6) {
    const year = date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year });
  }
  const day =
    days <= 0
      ? 'today'
      : days === 1
        ? 'yesterday'
        : date.toLocaleDateString('en-US', { weekday: 'short' });
  return `${day} ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12 })}`;
}
