/** Session logs as their window shows them: the list by day, and what kind of line each is */

import { matchChatLine } from './chatPatterns';
import { cleanLine } from './lineUtils';
import { GMCP_PREFIX, SENT_PREFIX, TYPED_PREFIX } from './sessionLog';
import { matchSkillLine } from './skillPatterns';

export interface LogEntry {
  filename: string;
  size: number;
  start: Date;
  end: Date;
  character: string | null;
}

/** What storage.rs tells of a log */
export interface LogFile {
  filename: string;
  size: number;
  modified: string;
}
export interface LogFacts {
  filename: string;
  start: string | null;
  end: string | null;
  character: string | null;
}

/** "2026-12-25 8:45:31 AM" or "2026-12-25 20:45:31", in local time */
export function readStamp(stamp: string | null): Date | null {
  const m = /^(\d+)-(\d+)-(\d+) (\d+):(\d+):(\d+)(?: ([AP])M)?$/.exec(stamp ?? '');
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const hour = m[7] ? (h % 12) + (m[7] === 'P' ? 12 : 0) : h;
  return new Date(y, mo - 1, d, hour, mi, s);
}

/** A log's name holds its start, in world time: "session_2026-12-25T15-45-29-253.log" */
function startInName(filename: string): Date | null {
  const m = /(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)/.exec(filename);
  return m && new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`);
}

export function logEntries(files: readonly LogFile[], facts: readonly LogFacts[]): LogEntry[] {
  const known = new Map(facts.map((f) => [f.filename, f]));
  return files
    .map(({ filename, size, modified }) => {
      const f = known.get(filename);
      const last = new Date(modified);
      const start = readStamp(f?.start ?? null) ?? startInName(filename) ?? last;
      const end = readStamp(f?.end ?? null) ?? last;
      return { filename, size, start, end, character: f?.character ?? null };
    })
    .sort((a, b) => b.start.getTime() - a.start.getTime());
}

const DAY = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysAgo = (d: Date, now: Date) => Math.round((midnight(now) - midnight(d)) / DAY);
const month = (d: Date, now: Date) =>
  d.toLocaleDateString('en-US', {
    month: 'long',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });

/** "Today", "Yesterday", "Tuesday, Dec 22", "Last week", "Earlier in December", "November" */
export function dayGroup(d: Date, now: Date): string {
  const ago = daysAgo(d, now);
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  if (ago < 7)
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  if (ago < 14) return 'Last week';
  const same = d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  return same ? `Earlier in ${month(d, now)}` : month(d, now);
}

/** Are the logs of this group of one day? Else each says its day too */
export const isOneDay = (d: Date, now: Date) => daysAgo(d, now) < 7;

export function groupLogs(logs: readonly LogEntry[], now: Date) {
  const groups: { name: string; oneDay: boolean; logs: LogEntry[] }[] = [];
  for (const log of logs) {
    const name = dayGroup(log.start, now);
    const last = groups[groups.length - 1];
    if (last?.name === name) last.logs.push(log);
    else groups.push({ name, oneDay: isOneDay(log.start, now), logs: [log] });
  }
  return groups;
}

export const sayClock = (d: Date) =>
  d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const sayShortDay = (d: Date) =>
  d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** "Today, 3:10 PM" */
export function sayStart(d: Date, now: Date): string {
  const day = isOneDay(d, now)
    ? dayGroup(d, now)
    : `${sayShortDay(d)}${d.getFullYear() === now.getFullYear() ? '' : `, ${d.getFullYear()}`}`;
  return `${day}, ${sayClock(d)}`;
}

/** "48 min", "1 h 05" */
export function sayLength(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const rest = min % 60;
  return `${Math.floor(min / 60)} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`;
}

export type LineKind = 'text' | 'typed' | 'improve' | 'tell' | 'chat' | 'need';

export interface LogLine {
  /** Its line in the file, from 1 */
  at: number;
  /** As the log has it */
  stamp: string;
  kind: LineKind;
  text: string;
  /** Somebody else's tell */
  toMe: boolean;
}

const LINE = /^\[(\d[^\]]*)\] ?(.*)$/;
const NEED = /^You are (?:\w+ )?(?:hungry|thirsty|starving|dehydrated|dying of)/;

export function readLogLine(raw: string, at: number): LogLine | null {
  const m = LINE.exec(raw);
  const stamp = m ? m[1] : '';
  const body = m ? m[2] : raw;
  if (body.startsWith(GMCP_PREFIX) || body.startsWith(SENT_PREFIX)) return null;
  const line = (kind: LineKind, text: string, toMe = false) => ({ at, stamp, kind, text, toMe });
  if (body.startsWith(TYPED_PREFIX)) return line('typed', body.slice(TYPED_PREFIX.length));
  // (A prompt before a line is the game's, and so are those of the oldest logs)
  const text = body.replace(/^(?:> ?)+/, '').replace(/\s+$/, '');
  if (!text) return null;
  const clean = cleanLine(text);
  if (clean.startsWith('* You think')) {
    const type = matchSkillLine(clean)?.type;
    if (type === 'self-improve' || type === 'pet-improve') return line('improve', text);
  }
  if (clean.endsWith("'") || clean.startsWith('[ann') || clean.endsWith("'.")) {
    const chat = matchChatLine(clean, null);
    if (chat)
      return chat.type === 'tell' || chat.type === 'sz'
        ? line('tell', text, !chat.isOwn)
        : line('chat', text);
  }
  return line(NEED.test(clean) ? 'need' : 'text', text);
}

export const readLog = (raw: readonly string[]): LogLine[] =>
  raw.flatMap((line, n) => readLogLine(line, n + 1) ?? []);

export type LogFilter = 'all' | 'typed' | 'chat' | 'improve';
export const LOG_FILTERS: readonly { value: LogFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'typed', label: 'What I typed' },
  { value: 'chat', label: 'Chat' },
  { value: 'improve', label: 'Improves' },
];
export const passes = (line: LogLine, filter: LogFilter) =>
  filter === 'all' || line.kind === filter || (filter === 'chat' && line.kind === 'tell');

export function sayCounts(lines: readonly LogLine[]): string {
  let typed = 0;
  let improves = 0;
  let tells = 0;
  for (const l of lines) {
    if (l.kind === 'typed' && l.text.trim()) typed++;
    else if (l.kind === 'improve') improves++;
    else if (l.toMe) tells++;
  }
  const some = (n: number, one: string) =>
    n > 0 ? [`${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`] : [];
  return [...some(typed, 'command'), ...some(improves, 'improve'), ...some(tells, 'tell')].join(
    ', '
  );
}

/** "3:10 PM" of "2026-12-25 3:10:09 PM" */
export const minuteOf = (stamp: string) => {
  const m = /(\d+:\d\d):\d\d( [AP]M)?/.exec(stamp);
  return m ? m[1] + (m[2] ?? '') : '';
};
/** "Friday, Dec 25" where a log goes on after midnight */
export function newDay(stamp: string, before: string): string | null {
  if (!stamp || !before || stamp.slice(0, 10) === before.slice(0, 10)) return null;
  const d = readStamp(stamp);
  return d && d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

/** The login's prompt is not searched: "sword" would find it in every log */
export const isSearched = (line: LogLine) => !line.text.endsWith('Password:');

/** What is searched for, to mark it. Null: nothing, or no pattern JavaScript knows */
export function searchPattern(search: string, regex: boolean): RegExp | null {
  const text = search.trim();
  if (!text) return null;
  try {
    return new RegExp(regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  } catch {
    return null;
  }
}

/** The text cut at what is found: every second part is a find */
export function cutAt(text: string, pattern: RegExp | null): string[] {
  if (!pattern) return [text];
  const parts: string[] = [];
  let from = 0;
  for (const m of text.matchAll(pattern)) {
    if (!m[0]) continue;
    parts.push(text.slice(from, m.index), m[0]);
    from = m.index + m[0].length;
  }
  return [...parts, text.slice(from)];
}

/** Rows a line takes in `columns` letters: near enough to place what is not on the page */
export const rowsOf = (text: string, columns: number) =>
  Math.max(1, Math.ceil(text.length / Math.max(20, columns)));
