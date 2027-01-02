/** What an editor holds until it is saved */

import type { Alias } from '../types/alias';
import type { Timer } from '../types/timer';
import type { Trigger } from '../types/trigger';
import { newId, type AutoItem, type AutoKind, type ItemScope } from './automationItems';
import { regexError } from './automationList';
import { charDisplayName } from './panelUtils';

export interface Draft {
  item: AutoItem;
  scope: ItemScope;
  /** Not in the list yet */
  isNew: boolean;
  /** As it was opened, to tell whether anything changed */
  opened: string;
  /** Whose it was when it was opened, for a character's own */
  owner: string | null;
  /** What is typed in "Try it"; null: nothing yet */
  line: string | null;
}

/** All of it but on and off, which act at once */
function print(item: AutoItem, scope: ItemScope): string {
  const { enabled: _on, offWithGroup: _held, updatedAt: _at, ...rest } = item;
  // (Left out and empty are the same)
  const filled = Object.entries(rest).filter(([, value]) => value != null && value !== '');
  return JSON.stringify([scope, filled.sort(([a], [b]) => (a < b ? -1 : 1))]);
}

export function draftOf(
  item: AutoItem,
  scope: ItemScope,
  isNew = false,
  character: string | null = null
): Draft {
  const owner = scope === 'character' && !isNew ? character : null;
  return { item, scope, isNew, opened: print(item, scope), owner, line: null };
}

export function isChanged({ item, scope, opened }: Draft): boolean {
  return print(item, scope) !== opened;
}

/** Why it cannot be saved yet; null when it can */
export function whyNot(
  kind: AutoKind,
  { item, scope, owner }: Draft,
  activeCharacter: string | null
): string | null {
  // (Another character's list does not have it: it would be put there a second time)
  if (owner && owner !== activeCharacter)
    return `It belongs to ${charDisplayName(owner)}, who is not logged in`;
  if (scope === 'character' && !activeCharacter) return 'Log in first: it is for one character';
  if (kind === 'timer') {
    const { name, body, intervalSeconds } = item as Timer;
    if (!name.trim()) return 'Give it a name first';
    if (!(intervalSeconds >= 1)) return 'Once a second is the most often';
    return body.trim() ? null : 'Say what it does first';
  }
  if (kind === 'alias') {
    const { pattern, matchMode, body } = item as Alias;
    if (!pattern.trim()) return 'Say what you type first';
    if (matchMode === 'regex' && regexError(pattern)) return 'The regex cannot be used as it is';
    return body.trim() ? null : 'Say what it does first';
  }
  const { pattern, matchMode, multiLine, endPattern } = item as Trigger;
  if (!pattern.trim()) return 'Say which line first';
  if (matchMode === 'regex' && regexError(pattern)) return 'The regex cannot be used as it is';
  if (!multiLine) return null;
  if (!endPattern?.trim()) return 'Say which line is the last one';
  return regexError(endPattern) ? 'The regex of the last line cannot be used as it is' : null;
}

/** What is put in the list. `live`: how it stands there now, for its switch */
export function toSave(
  kind: AutoKind,
  { item, isNew }: Draft,
  live: AutoItem | undefined
): AutoItem {
  const now = new Date().toISOString();
  const saved: AutoItem = {
    ...item,
    id: item.id || newId(),
    name: item.name?.trim() || undefined,
    group: item.group.trim() || 'General',
    temporary: item.temporary || undefined,
    enabled: live?.enabled ?? item.enabled,
    offWithGroup: live?.offWithGroup,
    createdAt: isNew ? now : item.createdAt,
    updatedAt: now,
  } as AutoItem;
  if (kind === 'timer') return saved;
  const pattern = (saved as Alias).pattern;
  // (A blank at an end can matter in a trigger, never in what is typed)
  if (kind === 'alias') return { ...(saved as Alias), pattern: pattern.trim() };
  const trigger = saved as Trigger;
  return {
    ...trigger,
    pattern: pattern.replace(/^\s+$|\n+$/g, ''),
    replacement: trigger.replacement?.trim() ? trigger.replacement : null,
    multiLine: trigger.multiLine || undefined,
    endPattern: trigger.multiLine ? trigger.endPattern?.trim() : undefined,
  };
}
