import type { Alias } from '../types/alias';
import type { Timer } from '../types/timer';
import type { Trigger } from '../types/trigger';

/** Aliases, triggers and timers: three lists that are kept, grouped and switched alike */
export type AutoKind = 'alias' | 'trigger' | 'timer';
export type AutoItem = Alias | Trigger | Timer;
/** One character's own, or for all of them */
export type ItemScope = 'character' | 'global';

/** One of the three lists, as the app holds it (see useItems) */
export interface ItemStore<T extends AutoItem = AutoItem> {
  character: Record<string, T>;
  global: Record<string, T>;
  /** The character's first: they go before everyone's */
  merged: T[];
  /** Adds one, or puts it over the one with its id, wherever that stands */
  put: (item: T, scope: ItemScope) => void;
  change: (ids: string[], change: (item: T) => T) => void;
  remove: (ids: string[]) => void;
}

export function newId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const blank = () => {
  const now = new Date().toISOString();
  return { id: '', body: '', enabled: true, group: 'General', createdAt: now, updatedAt: now };
};

export const newAlias = (): Alias => ({ ...blank(), pattern: '', matchMode: 'prefix' });
export const newTimer = (): Timer => ({ ...blank(), name: '', intervalSeconds: 30 });
export const newTrigger = (): Trigger => ({
  ...blank(),
  pattern: '',
  matchMode: 'substring',
  cooldownMs: 0,
  gag: false,
  highlight: null,
});

/** Groups are the same whatever their capitals; none is "General" */
export function groupKey(group: string | undefined): string {
  return (group ?? '').trim().toLowerCase() || 'general';
}

/** Switched by itself: its group no longer has a say in it */
export function switched<T extends AutoItem>(item: T, on: boolean): T {
  if (item.enabled === on && !item.offWithGroup) return item;
  return {
    ...item,
    enabled: on,
    offWithGroup: undefined,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * What switching a group does to each of its members. Off remembers who was
 * on, and on brings back only those; with nobody remembered, or when a script
 * asks for `all`, everyone comes on.
 */
export function groupSwitch<T extends AutoItem>(
  members: T[],
  on: boolean,
  all = false
): (item: T) => T {
  if (!on) {
    // (Only who is on now is remembered; from an earlier time, only when nobody is)
    const anew = members.some((m) => m.enabled);
    return (item) =>
      item.enabled
        ? { ...switched(item, false), offWithGroup: true }
        : anew
          ? switched(item, false)
          : item;
  }
  const some = !all && members.some((m) => m.offWithGroup);
  return (item) => (!some || item.offWithGroup ? switched(item, true) : item);
}

/** For scripts: the first of that name not already so */
export function switchByName<T extends AutoItem>(
  store: ItemStore<T>,
  name: string,
  on: boolean
): void {
  const wanted = name.toLowerCase();
  const named = store.merged.filter((i) => (i.name ?? '').toLowerCase() === wanted);
  // (The list can be behind what the script just did, so the only one is always told)
  const item = named.length === 1 ? named[0] : named.find((i) => i.enabled !== on);
  if (item) store.change([item.id], (i) => switched(i, on));
}

/** For scripts: everything in the group */
export function switchGroupByName<T extends AutoItem>(
  store: ItemStore<T>,
  group: string,
  on: boolean
): void {
  const members = store.merged.filter((i) => groupKey(i.group) === groupKey(group));
  store.change(
    members.map((m) => m.id),
    groupSwitch(members, on, true)
  );
}
