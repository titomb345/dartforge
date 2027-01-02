/**
 * What the Aliases, Triggers and Timers lists show: groups, a row's words,
 * what the search finds, and aliases that get in each other's way.
 */

import { canFreeze } from './regexGuard';
import { soundTitle } from './sounds';
import type { Alias } from '../types/alias';
import type { Timer } from '../types/timer';
import type { Trigger } from '../types/trigger';
import {
  groupKey,
  type AutoItem,
  type AutoKind,
  type ItemScope,
  type ItemStore,
} from './automationItems';
import { sayTime, splitCommands } from './commandUtils';

export interface ItemGroup<T extends AutoItem = AutoItem> {
  key: string;
  /** As its members mostly write it */
  label: string;
  items: T[];
}

/** What a row is called: the word typed, or the name, or the pattern */
export function itemTitle(kind: AutoKind, item: AutoItem): string {
  if (kind === 'alias') return (item as Alias).pattern;
  return item.name || (item as Trigger).pattern || '';
}

const byText = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

function groupLabel(items: AutoItem[]): string {
  const spelled = new Map<string, number>();
  for (const { group } of items) {
    const name = group?.trim() || 'General';
    spelled.set(name, (spelled.get(name) ?? 0) + 1);
  }
  const [most] = [...spelled].sort((a, b) => b[1] - a[1])[0];
  return most === most.toLowerCase() ? most.charAt(0).toUpperCase() + most.slice(1) : most;
}

export function groupsOf<T extends AutoItem>(kind: AutoKind, items: T[]): ItemGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = groupKey(item.group);
    const members = groups.get(key);
    if (members) members.push(item);
    else groups.set(key, [item]);
  }
  return [...groups]
    .map(([key, members]) => ({
      key,
      label: groupLabel(members),
      items: members.sort((a, b) => byText.compare(itemTitle(kind, a), itemTitle(kind, b))),
    }))
    .sort((a, b) => byText.compare(a.label, b.label));
}

/** Beside a group's name: how many are on, or how many there are when it is folded */
export function groupState(items: AutoItem[], folded: boolean): string {
  const on = items.filter((i) => i.enabled).length;
  if (on === items.length) return folded ? String(items.length) : '';
  if (on > 0) return `${on} of ${items.length} on`;
  return items.some((i) => i.offWithGroup) ? 'off' : `${items.length} off`;
}

/** Commands on one line, as they could be typed */
export function flatBody(body: string, separator: string): string {
  return splitCommands(body, separator)
    .map((command) => command.trim())
    .filter(Boolean)
    .join(`${separator} `);
}

/** In short, what one does */
export function whatItDoes(kind: AutoKind, item: AutoItem, separator: string): string {
  const parts: string[] = [];
  if (kind === 'trigger') {
    const trigger = item as Trigger;
    if (trigger.gag) parts.push('hidden');
    else if (trigger.replacement) parts.push('other text');
    const sound = trigger.soundName ?? (trigger.soundAlert ? 'chime1' : null);
    if (sound) parts.push(`♪ ${soundTitle(sound)}`);
  }
  if (item.body.trim())
    parts.push(item.bodyMode === 'script' ? 'script' : flatBody(item.body, separator));
  if (parts.length === 0 && kind === 'trigger' && (item as Trigger).highlight) return 'color';
  return parts.join(', ');
}

export const MATCH_WORDS: Record<string, string> = {
  exact: 'is exactly',
  prefix: 'and more after it',
  substring: 'contains',
  regex: 'matches (regex)',
};

/** Everything a row leaves out, for its tooltip */
export function itemHint(kind: AutoKind, item: AutoItem, separator: string): string {
  const lines: string[] = [];
  if (item.name) lines.push(item.name);
  if (kind === 'alias') {
    const { pattern, matchMode } = item as Alias;
    const how = { exact: 'and nothing after it', prefix: 'and more after it', regex: 'regex' };
    lines.push(`When you type: ${pattern} (${how[matchMode]})`);
  } else if (kind === 'trigger') {
    const { pattern, matchMode, multiLine, endPattern, cooldownMs } = item as Trigger;
    lines.push(`When a line ${MATCH_WORDS[matchMode]}: ${pattern}`);
    if (multiLine && endPattern) lines.push(`Until a line matches: ${endPattern}`);
    if (cooldownMs > 0) lines.push(`Then waits ${sayTime(cooldownMs)}`);
  } else lines.push(`Every ${sayTime((item as Timer).intervalSeconds * 1000)}`);
  const does = whatItDoes(kind, item, separator);
  if (does) lines.push(`Does: ${does.length > 300 ? `${does.slice(0, 300)}…` : does}`);
  if (item.temporary) lines.push('Gone when DartForge closes');
  return lines.join('\n');
}

