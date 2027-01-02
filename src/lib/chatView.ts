/**
 * How the chat window shows its messages: which ones, in what order, who said
 * them to whom, and in which color.
 */
import { looksAlike } from './nameColors';
import type { ChatFilters, ChatMessage, ChatType } from '../types/chat';
import { isHiddenLanguage } from './chatLanguages';
import { isAnnouncement, isYell } from './chatPatterns';

/** Every kind of chat, in the order of the filter row */
export const CHAT_TYPES: Record<ChatType, { label: string; plural: string; color: string }> = {
  say: { label: 'Say', plural: 'says', color: '#cbd5e1' },
  tell: { label: 'Tell', plural: 'tells', color: '#ff79c6' },
  sz: { label: 'SZ', plural: 'SZs', color: '#8be9fd' },
  ooc: { label: 'OOC', plural: 'OOC', color: '#8fa8e8' },
  shout: { label: 'Shout', plural: 'shouts and yells', color: '#f59e0b' },
};
export const CHAT_TYPE_LIST = Object.keys(CHAT_TYPES) as ChatType[];

/** The tag beside a name; plain speech has none */
export function typeTag(msg: ChatMessage): string | null {
  if (msg.type === 'say') return null;
  if (isAnnouncement(msg)) return 'ANNOUNCEMENT';
  return isYell(msg) ? 'YELL' : CHAT_TYPES[msg.type].label.toUpperCase();
}

