/**
 * The player's stats, from the table `show stats` prints (GMCP has none).
 * The game only has words for them, and nowhere says which word is above
 * which, or which of the stats a spell has changed. So the player says once
 * what is usual (`usual`), and the order of the words is what Bill's logs show
 * (401 tables until Dec 25 2026: with each step a strength spell adds, the
 * other stats go down a step).
 */

export interface Stat {
  /** As the game writes it, and as it is saved */
  name: string;
  label: string;
  /** What it is good for, from the game's help */
  about: string;
}

const stat = (name: string, about: string): Stat => ({
  name,
  label: name[0] + name.slice(1).toLowerCase(),
  about,
});

/** The stats as the panel lists them: body, mind, senses */
export const STAT_GROUPS: readonly (readonly Stat[])[] = [
  [
    stat('Strength', 'lifting power'),
    stat('Dexterity', 'hand-eye coordination'),
    stat('Agility', 'overall coordination'),
    stat('Constitution', 'physical toughness'),
    stat('Resilience', 'how quickly you recover from wounds'),
    stat('Size', 'how large your body is'),
  ],
  [
    stat('Intelligence', 'memory and learning speed'),
    stat('Power', 'how well you tap into magical energy'),
    stat('Will', 'stubbornness'),
  ],
  [
    stat('Detail Vision', 'how well you see small things'),
    stat('Distance Vision', 'how well you see far things'),
    stat('Night Vision', 'how well you see with little or no light'),
    stat('Smell', 'your sense of smell'),
    stat('Hearing', 'how well you hear'),
  ],
];

const NAMES = STAT_GROUPS.flat().map((s) => s.name);

/** The game's words for each stat, by its name */
export type StatWords = Record<string, string>;

export interface StatsState {
  /** Null until a table was read */
  now: StatWords | null;
  /** When the last table was read (0: never) */
  at: number;
  /** When each stat was first seen as it is now, for those seen changing */
  since: Record<string, number>;
  /** What the player called usual */
  usual: StatWords | null;
}

export const NO_STATS: StatsState = { now: null, at: 0, since: {}, usual: null };

// --- reading the table ------------------------------------------------------

const HEADER = /^Attribute\s{2,}Description$/;
const RULE = /^={20,}$/;
const ROW = new RegExp(`^(${NAMES.join('|')})\\s{2,}(\\S.*)$`);
/** The last row of the table */
const LAST = 'Will';

/** What a line is to the table: told from the line alone, but for the rule */
export function statsLine(line: string): 'header' | 'rule' | 'row' | 'last' | null {
  if (HEADER.test(line)) return 'header';
  if (RULE.test(line)) return 'rule';
  const row = ROW.exec(line);
  return row && (row[1] === LAST ? 'last' : 'row');
}

/** Puts the table together from the game's lines */
export class StatsReader {
  private words: StatWords | null = null;

  /** @returns all the stats once the last one is in */
  feed(line: string): StatWords | null {
    if (HEADER.test(line)) {
      this.words = {};
      return null;
    }
    if (!this.words) return null;
    const row = ROW.exec(line);
    if (!row) return null;
    this.words[row[1]] = plain(row[2]);
    if (row[1] !== LAST) return null;
    const words = this.words;
    this.words = null;
    // (One with lines missing would put blanks over what is known)
    return NAMES.every((name) => words[name]) ? words : null;
  }
}

/** "Average." without its full stop */
const plain = (words: string) => words.trim().replace(/\.$/, '');

/** The lines the game shows as a spell on the stats begins, ends or goes wrong */
const CHANGES =
  /^(?:Your body adjusts to its new abilities\.|Your abilities return to normal\.|The spell critically fails!\s+Your abilities wane\.|You feel a burning power sing through your sinews!|You feel your preternatural strength ebb\.)/;

export const mayChangeStats = (line: string) => CHANGES.test(line);

// --- above or below ---------------------------------------------------------

const COMMON: Record<string, number> = {
  'below average': -2,
  'slightly below average': -1,
  average: 0,
  'slightly above average': 1,
  'above average': 2,
};

