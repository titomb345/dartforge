/**
 * What the Mobile Companion's page (src/companion) and the app say to each
 * other about the panels. Commands for the game go as plain text; `Ask` is
 * everything else. The app answers with `state` (kept, and told again to a
 * page that comes later) or `news` (told once).
 */

import type { Alias } from '../types/alias';
import type { ChatFilters, ChatMessage } from '../types/chat';
import type { CounterStatus, ImproveCounter } from '../types/counter';
import type { Macro, QuickButton } from '../types';
import { hotkeyToString } from '../types/macro';
import type { Trigger } from '../types/trigger';
import type { MapTrackerState } from '../hooks/useMapTracker';
import type { Belief } from './alignmentPatterns';
import type { StatusReadoutKey } from '../components/SortableStatusBar';
import type { RoomSearchResult } from './roomSearch';
import type { RunningThing } from './runningThings';
import { draftOf, toSave, whyNot } from './automationDraft';
import { newAlias, newTrigger, type ItemScope } from './automationItems';
import { pastPeriods } from './counterPeriods';
import { quickButtonFace, splitLabel } from './quickButtons';

// ── What the page asks ──────────────────────────────────────────────

/** Aliases and triggers; timers are left to the computer */
export type PhoneKind = 'alias' | 'trigger';

/** What the page's editor can change of an alias or a trigger */
export interface PhoneItemFields {
  name: string;
  pattern: string;
  matchMode: string;
  /** Left out for a script: those are written on the computer */
  body?: string;
  soundName?: string | null;
  gag?: boolean;
}

export type Ask =
  /** A page has just connected */
  | { do: 'hello' }
  /** The map or the automation lists are on the page, or no longer. `have`: how
   *  new the map is that the page still has (MapNews.n) */
  | { do: 'show'; what: 'map' | 'automation'; on: boolean; have?: number }
  /** Something of the map was missed */
  | { do: 'wholeMap' }
  | { do: 'walkToHex'; q: number; r: number; island: number }
  | { do: 'walkToRoom'; townId: number; roomId: number }
  | { do: 'stopWalk' }
  | { do: 'resumeWalk' }
  | { do: 'forgetWalk' }
  | { do: 'search'; n: number; text: string }
  /** A key of the page's keyboard that a macro has */
  | { do: 'macro'; id: string }
  /** Stop something that runs by itself (or change it: see its `act`) */
  | { do: 'running'; id: string }
  | { do: 'counter'; id: string; act: 'toggle' | 'clear' | 'undo' }
  | { do: 'switch'; kind: PhoneKind; id: string; on: boolean }
  | {
      do: 'save';
      n: number;
      kind: PhoneKind;
      /** Null: a new one */
      id: string | null;
      scope: ItemScope;
      /** Of a new one, the same at each try: an answer can get lost */
      key?: string;
      fields: PhoneItemFields;
    }
  | { do: 'remove'; kind: PhoneKind; id: string };

// ── What the app tells ──────────────────────────────────────────────

export interface PhoneChat {
  /** All there is, or only what came since */
  whole: boolean;
  messages: PhoneChatMessage[];
  rules: PhoneChatRules;
}
/** A message as it is stored, its time as a number and its speaker's color with it */
export type PhoneChatMessage = Omit<ChatMessage, 'timestamp'> & { at: number; color: string };
export interface PhoneChatRules {
  filters: ChatFilters;
  hideOwn: boolean;
  muted: string[];
  hiddenLanguages: string[];
  me: string | null;
  hour12: boolean;
}
/** Messages a page gets when it connects */
export const PHONE_CHAT_MAX = 400;

export interface PhoneCounter {
  id: string;
  name: string;
  status: CounterStatus;
  totalImps: number;
  perHour: number;
  active: boolean;
  /** Time counted when this was told (the page counts on by itself) */
  elapsedMs: number;
  minutes: number;
  /** Improves of the past periods, oldest first */
  past: number[];
  /** This period's, null when none is open */
  now: number | null;
  /** When this period ends, in time still to be counted */
  leftMs: number;
  skills: { skill: string; count: number }[];
  /** What clearing took, to be had back */
  cleared: number | null;
}
/** Bars there is room for on a page */
const PHONE_PERIODS = 40;

/** What the player set the computer's maps to show */
export interface PhoneMapLook {
  terrainArt: boolean;
  fog: boolean;
  roomLabels: boolean;
}
/** The part of the map's state the page draws from */
export type PhoneMapState = Omit<MapTrackerState, 'version'> & { look: PhoneMapLook };

export interface PhoneItem {
  kind: PhoneKind;
  id: string;
  scope: ItemScope;
  name: string;
  pattern: string;
  matchMode: string;
  /** Empty for a script: its text stays on the computer */
  body: string;
  script: boolean;
  enabled: boolean;
  group: string;
  soundName: string | null;
  gag: boolean;
  /** A trigger over several lines, which the page does not edit */
  multiLine: boolean;
}
export interface PhoneAutomation {
  items: PhoneItem[];
  separator: string;
  /** Whose the lists are; null: nobody is logged in */
  character: string | null;
}

export type News = {
  chat: PhoneChat;
  search: { n: number; result: RoomSearchResult };
  saved: { n: number; id: string | null; why: string | null };
  /** A page is done with this: one that still shows it says so */
  hidden: 'map' | 'automation';
};

export interface PhoneVital {
  key: StatusReadoutKey;
  label: string;
  color: string;
  danger: boolean;
  belief: Belief | null;
  /** Shown as its icon alone on the computer */
  small: boolean;
  /** The game's lines about it are hidden: its icon is an outline */
  hidden: boolean;
  /** 0: as good as it gets */
  severity: number;
}

