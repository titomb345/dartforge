import { useCallback, useEffect, useRef, useState } from 'react';
import type { Alias } from '../types/alias';
import type { ChatFilters, ChatMessage } from '../types/chat';
import type { Trigger } from '../types/trigger';
import { switched, type ItemStore } from '../lib/automationItems';
import { speakerColors } from '../lib/chatView';
import {
  itemFromPhone,
  phoneItem,
  PHONE_CHAT_MAX,
  type Ask,
  type News,
  type PhoneAutomation,
  type PhoneChatMessage,
  type PhoneChatRules,
  type PhoneKind,
  type PhoneMapLook,
  type PhoneMapState,
} from '../lib/companion';
import { MapTeller } from '../lib/mapNews';
import { useLatestRef } from './useLatestRef';
import type { MapTrackerActions, MapTrackerState } from './useMapTracker';

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
type Listen = (event: string, handler: (e: { payload: unknown }) => void) => Promise<() => void>;

/** The maps are gone through at most this often, however fast the player walks */
const MAP_EVERY_MS = 1000;

export interface CompanionPageApp {
  /** Null outside the desktop app */
  invoke: Invoke | null;
  listen: Listen | null;
  /** Phones connected now */
  clients: number;
  character: string | null;
  chat: {
    messages: ChatMessage[];
    filters: ChatFilters;
    hideOwn: boolean;
    muted: string[];
    hiddenLanguages: string[];
    hour12: boolean;
    /** Colors of names that are not left to the rotation */
    fixedColors: ReadonlyMap<string, string>;
    /** Those have been read */
    colorsReady: boolean;
  };
  map: MapTrackerState & MapTrackerActions;
  mapLook: PhoneMapLook;
  aliases: ItemStore<Alias>;
  triggers: ItemStore<Trigger>;
  separator: string;
  onCounter: (id: string, act: 'toggle' | 'clear' | 'undo') => void;
  onRunning: (id: string) => void;
  onMacro: (id: string) => void;
}

/**
 * The app's side of the Mobile Companion's panels: chat, map, aliases and
 * triggers. Everything is only told while a phone is there to hear it.
 * Returns a number that goes up when a page connects: what is told by itself
 * (the counters, the clock) is told again then.
 */
