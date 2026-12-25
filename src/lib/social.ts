/**
 * Who belongs where: the four castles and three guilds, and what is known of
 * the people in them. It comes from what the game prints anyway (the who
 * list, a guild's member list, the golden plaque in the palace of Soriktos)
 * and from what the player adds. The player's own word always wins.
 */
import type { WhoSnapshot } from './whoPatterns';

export type HouseTag = 'BH' | 'DG' | 'DK' | 'SR' | 'RoE' | 'HG' | 'MG';
export type HouseKind = 'castle' | 'guild';

export const HOUSES: readonly { tag: HouseTag; name: string; kind: HouseKind }[] = [
  { tag: 'BH', name: 'Blackhold', kind: 'castle' },
  { tag: 'DG', name: "Dawn's Glory", kind: 'castle' },
  { tag: 'DK', name: 'Dismal Keep', kind: 'castle' },
  { tag: 'SR', name: 'Silverwood Reach', kind: 'castle' },
  { tag: 'RoE', name: 'Rangers of Eris', kind: 'guild' },
  { tag: 'HG', name: 'Healers Guild', kind: 'guild' },
  { tag: 'MG', name: 'Mages Guild', kind: 'guild' },
];
export const houseOf = (tag: string | null | undefined) => HOUSES.find((h) => h.tag === tag);

export interface Person {
  name: string;
  race?: string;
  /** "Baron", as the who list had it last ('' for none), and when */
  honor?: { text: string; day: number };
  /** The flag last seen on the who list, and when */
  flag?: { tag: string; day: number };
  /** The last one of the other kind: who is in both flies either */
  otherFlag?: { tag: string; day: number };
  /** The day they were last on */
  seen?: number;
  /** Said by the player: a castle or guild, or null for none. Left out: worked out */
  castle?: HouseTag | null;
  guild?: HouseTag | null;
  /** Title in the castle and office in the guild; '' for none */
  title?: string;
  post?: string;
  note?: string;
}

export interface RosterMember {
  name: string;
  /** "Captain" */
  post?: string;
}
export interface Roster {
  at: number;
  groups: { rank: string; members: RosterMember[] }[];
}
export interface Noble {
  name: string;
  honor: string;
  /** "Overlord of Blackhold" */
  also?: string;
}
export interface Plaque {
  at: number;
  castles: Partial<Record<HouseTag, Noble[]>>;
}
export interface SocialBook {
  /** By name in lower case */
  people: Record<string, Person>;
  rosters: Partial<Record<HouseTag, Roster>>;
  plaque: Plaque | null;
}
export const EMPTY_BOOK: SocialBook = { people: {}, rosters: {}, plaque: null };

const DAY = 86_400_000;
const dayStart = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** The flag of a castle or of a guild they flew last */
const flownOf = (person: Person | undefined, kind: HouseKind) =>
  [person?.flag, person?.otherFlag].find((f) => houseOf(f?.tag)?.kind === kind);