// "Yasmeen asks Kymber in magic, '", "Gerold says to you, '", "You say to Sibb in common, '"
const SPOKEN_TO_RE =
  /^[^,']+(?:'[^,']+)?? (?:says?|asks?|exclaims?)(?: to)? (?!in \w+,)([\w'-]+(?: [\w'-]+)*?)(?: in \w+)?, ?'/;

const ANNOUNCEMENT_COLOR = '#ffd75f';
export const messageColor = (msg: ChatMessage) =>
  isAnnouncement(msg) ? ANNOUNCEMENT_COLOR : CHAT_TYPES[msg.type].color;

/** Whom the message was said to: "you", a name, or null for everyone there */
export function spokenTo(msg: ChatMessage): string | null {
  if (msg.to) return msg.to;
  if (msg.type === 'tell') return msg.isOwn ? null : 'you';
  if (msg.type !== 'say') return null;
  return msg.raw.match(SPOKEN_TO_RE)?.[1] ?? (msg.directed ? 'you' : null);
}

/** Finds the last name asked for: a view of the whole history asks at every message */
let nameRe: { name: string; re: RegExp } | null = null;
function names(text: string, name: string): boolean {
  if (nameRe?.name !== name)
    nameRe = { name, re: new RegExp(`\\b${name.replace(/[^\w'-]/g, '')}\\b`, 'i') };
  return nameRe.re.test(text);
}

/** Said to the player, or with their name in it */
export function concernsMe(msg: ChatMessage, me: string | null): boolean {
  if (msg.isOwn) return false;
  if (msg.type === 'tell' || msg.type === 'sz' || msg.directed) return true;
  return me != null && names(msg.message, me);
}

/** One kind of chat, what concerns the player, or what goes on with one person */
export type ChatFocus =
  | { kind: 'type'; type: ChatType }
  | { kind: 'me' }
  | { kind: 'person'; name: string };

export interface ChatViewRules {
  filters: ChatFilters;
  /** Shows only this, whatever the filters say */
  focus: ChatFocus | null;
  search: string;
  hideOwn: boolean;
  /** Muted people and gagged NPCs */
  muted: readonly string[];
  hiddenLanguages: string[];
  me: string | null;
}

/** A line to the whole room belongs to a talk with someone who spoke this near to it */
const TALK_MS = 5 * 60_000;

/**
 * What goes on between the player and one person: theirs to the player or to
 * everyone, the player's to them, and what the player said to everyone around
 * the time they spoke, which is mostly the answer.
 */
function talkWith(messages: readonly ChatMessage[], person: string): Set<ChatMessage> {
  const talk = new Set<ChatMessage>();
  const open: ChatMessage[] = [];
  const spoke = new Map<ChatType, number[]>();
  for (const msg of messages) {
    const to = spokenTo(msg)?.toLowerCase() ?? null;
    if (msg.isOwn) {
      if (to === person) talk.add(msg);
      else if (!to && (msg.type === 'say' || msg.type === 'ooc')) open.push(msg);
    } else if (msg.sender.toLowerCase() === person && (!to || to === 'you')) {
      talk.add(msg);
      if (!spoke.has(msg.type)) spoke.set(msg.type, []);
      spoke.get(msg.type)!.push(msg.timestamp.getTime());
    }
  }
  // (Both lists are oldest first)
  const next = new Map<ChatType, number>();
  for (const msg of open) {
    const times = spoke.get(msg.type) ?? [];
    const at = msg.timestamp.getTime();
    let i = next.get(msg.type) ?? 0;
    while (i < times.length && times[i] < at - TALK_MS) i++;
    next.set(msg.type, i);
    if (i < times.length && times[i] <= at + TALK_MS) talk.add(msg);
  }
  return talk;
}

export function visibleChat(messages: ChatMessage[], rules: ChatViewRules): ChatMessage[] {
  const { filters, focus, hideOwn, hiddenLanguages, me } = rules;
  const muted = new Set(rules.muted.map((name) => name.toLowerCase()));
  // "jane bug": each word, in the name or in what was said
  const words = rules.search.toLowerCase().split(/\s+/).filter(Boolean);
  const talk = focus?.kind === 'person' ? talkWith(messages, focus.name.toLowerCase()) : null;
  // (This runs over the whole history at every new message: what needs a word
  // in lower case is only asked where it can matter)
  return messages.filter((msg) => {
    if (talk) {
      // Whoever is muted and whatever is hidden: it was asked for
      if (!talk.has(msg)) return false;
    } else {
      if (focus?.kind === 'type' ? msg.type !== focus.type : !focus && !filters[msg.type])
        return false;
      if (focus?.kind === 'me' && !concernsMe(msg, me)) return false;
      if (hideOwn && msg.isOwn) return false;
      if (muted.size > 0 && muted.has(msg.sender.toLowerCase())) return false;
    }
    if (hiddenLanguages.length > 0 && isHiddenLanguage(msg, hiddenLanguages)) return false;
    if (words.length === 0) return true;
    const text = `${msg.sender} ${(msg.isOwn && msg.to) || ''} ${msg.message}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** "Today", "Yesterday", else the date */
export function dayName(date: Date, now: number): string {
  const key = dayKey(date);
  if (key === dayKey(new Date(now))) return 'Today';
  if (key === dayKey(new Date(now - 86_400_000))) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

/** A name is written again after this long */
const SAME_TURN_MS = 5 * 60_000;

/** Two messages in a row that need the name only once */
export function sameTurn(a: ChatMessage, b: ChatMessage): boolean {
  return (
    a.type === b.type &&
    a.sender === b.sender &&
    a.sender !== 'Unknown' &&
    !!a.isOwn === !!b.isOwn &&
    a.language === b.language &&
    typeTag(a) === typeTag(b) &&
    spokenTo(a) === spokenTo(b) &&
    dayKey(a.timestamp) === dayKey(b.timestamp) &&
    Math.abs(a.timestamp.getTime() - b.timestamp.getTime()) < SAME_TURN_MS
  );
}

export const OWN_NAME_COLOR = '#50fa7b';
/** Easy to tell apart on black, and none close to the green of "You" */
export const NAME_COLORS = [
  '#6cb6ff',
  '#ffb86c',
  '#c9a2ff',
  '#4fd6c8',
  '#ff8f8f',
  '#f3e07a',
  '#f79ad3',
  '#b9c96a',
  '#d9a679',
  '#a7b8d9',
];

/**
 * A color for each speaker: their own (`fixed`: picked by the player, or the
 * game's who list), else one of ten. It stays theirs, and is given so that it
 * looks like none of the last few to speak: that tells the voices apart.
 */
export class SpeakerColors {
  private colors = new Map<string, string>();
  private fixed: ReadonlyMap<string, string> = new Map();
  /** Latest speakers, newest last */
  private recent: string[] = [];
  /** The messages of the last time */
  private learned: readonly ChatMessage[] = [];

  /** Call with the messages oldest first; seen speakers keep their color */
  learn(messages: readonly ChatMessage[], fixed = this.fixed): void {
    const from = sameColors(fixed, this.fixed) ? firstNew(messages, this.learned) : 0;
    this.fixed = fixed;
    this.learned = messages;
    for (let i = from; i < messages.length; i++) {
      const msg = messages[i];
      const name = msg.sender.toLowerCase();
      if (msg.isOwn || name === this.recent[this.recent.length - 1]) continue;
      this.recent = this.recent.filter((n) => n !== name);
      if (!fixed.has(name) && !this.colors.has(name)) this.colors.set(name, this.pick(name));
      this.recent.push(name);
      if (this.recent.length >= NAME_COLORS.length) this.recent.shift();
    }
  }

  of(name: string): string {
    const key = name.toLowerCase();
    return this.fixed.get(key) ?? this.colors.get(key) ?? NAME_COLORS[0];
  }

  private pick(name: string): string {
    let hash = 0;
    for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
    const taken = this.recent.map((n) => this.of(n));
    const from = hash % NAME_COLORS.length;
    const order = [...NAME_COLORS.slice(from), ...NAME_COLORS.slice(0, from)];
    return (
      order.find((c) => !taken.some((t) => looksAlike(c, t))) ??
      order.find((c) => !taken.includes(c)) ??
      order[0]
    );
  }
}

const sameColors = (a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>) =>
  a === b || (a.size === b.size && [...a].every(([name, color]) => b.get(name) === color));

/**
 * Where in `messages` those begin that came after the ones in `before`, of which
 * some may have been dropped since (the history is full, one was deleted). 0
 * when they are not simply more of the same: one was changed (a changed
 * message is a new object), or this is another history.
 */
export function firstNew(messages: readonly ChatMessage[], before: readonly ChatMessage[]): number {
  let at = 0;
  for (let i = 0; i < messages.length; i++) {
    if (at === before.length) return i;
    while (at < before.length && before[at] !== messages[i]) at++;
    if (at === before.length) return 0;
    at++;
  }
  return at === before.length ? messages.length : 0;
}

/** Which name has which color, for as long as the app runs */
export const speakerColors = new SpeakerColors();

/**
 * The newest `max` messages, and as many tells again: a busy room fills the
 * history within days, and must not push out what people told the player.
 */
export function trimChat(messages: ChatMessage[], max: number): ChatMessage[] {
  if (messages.length <= max) return messages;
  let tells = 0;
  for (const m of messages) if (m.type === 'tell') tells++;
  let spareTells = tells - max;
  let spareOthers = messages.length - tells - max;
  if (spareTells <= 0 && spareOthers <= 0) return messages;
  return messages.filter((m) => (m.type === 'tell' ? spareTells-- <= 0 : spareOthers-- <= 0));
}

/** The same message in two files. Not by its number, which can be given anew,
 *  nor by its sender, which can be corrected */
export const savedKey = (m: ChatMessage) => `${m.timestamp.getTime()} ${m.type} ${m.raw}`;

/**
 * The saved history with the messages saved since. A message can be in both
 * (the app stopped while folding them together), and an older version that
 * wrote only the history can have given a number out again.
 */
export function joinRecent(history: ChatMessage[], recent: ChatMessage[]): ChatMessage[] {
  if (recent.length === 0) return history;
  const known = new Set(history.map(savedKey));
  const joined = [...history, ...recent.filter((m) => !known.has(savedKey(m)))];
  if (joined.every((m, i) => i === 0 || m.id > joined[i - 1].id)) return joined;
  return joined
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
    .map((m, i) => ({ ...m, id: i + 1 }));
}