export function useCompanionPage(app: CompanionPageApp): number {
  const appRef = useLatestRef(app);
  const { invoke, listen, clients, character, chat, map } = app;
  const [hellos, setHellos] = useState(0);
  const [shows, setShows] = useState({ map: false, automation: false });

  const news = useCallback(
    <K extends keyof News>(key: K, data: News[K]) =>
      void appRef.current.invoke?.('broadcast_companion_news', { key, data }),
    [appRef]
  );

  // Nobody there: the next one asks for what it shows
  const anyone = clients > 0;
  useEffect(() => {
    if (!anyone) setShows({ map: false, automation: false });
  }, [anyone]);

  // ── Chat ──────────────────────────────────────────────────────────
  const { messages, filters, hideOwn, muted, hiddenLanguages, hour12 } = chat;
  const { fixedColors, colorsReady } = chat;
  /** What the pages have: the messages themselves, to tell a changed one */
  const toldRef = useRef<{ last: ChatMessage[]; hellos: number; colors: unknown } | null>(null);
  useEffect(() => {
    if (!anyone || !colorsReady) {
      toldRef.current = null;
      return;
    }
    speakerColors.learn(messages, fixedColors);
    const last = messages.slice(-PHONE_CHAT_MAX);
    const told = toldRef.current;
    toldRef.current = { last, hellos, colors: fixedColors };
    // Only new ones at the end? (The oldest fall off at the front meanwhile)
    const before = told?.last ?? [];
    const from = before.length > 0 ? last.lastIndexOf(before[before.length - 1]) + 1 : 0;
    const added =
      told?.hellos === hellos &&
      told.colors === fixedColors &&
      from > 0 &&
      last.slice(0, from).every((m, i) => m === before[before.length - from + i]);
    const rules: PhoneChatRules = {
      filters,
      hideOwn,
      muted,
      hiddenLanguages,
      me: character,
      hour12,
    };
    news('chat', {
      whole: !added,
      rules,
      messages: (added ? last.slice(from) : last).map(
        ({ timestamp, ...m }): PhoneChatMessage => ({
          ...m,
          at: timestamp.getTime(),
          color: speakerColors.of(m.sender),
        })
      ),
    });
  }, [
    anyone,
    hellos,
    messages,
    filters,
    hideOwn,
    muted,
    hiddenLanguages,
    hour12,
    fixedColors,
    colorsReady,
    character,
    news,
  ]);

  // ── Map ───────────────────────────────────────────────────────────
  const [teller] = useState(() => new MapTeller());
  /** 0: a page waits for it */
  const mapToldAt = useRef(0);
  /** One of them has none of it, or missed something */
  const wholeMapRef = useRef(true);
  /** Goes up when a page wants what is shown to be told now */
  const [asks, setAsks] = useState(0);
  const { version } = map;
  useEffect(() => {
    if (!anyone || !shows.map || !invoke) return;
    const tell = () => {
      const { getStores } = appRef.current.map;
      const { hexes, towns } = getStores();
      const data = teller.tell(hexes, towns, wholeMapRef.current);
      wholeMapRef.current = false;
      mapToldAt.current = Date.now();
      if (data) void invoke('broadcast_companion_news', { key: 'map', data });
    };
    const wait = mapToldAt.current === 0 ? 0 : mapToldAt.current + MAP_EVERY_MS - Date.now();
    if (wait <= 0) {
      tell();
      return;
    }
    const timer = setTimeout(tell, wait);
    return () => clearTimeout(timer);
  }, [anyone, shows.map, version, asks, teller, invoke, appRef]);

  // Where the player is, and the walk under way: small, and at once
  const place: PhoneMapState = {
    currentPos: map.currentPos,
    cellCount: map.cellCount,
    visitedCount: map.visitedCount,
    islandCount: map.islandCount,
    lost: map.lost,
    indoors: map.indoors,
    walking: map.walking,
    town: map.town,
    townCount: map.townCount,
    townLost: map.townLost,
    townActive: map.townActive,
    townWalking: map.townWalking,
    traveling: map.traveling,
    stoppedWalk: map.stoppedWalk,
    look: app.mapLook,
  };
  const placeText = anyone && shows.map ? JSON.stringify(place) : '';
  useEffect(() => {
    if (!placeText) return;
    void invoke?.('broadcast_companion_news', { key: 'place', data: JSON.parse(placeText) });
  }, [placeText, asks, invoke]);

  // ── Aliases and triggers ──────────────────────────────────────────
  const { aliases, triggers, separator } = app;
  const { merged: aliasList, character: ownAliases } = aliases;
  const { merged: triggerList, character: ownTriggers } = triggers;
  useEffect(() => {
    if (!anyone || !shows.automation) return;
    const data: PhoneAutomation = {
      items: [
        ...aliasList.map((a) => phoneItem('alias', a, a.id in ownAliases ? 'character' : 'global')),
        ...triggerList.map((t) =>
          phoneItem('trigger', t, t.id in ownTriggers ? 'character' : 'global')
        ),
      ],
      separator,
      character,
    };
    void invoke?.('broadcast_companion_news', { key: 'automation', data });
  }, [
    anyone,
    shows.automation,
    asks,
    aliasList,
    ownAliases,
    triggerList,
    ownTriggers,
    separator,
    character,
    invoke,
  ]);

  /** The ids that new ones of a page got, by the page's key for them */
  const savedRef = useRef(new Map<string, string>());

  // ── What the page asks ────────────────────────────────────────────
  useEffect(() => {
    if (!listen) return;
    const tellNow = (wholeMap: boolean) => {
      if (wholeMap) wholeMapRef.current = true;
      mapToldAt.current = 0;
      setAsks((n) => n + 1);
    };
    const answer = (ask: Ask) => {
      const now = appRef.current;
      const store = (kind: PhoneKind) =>
        (kind === 'alias' ? now.aliases : now.triggers) as ItemStore<Alias | Trigger>;
      switch (ask.do) {
        case 'hello':
          setHellos((n) => n + 1);
          return;
        case 'show':
          if (ask.what === 'map' || ask.what === 'automation')
            setShows((s) => ({ ...s, [ask.what]: ask.on === true }));
          // (Another page may show it already: this one has nothing of it)
          if (ask.on === true) tellNow(ask.what === 'map' && ask.have !== teller.last);
          // (Another phone may still show it, and asks again then)
          if (ask.on !== true) news('hidden', ask.what);
          return;
        case 'wholeMap':
          tellNow(true);
          return;
        case 'walkToHex':
          now.map.walkTo(Number(ask.q), Number(ask.r), Number(ask.island));
          return;
        case 'walkToRoom':
          now.map.walkToRoom(Number(ask.townId), Number(ask.roomId));
          return;
        case 'resumeWalk':
          now.map.resumeWalk();
          return;
        case 'forgetWalk':
          now.map.forgetStoppedWalk();
          return;
        case 'stopWalk':
          if (now.map.traveling) now.map.cancelTravel();
          else {
            now.map.cancelTownWalk();
            now.map.cancelWalk();
          }
          return;
        case 'search':
          news('search', { n: ask.n, result: now.map.searchRooms(String(ask.text)) });
          return;
        case 'counter':
          now.onCounter(ask.id, ask.act);
          return;
        case 'running':
          now.onRunning(String(ask.id));
          return;
        case 'macro':
          now.onMacro(String(ask.id));
          return;
        case 'switch':
          store(ask.kind).change([ask.id], (item) => switched(item, ask.on === true));
          return;
        case 'remove':
          store(ask.kind).remove([ask.id]);
          return;
        case 'save': {
          const { kind, n, fields, key } = ask;
          if (kind !== 'alias' && kind !== 'trigger') return;
          const items = store(kind);
          // (A new one may have been saved at the try before, just now even)
          const before = ask.id === null && key ? savedRef.current.get(key) : undefined;
          const id = ask.id ?? before ?? null;
          const was = id === null ? null : (items.merged.find((i) => i.id === id) ?? null);
          if (ask.id !== null && !was) {
            news('saved', { n, id, why: 'It is not there any more' });
            return;
          }
          const scope = was
            ? was.id in items.character
              ? 'character'
              : 'global'
            : ask.scope === 'character'
              ? 'character'
              : 'global';
          const { item, why } = itemFromPhone(kind, was, scope, fields, now.character);
          if (item && before) item.id = before;
          if (item) items.put(item, scope);
          if (item && ask.id === null && key) savedRef.current.set(key, item.id);
          news('saved', { n, id: item?.id ?? id, why });
        }
      }
    };
    let gone = false;
    let unlisten: (() => void) | null = null;
    void listen('companion:ask', (e) => {
      try {
        answer(e.payload as Ask);
      } catch (error) {
        console.error('The phone asked for something odd:', error);
      }
    }).then((fn) => {
      if (gone) fn();
      else unlisten = fn;
    });
    return () => {
      gone = true;
      unlisten?.();
    };
  }, [listen, appRef, news, teller]);

  return hellos;
}