export interface PhoneButton {
  id: string;
  label: string;
  /** "Announce" and "off", for a toggle whose label says both */
  parts: [name: string, value: string] | null;
  color: string;
  enabled: boolean;
  toggle: boolean;
  on: boolean;
}

/** A macro, for a page with a real keyboard: its key as hotkeyToString has it */
export interface PhoneMacro {
  id: string;
  key: string;
}

/** Something that runs by itself, as a chip on the computer tells it */
export type PhoneRunning = Omit<RunningThing, 'at' | 'busy' | 'run'> & {
  /** Until it goes off, when this was told: a phone's clock may be off */
  leftMs: number | null;
};

/** Commands wait until an action is over */
export interface PhoneWaiting {
  /** What is being done: "Casting" */
  label: string;
  /** The first to go out */
  next: string[];
  count: number;
}
/** Of the commands that wait, named on the page's line */
export const PHONE_WAITING_SHOWN = 2;

export interface PhoneWho {
  players: PhonePlayer[];
  totalEstimated: number | null;
  activeThisMonth: number | null;
  activeToday: number | null;
}
interface Drawn {
  text: string;
  color?: string | null;
  bg?: string | null;
}
export interface PhonePlayer {
  name: string;
  guild: string | null;
  knownAs: string | null;
  likelyFlag: string | null;
  flag: Drawn[] | null;
  state: string;
  color: string | null;
  isTitle: boolean;
  drawn: Drawn[] | null;
}

// ── Put together by the app ─────────────────────────────────────────

export function phoneButton(btn: QuickButton, getVariable: (name: string) => string): PhoneButton {
  const { label, color, step } = quickButtonFace(btn, getVariable);
  return {
    id: btn.id,
    label,
    parts: step === null ? null : splitLabel(label),
    color,
    enabled: btn.enabled,
    toggle: step !== null,
    on: !!step,
  };
}

export const phoneMacros = (macros: readonly Macro[]): PhoneMacro[] =>
  macros.filter((m) => m.enabled).map((m) => ({ id: m.id, key: hotkeyToString(m.hotkey) }));

export const phoneRunning = (
  { at, busy: _busy, run: _run, ...thing }: RunningThing,
  now: number
): PhoneRunning => ({ ...thing, leftMs: at === null ? null : at - now });

export function phoneCounter(
  c: ImproveCounter,
  elapsedMs: number,
  minutes: number,
  active: boolean
): PhoneCounter {
  const periodMs = minutes * 60_000;
  const open = c.status !== 'stopped' && c.periodStartActiveMs != null;
  const inPeriod = open ? elapsedMs - (c.periodStartActiveMs ?? 0) : 0;
  const perHour = elapsedMs > 0 ? c.totalImps / (elapsedMs / 3_600_000) : 0;
  return {
    id: c.id,
    name: c.name,
    status: c.status,
    totalImps: c.totalImps,
    perHour: Math.round(perHour * 10) / 10,
    active,
    elapsedMs,
    minutes,
    past: pastPeriods(c, minutes).slice(-PHONE_PERIODS),
    now: open ? c.impsInCurrentPeriod : null,
    leftMs: periodMs - Math.min(Math.max(0, inPeriod), periodMs),
    skills: Object.entries(c.skills)
      .map(([skill, count]) => ({ skill, count }))
      .sort((a, b) => b.count - a.count),
    cleared: c.cleared?.totalImps ?? null,
  };
}

export function phoneItem(kind: PhoneKind, item: Alias | Trigger, scope: ItemScope): PhoneItem {
  const trigger = kind === 'trigger' ? (item as Trigger) : null;
  const script = item.bodyMode === 'script';
  return {
    kind,
    id: item.id,
    scope,
    name: item.name ?? '',
    pattern: item.pattern,
    matchMode: item.matchMode,
    body: script ? '' : item.body,
    script,
    enabled: item.enabled,
    group: item.group,
    soundName: trigger ? (trigger.soundName ?? (trigger.soundAlert ? 'chime1' : null)) : null,
    gag: trigger?.gag ?? false,
    multiLine: !!trigger?.multiLine,
  };
}

const MATCH_MODES = {
  alias: ['prefix', 'exact', 'regex'],
  trigger: ['substring', 'exact', 'regex'],
} as const;
const text = (value: unknown, was: string): string => (typeof value === 'string' ? value : was);

/**
 * What the page's editor sends, put into the item it is of (`was`; null: a new
 * one). Only what that editor shows can change, and never a script: the page
 * may be anyone's on the home network.
 */
export function itemFromPhone(
  kind: PhoneKind,
  was: Alias | Trigger | null,
  scope: ItemScope,
  fields: PhoneItemFields,
  character: string | null
): { item: Alias | Trigger; why: null } | { item: null; why: string } {
  const item = { ...(was ?? (kind === 'alias' ? newAlias() : newTrigger())) } as Alias | Trigger;
  item.name = text(fields.name, item.name ?? '');
  item.pattern = text(fields.pattern, item.pattern);
  const mode = (MATCH_MODES[kind] as readonly string[]).find((m) => m === fields.matchMode);
  if (mode) item.matchMode = mode as typeof item.matchMode;
  if (item.bodyMode !== 'script') item.body = text(fields.body, item.body);
  if (kind === 'trigger') {
    const trigger = item as Trigger;
    if (typeof fields.gag === 'boolean') trigger.gag = fields.gag;
    if (fields.soundName !== undefined) {
      trigger.soundName = typeof fields.soundName === 'string' ? fields.soundName : null;
      trigger.soundAlert = undefined;
    }
  }
  const draft = draftOf(item, scope, !was, character);
  const why = whyNot(kind, draft, character);
  if (why) return { item: null, why };
  return { item: toSave(kind, draft, was ?? undefined) as Alias | Trigger, why: null };
}