/** Words only one stat has. Two whose order is not known stand on one step. */
const OWN: Record<string, Record<string, number>> = {
  Strength: {
    'a feather is too heavy for you!': -6,
    'very weak': -5,
    'pretty weak': -4,
    'not too strong': -2,
    'pretty strong': 3,
    strong: 4,
    'very strong': 5,
    'you can bench press a horse!': 6,
    'you can arm wrestle a dragon!': 6,
    herculean: 6,
  },
  Dexterity: {
    oafish: -5,
    'keep away from sharp objects': -5,
    'all thumbs': -4,
    butterfingers: -3,
    juggler: 3,
    'you can juggle four knives': 3,
  },
  Agility: {
    'you have trouble standing': -5,
    'two left feet': -3,
    'pretty quick': 3,
    'you can dodge fireballs': 4,
  },
  Constitution: { 'pretty tough': 3 },
  Resilience: {
    "you'll have to find a healer": -5,
    'you heal very slowly': -4,
    'you heal pretty slowly': -3,
    'you heal very fast': 4,
    'you take virtually no damage!': 5,
  },
  Size: {
    runt: -4,
    'pretty short': -2,
    "big 'un, aincha?": 4,
    'you tower over most everyone': 4,
  },
  Intelligence: {
    "'grunt' is your favorite word": -4,
    'what does the word intelligence mean?': -4,
    'a little slow': -3,
    'you can read and write well': 3,
    'you learn fairly quickly': 3,
    'you learn fast': 3,
    'godlike intelligence!': 6,
  },
  Power: {
    'you use energy at will': 3,
    'you manipulate energy fairly well': 3,
    'all energy comes hither': 6,
  },
  Will: { 'weak in the knees': -3, confident: 3 },
  'Detail Vision': { 'completely blind': -5 },
  'Distance Vision': {
    'you often bump into walls': -5,
    'very near-sighted': -3,
    'you can see for a very long distance': 3,
  },
  'Night Vision': { 'nearly blind': -5 },
  Smell: { 'nose-blind': -5, 'you can smell food a mile away': 3 },
  Hearing: { "'what avalanche?'": -4, "'what?'": -4, 'you hear things fairly well': 3 },
};

function step(name: string, words: string): number | null {
  const w = words.toLowerCase();
  return OWN[name]?.[w] ?? COMMON[w] ?? null;
}

/** How a stat stands to what is usual: `changed` when the words don't tell which way */
export type StatChange = 'up' | 'down' | 'changed';

export function statChange(name: string, now: string, usual: string | undefined) {
  if (!usual || now === usual) return null;
  const [a, b] = [step(name, now), step(name, usual)];
  if (a === null || b === null || a === b) return 'changed' satisfies StatChange;
  return a > b ? ('up' satisfies StatChange) : ('down' satisfies StatChange);
}

/** Whether every stat is as the player called usual */
export const allUsual = ({ now, usual }: StatsState) =>
  !!now && !!usual && NAMES.every((name) => now[name] === usual[name]);

// --- what is kept -----------------------------------------------------------

/** A table came in */
export function learnStats(state: StatsState, words: StatWords, at: number): StatsState {
  const was = state.now;
  const changed = was ? NAMES.filter((name) => was[name] !== words[name]) : [];
  if (was && changed.length === 0) return { ...state, at };
  const since = { ...state.since };
  for (const name of changed) since[name] = at;
  return { ...state, now: words, at, since };
}

function words(v: unknown): StatWords | null {
  if (!v || typeof v !== 'object') return null;
  const own = v as Record<string, unknown>;
  if (!NAMES.every((name) => typeof own[name] === 'string')) return null;
  return Object.fromEntries(NAMES.map((name) => [name, own[name] as string]));
}

/** What the file holds, or nothing where it makes no sense */
export function sanitizeStats(v: unknown): StatsState {
  if (!v || typeof v !== 'object') return NO_STATS;
  const { now, at, since, usual } = v as Record<string, unknown>;
  const times = since && typeof since === 'object' ? Object.entries(since) : [];
  return {
    now: words(now),
    at: typeof at === 'number' ? at : 0,
    since: Object.fromEntries(
      times.filter(([name, t]) => NAMES.includes(name) && typeof t === 'number')
    ),
    usual: words(usual),
  };
}