/** The invalid pattern of an item, said so that it can be mended; null when it is fine */
export function patternError(kind: AutoKind, item: AutoItem): string | null {
  if (kind === 'timer') return null;
  const { matchMode, pattern, multiLine, endPattern } = item as Trigger;
  const said = matchMode === 'regex' ? regexError(pattern) : null;
  return said ?? (multiLine && endPattern ? regexError(endPattern) : null);
}

/** The enabled ones that are left out because their regex could freeze the app */
export function leftOut<T extends Alias | Trigger>(items: readonly T[]): T[] {
  const freezes = (pattern?: string) => {
    try {
      return !!pattern && !!new RegExp(pattern) && canFreeze(pattern);
    } catch {
      return false;
    }
  };
  return items.filter((item) => {
    const { enabled, matchMode, pattern, multiLine, endPattern } = item as Trigger;
    return (
      enabled &&
      ((matchMode === 'regex' && freezes(pattern)) || (!!multiLine && freezes(endPattern)))
    );
  });
}

/** Written like a regex, by someone who left the match on plain words */
export function looksRegex(pattern: string): boolean {
  return /\\[wdsbWDSB.()[\]]|\.[*+]|\]\s?[*+]|\([^()\s]*\|[^()]*\)|^\^|\(\?/.test(pattern);
}

/** What is wrong with a regex, as a sentence; null when it can be used */
export function regexError(pattern: string): string | null {
  try {
    new RegExp(pattern, 'i');
    return canFreeze(pattern)
      ? 'This regex could freeze DartForge for good: it has a repeat inside a repeat, like (.*)*, or too many in a row. Take one of them out'
      : null;
  } catch (e) {
    // "Invalid regular expression: /(/i: Unterminated group"
    const why = (e instanceof Error ? e.message : String(e)).replace(/^.*: /, '');
    return `This regex is not valid: ${why}`;
  }
}

const words = (text: string) => text.trim().toLowerCase();

/** The enabled aliases for the same typed words: only the first of them ever runs */
export function rivals(alias: Alias, aliases: readonly Alias[]): Alias[] {
  if (alias.matchMode === 'regex') return [];
  return aliases.filter(
    (a) =>
      a.id !== alias.id &&
      a.enabled &&
      a.matchMode === alias.matchMode &&
      words(a.pattern) === words(alias.pattern)
  );
}

/**
 * The aliases as they would be with `draft` saved, in the order they are asked:
 * one that was there keeps its place, a new or moved one is the last of its scope.
 */
export function withDraft(
  draft: Alias,
  scope: ItemScope,
  { character, global }: Pick<ItemStore<Alias>, 'character' | 'global'>
): Alias[] {
  const put = (map: Record<string, Alias>, to: ItemScope): Alias[] => {
    if (to !== scope) return Object.values(map).filter((a) => a.id !== draft.id);
    return Object.values({ ...map, [draft.id]: draft });
  };
  return [...put(character, 'character'), ...put(global, 'global')];
}

/** Per alias, how many enabled ones there are for its words, when more than one */
export function clashes(aliases: readonly Alias[]): Map<string, number> {
  const same = new Map<string, string[]>();
  for (const a of aliases) {
    if (!a.enabled || a.matchMode === 'regex') continue;
    const key = `${a.matchMode} ${words(a.pattern)}`;
    same.set(key, [...(same.get(key) ?? []), a.id]);
  }
  const out = new Map<string, number>();
  for (const ids of same.values())
    if (ids.length > 1) for (const id of ids) out.set(id, ids.length);
  return out;
}

/** Name, pattern and commands; a group's name finds all of it */
export function matchesSearch(item: AutoItem, search: string): boolean {
  const wanted = words(search);
  if (!wanted) return true;
  const { pattern = '', endPattern = '', replacement } = item as Partial<Trigger>;
  return (
    [item.name ?? '', pattern, endPattern, replacement ?? '', item.body].some((text) =>
      text.toLowerCase().includes(wanted)
    ) || groupKey(item.group).startsWith(wanted)
  );
}

/** A long text from a little before the match on, so that the match can be seen */
export function fromMatch(text: string, search: string): string {
  const at = text.toLowerCase().indexOf(words(search));
  return at > 18 ? `… ${text.slice(at - 6)}` : text;
}

/** The text cut at each match: every second part is one */
export function cutAtMatches(text: string, search: string): string[] {
  const wanted = words(search);
  if (!wanted) return [text];
  const lower = text.toLowerCase();
  const parts: string[] = [];
  let from = 0;
  for (let at = lower.indexOf(wanted); at >= 0; at = lower.indexOf(wanted, from)) {
    parts.push(text.slice(from, at), text.slice(at, at + wanted.length));
    from = at + wanted.length;
  }
  parts.push(text.slice(from));
  return parts;
}