const REAL_NAME_RE = /^((?:[A-Z][\w'-]* )*)([A-Z][\w'-]+) the (\w+)$/;

/** "Baron Merkle the braman" in its parts; null for a who title */
export function readWhoName(listed: string) {
  const m = REAL_NAME_RE.exec(listed);
  return m && { honor: m[1].trim(), name: m[2], race: m[3] };
}

/** The name in what somebody typed: "Baron Merkle the braman" is Merkle */
export function typedName(text: string): string | null {
  const words = text
    .trim()
    .replace(/\s+the\s.*$/i, '')
    .split(/\s+/)
    .filter(Boolean);
  const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
  while (words.length > 1 && TITLES.some((forms) => forms.includes(cap(words[0])))) words.shift();
  return words.length > 0 ? cap(words[0]) : null;
}

/** What a person is now with these changes; the same book when nothing is new */
export function changePerson(
  book: SocialBook,
  name: string,
  patch: Partial<Omit<Person, 'name'>>
): SocialBook {
  const key = name.toLowerCase();
  const before = book.people[key];
  const next: Person = { ...(before ?? { name }), ...patch };
  for (const k of Object.keys(next) as (keyof Person)[]) if (next[k] === undefined) delete next[k];
  if (before && JSON.stringify(before) === JSON.stringify(next)) return book;
  return { ...book, people: { ...book.people, [key]: next } };
}

export function forgetPerson(book: SocialBook, name: string): SocialBook {
  const { [name.toLowerCase()]: gone, ...people } = book.people;
  return gone ? { ...book, people } : book;
}

/**
 * Learn from a who list. `knownAs` tells who is behind a title, when the
 * player is sure of it. A person without a flag keeps the last one: not
 * flying it does not mean having left.
 */
export function learnFromWho(
  book: SocialBook,
  { players, timestamp }: Pick<WhoSnapshot, 'players' | 'timestamp'>,
  knownAs: (title: string) => string | null
): SocialBook {
  const day = dayStart(timestamp);
  const nobles = new Set(
    Object.values(book.plaque?.castles ?? {}).flatMap((l) => l.map((n) => n.name.toLowerCase()))
  );
  let next = book;
  for (const player of players) {
    const real = readWhoName(player.name);
    if (!real) {
      const name = knownAs(player.name);
      if (name) next = changePerson(next, name, { seen: day });
      continue;
    }
    const key = real.name.toLowerCase();
    const before = next.people[key];
    const kind = houseOf(player.guild)?.kind;
    const last = before?.flag;
    next = changePerson(next, real.name, {
      race: real.race,
      seen: day,
      // (No title is news of someone who had one, on who or on the plaque)
      ...((real.honor || before?.honor?.text || nobles.has(key)) && {
        honor: { text: real.honor, day },
      }),
      ...(player.guild && { flag: { tag: player.guild, day } }),
      ...(kind && last && houseOf(last.tag) && houseOf(last.tag)!.kind !== kind
        ? { otherFlag: last }
        : {}),
    });
  }
  return next;
}

/** Groups of those who have left: "Inactive Healer", "Emeritus", "Ranger Reserve" */
export const isPastGroup = (rank: string) => /inactive|emeritus|reserve/i.test(rank);

/** The rank and post of someone on a guild's list, those who left aside */
function onRoster(book: SocialBook, tag: HouseTag, key: string) {
  for (const { rank, members } of book.rosters[tag]?.groups ?? []) {
    if (isPastGroup(rank)) continue;
    const member = members.find((m) => m.name.toLowerCase() === key);
    if (member) return { rank, post: member.post };
  }
  return null;
}

export interface Belonging {
  tag: HouseTag;
  from: 'you' | 'who' | 'plaque' | 'list';
}

export function castleOf(book: SocialBook, name: string): Belonging | null {
  const person = book.people[name.toLowerCase()];
  if (person?.castle !== undefined) return person.castle && { tag: person.castle, from: 'you' };
  return seenCastle(book, name);
}

/** The castle the game shows them in, whatever the player says */
function seenCastle(book: SocialBook, name: string): Belonging | null {
  const key = name.toLowerCase();
  const flag = flownOf(book.people[key], 'castle');
  const who = houseOf(flag?.tag)?.tag;
  const plaque = HOUSES.find((h) =>
    book.plaque?.castles[h.tag]?.some((n) => n.name.toLowerCase() === key)
  )?.tag;
  if (who && plaque && who !== plaque) {
    return flag!.day >= dayStart(book.plaque!.at)
      ? { tag: who, from: 'who' }
      : { tag: plaque, from: 'plaque' };
  }
  if (plaque) return { tag: plaque, from: 'plaque' };
  return who ? { tag: who, from: 'who' } : null;
}

export function guildOf(book: SocialBook, name: string): Belonging | null {
  const key = name.toLowerCase();
  const person = book.people[key];
  if (person?.guild !== undefined) return person.guild && { tag: person.guild, from: 'you' };
  const listed = HOUSES.filter((h) => h.kind === 'guild' && onRoster(book, h.tag, key));
  const flag = flownOf(person, 'guild');
  const flown = houseOf(flag?.tag);
  if (flag && flown) {
    // A list read since then that leaves them out: they are no longer in it
    const list = book.rosters[flown.tag];
    const current = !list || flag.day + DAY > list.at;
    if (listed.some((h) => h.tag === flown.tag)) return { tag: flown.tag, from: 'list' };
    if (current) return { tag: flown.tag, from: 'who' };
  }
  return listed.length > 0 ? { tag: listed[0].tag, from: 'list' } : null;
}

/**
 * The flag to show for someone who flies none: the last one they were seen
 * with, if they still belong there. Never one they were not seen with: a guild
 * lists its trial members too, who may not fly its flag yet.
 */
export function likelyFlag(book: SocialBook, name: string): HouseTag | null {
  const person = book.people[name.toLowerCase()];
  const holds = [castleOf(book, name)?.tag, guildOf(book, name)?.tag];
  const flag = [person?.flag, person?.otherFlag].find((f) =>
    holds.some((tag) => tag !== undefined && tag === f?.tag)
  );
  return houseOf(flag?.tag)?.tag ?? null;
}

/**
 * Titles from the highest down, for a man and for a woman. The first ones are
 * the castle's rulers', and go up and down with its fealty.
 */
const RULER_TITLES = [
  ['King', 'Queen'],
  ['Prince', 'Princess'],
  ['Duke', 'Duchess'],
  ['Marquis', 'Marquise'],
  ['Count', 'Countess'],
  ['Viscount', 'Viscountess'],
  ['Baron', 'Baroness'],
  ['Lord', 'Lady'],
];
const KNIGHT_TITLES = ['Sir', 'Dame'];
const MAGE_TITLES = ['Master', 'Mistress'];
const TITLES = [...RULER_TITLES, KNIGHT_TITLES, MAGE_TITLES];
/** What a castle has: a ruler and a consort with the same title, a knight and a mage */
const SEATS = [
  { titles: RULER_TITLES.flat(), count: 2 },
  { titles: KNIGHT_TITLES, count: 1 },
  { titles: MAGE_TITLES, count: 1 },
];

const titleRank = (title: string) => {
  const at = TITLES.findIndex((forms) => forms.includes(title));
  return at < 0 ? TITLES.length : at;
};

/**
 * The titles in a castle, by name in lower case. The plaque names everyone
 * with one, so a title seen on who before it was read is gone when the plaque
 * leaves it out. When more have a title than a castle has seats for it, those
 * seen with it last keep it. The rulers both have the one that was seen last.
 */
function castleTitles(book: SocialBook, tag: HouseTag, names: Iterable<string>) {
  const readOn = book.plaque ? dayStart(book.plaque.at) : -Infinity;
  const nobles = book.plaque?.castles[tag] ?? [];
  const titles = new Map<string, string>();
  const seen: { key: string; title: string; day: number }[] = [];
  for (const key of names) {
    const { honor, title: mine } = book.people[key] ?? {};
    if (mine !== undefined) {
      if (mine) titles.set(key, mine);
      continue;
    }
    // Put in another castle by the player: the title was the old one's
    if (book.people[key]?.castle && (seenCastle(book, key)?.tag ?? tag) !== tag) continue;
    const noble = nobles.find((n) => n.name.toLowerCase() === key);
    const newer = honor !== undefined && honor.day >= readOn;
    const title = newer ? honor.text : noble?.honor;
    // Seen on who the day the plaque was read: more likely after it
    if (title) seen.push({ key, title, day: newer ? honor.day + 1 : readOn });
  }
  seen.sort((a, b) => b.day - a.day);
  for (const seat of SEATS) {
    const taken = [...titles.values()].filter((t) => seat.titles.includes(t)).length;
    const holders = seen.filter((s) => seat.titles.includes(s.title));
    for (const { key, title } of holders.slice(0, Math.max(0, seat.count - taken))) {
      const form = TITLES[titleRank(title)].indexOf(title);
      titles.set(key, TITLES[titleRank(holders[0].title)][form]);
    }
  }
  for (const { key, title } of seen) if (titleRank(title) === TITLES.length) titles.set(key, title);
  return titles;
}

export interface MemberLine {
  name: string;
  /** Title or office */
  post: string | null;
  seen: number | null;
}
export interface HouseView {
  groups: { label: string | null; members: MemberLine[]; past: boolean }[];
  /** When its list or the plaque was read */
  readAt: number | null;
}

/** A castle's or guild's people, as the panel shows them */
export function houseView(book: SocialBook, tag: HouseTag): HouseView {
  const house = houseOf(tag)!;
  const belongs = house.kind === 'castle' ? castleOf : guildOf;
  const line = (name: string, post?: string): MemberLine => ({
    name,
    post: post || null,
    seen: book.people[name.toLowerCase()]?.seen ?? null,
  });
  const newest = (a: MemberLine, b: MemberLine) =>
    (b.seen ?? 0) - (a.seen ?? 0) || a.name.localeCompare(b.name);

  if (house.kind === 'castle') {
    // (The plaque's order first: the ruler before the consort)
    const names = new Map<string, string>();
    for (const n of book.plaque?.castles[tag] ?? []) names.set(n.name.toLowerCase(), n.name);
    for (const [key, p] of Object.entries(book.people)) if (!names.has(key)) names.set(key, p.name);
    for (const [key, name] of names) if (castleOf(book, name)?.tag !== tag) names.delete(key);
    const titles = castleTitles(book, tag, names.keys());
    const members = [...names].map(([key, name]) => line(name, titles.get(key)));
    const titled = members
      .filter((m) => m.post)
      .sort((a, b) => titleRank(a.post!) - titleRank(b.post!));
    const others = members.filter((m) => !m.post).sort(newest);
    return {
      groups: [
        { label: null, members: titled, past: false },
        { label: titled.length > 0 ? 'Others' : null, members: others, past: false },
      ].filter((g) => g.members.length > 0),
      readAt: book.plaque?.at ?? null,
    };
  }

  // The player's word, else the list's
  const office = (name: string, listed?: string) =>
    line(name, book.people[name.toLowerCase()]?.post ?? listed);
  const roster = book.rosters[tag];
  const groups: HouseView['groups'] = [];
  const listed = new Set<string>();
  for (const { rank, members } of roster?.groups ?? []) {
    const past = isPastGroup(rank);
    const here = members.filter((m) => past || belongs(book, m.name)?.tag === tag);
    if (!past) for (const m of here) listed.add(m.name.toLowerCase());
    if (here.length > 0) {
      groups.push({ label: rank, members: here.map((m) => office(m.name, m.post)), past });
    }
  }
  const rest = Object.entries(book.people)
    .filter(([key, p]) => !listed.has(key) && belongs(book, p.name)?.tag === tag)
    .map(([, p]) => office(p.name))
    .sort(newest);
  if (rest.length > 0) {
    const at = groups.findIndex((g) => g.past);
    groups.splice(at < 0 ? groups.length : at, 0, {
      label: roster ? 'Not on the list' : null,
      members: rest,
      past: false,
    });
  }
  return { groups, readAt: roster?.at ?? null };
}

/** The title or office somebody is shown with there */
export function postIn(book: SocialBook, tag: HouseTag, name: string): string {
  const key = name.toLowerCase();
  for (const { past, members } of houseView(book, tag).groups) {
    const member = !past && members.find((m) => m.name.toLowerCase() === key);
    if (member) return member.post ?? '';
  }
  return '';
}

// ---------------------------------------------------------------------------
// Reading the game's lists
// ---------------------------------------------------------------------------

const GUILD_HEADS: readonly [RegExp, HouseTag][] = [
  [/^\s*The Rangers of Eris\s*$/, 'RoE'],
  [/^\s*The Healers'? Guild\s*$/, 'HG'],
  [/^\s*The Mages'? Guild\s*$/, 'MG'],
];
const PLAQUE_HEAD = /^\s*The golden plaque reads:\s*$/;
/** A list is printed in one go: after this long without a line it is over */
export const LIST_IDLE_MS = 2_000;
/** Fewer ranks than this is a list cut short: never put it over a whole one */
const MIN_RANKS = 5;

const cleanLine = (line: string) => line.replace(/^(?:> )+/, '').trimEnd();

function readMembers(text: string): RosterMember[] {
  return text
    .split(/,\s*(?![^()]*\))/)
    .map((entry) => /^([A-Z][\w'-]*)(?: \((.+)\))?$/.exec(entry.trim()))
    .filter((m) => m !== null)
    .map((m) => (m[2] ? { name: m[1], post: m[2] } : { name: m[1] }));
}

function readNoble(text: string): Noble | null {
  const m = /^((?:[A-Z][\w'-]* )+)([A-Z][\w'-]+)(?:, (.+))?$/.exec(text.trim());
  return m && { name: m[2], honor: m[1].trim(), ...(m[3] && { also: m[3] }) };
}

export type ListRead =
  | { kind: 'guild'; tag: HouseTag; roster: Roster }
  | { kind: 'plaque'; plaque: Plaque };

/**
 * Reads the member list of a guild and the golden plaque as they go by.
 * Lines must keep the spaces in front: a list is centered, and that is what
 * tells it from a line that comes in between.
 */
export class ListReader {
  private guild: {
    tag: HouseTag;
    begun: boolean;
    groups: { rank: string; text: string }[];
  } | null = null;
  private plaque: Plaque['castles'] | null = null;
  private castle: HouseTag | null = null;
  private afterBlank = false;
  private lastAt = 0;

  get reading(): boolean {
    return this.guild !== null || this.plaque !== null;
  }

  /** Give it a line; what it had read when that ends it */
  feed(raw: string, now: number): ListRead | null {
    // Called for every line of the game
    if (!this.reading && !/Guild|Eris|plaque/.test(raw)) return null;
    const done = this.reading && now - this.lastAt > LIST_IDLE_MS ? this.finish() : null;
    const line = cleanLine(raw);
    // A new one can start at any time (the same command sent twice)
    const head = GUILD_HEADS.find(([re]) => re.test(line));
    if (head) {
      const before = this.finish();
      this.guild = { tag: head[1], begun: false, groups: [] };
      this.lastAt = now;
      return done ?? before;
    }
    if (PLAQUE_HEAD.test(line)) {
      const before = this.finish();
      this.plaque = {};
      this.castle = null;
      this.lastAt = now;
      return done ?? before;
    }
    // Only its own lines keep it open: on a busy screen others never stop
    if (this.guild ? this.feedGuild(line) : this.plaque && this.feedPlaque(line)) {
      this.lastAt = now;
    }
    return done;
  }

  /** The end of what was being read, when it is whole */
  finish(): ListRead | null {
    const at = this.lastAt;
    const { guild, plaque } = this;
    this.guild = null;
    this.plaque = null;
    if (guild && guild.groups.length >= MIN_RANKS) {
      const groups = guild.groups.map((g) => ({ rank: g.rank, members: readMembers(g.text) }));
      if (groups.some((g) => g.members.length > 0)) {
        return { kind: 'guild', tag: guild.tag, roster: { at, groups } };
      }
    }
    if (plaque && Object.keys(plaque).length > 0) {
      return { kind: 'plaque', plaque: { at, castles: plaque } };
    }
    return null;
  }

  /** Whether the line was part of the list */
  private feedGuild(line: string): boolean {
    const guild = this.guild!;
    const text = line.trim();
    if (!guild.begun) {
      // The line under the name: without it this was only somebody's words
      if (/^={10,}$/.test(text)) guild.begun = this.afterBlank = true;
      else this.guild = null;
      return guild.begun;
    }
    if (!text) {
      this.afterBlank = true;
      return false;
    }
    const indent = line.length - line.trimStart().length;
    if (indent === 0) return false; // something else that happened meanwhile
    const last = guild.groups[guild.groups.length - 1];
    if (this.afterBlank) {
      this.afterBlank = false;
      if (indent >= 8 && /^[A-Z][A-Za-z' -]{2,30}$/.test(text)) {
        guild.groups.push({ rank: text, text: '' });
      }
    } else if (last) last.text = `${last.text} ${text}`.trim();
    return true;
  }

  private feedPlaque(line: string): boolean {
    const castles = this.plaque!;
    const text = line.trim();
    const m = /^([A-Z][A-Za-z' ]+):(?: (.*))?$/.exec(text);
    const house = m && HOUSES.find((h) => h.kind === 'castle' && h.name === m[1]);
    if (house) {
      this.castle = house.tag;
      castles[house.tag] = [];
    }
    const noble =
      house || (this.castle && /^\s{8,}/.test(line))
        ? readNoble(house ? (m[2] ?? '') : text)
        : null;
    if (noble && this.castle) castles[this.castle]!.push(noble);
    // (Any other line is something that happened meanwhile)
    return !!house || !!noble;
  }
}

export function applyList(book: SocialBook, read: ListRead): SocialBook {
  // One that stops short of the ranks or castles known before was cut off
  const [now, known] =
    read.kind === 'guild'
      ? [read.roster, book.rosters[read.tag]].map((r) => r?.groups.map((g) => g.rank) ?? [])
      : [read.plaque, book.plaque].map((p) => Object.keys(p?.castles ?? {}));
  if (now.length < known.length && now.every((part, i) => part === known[i])) return book;
  return read.kind === 'plaque'
    ? { ...book, plaque: read.plaque }
    : { ...book, rosters: { ...book.rosters, [read.tag]: read.roster } };
}

/** A saved book, with whatever is broken in it left out */
export function sanitizeBook(raw: unknown): SocialBook {
  if (!raw || typeof raw !== 'object') return EMPTY_BOOK;
  const { people, rosters, plaque } = raw as Partial<SocialBook>;
  return {
    people: Object.fromEntries(
      Object.entries(people ?? {}).filter(([, p]) => typeof p?.name === 'string')
    ),
    rosters: Object.fromEntries(
      Object.entries(rosters ?? {}).filter(([tag, r]) => houseOf(tag) && Array.isArray(r?.groups))
    ),
    plaque: plaque?.castles ? plaque : null,
  };
}
