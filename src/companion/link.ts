/**
 * The connection to the app on the computer, and all it has told this page.
 * What the page shows is read with `useTold`; the game's text goes to the
 * screen and the sounds to the speaker as they come.
 */

import { useRef, useSyncExternalStore } from 'react';
import type {
  Ask,
  News,
  PhoneAutomation,
  PhoneButton,
  PhoneChatRules,
  PhoneCounter,
  PhoneMacro,
  PhoneMapState,
  PhoneRunning,
  PhoneVital,
  PhoneWaiting,
  PhoneWho,
} from '../lib/companion';
import { PHONE_CHAT_MAX } from '../lib/companion';
import { DEFAULT_THEME, type TerminalTheme } from '../lib/defaultTheme';
import type { MapCopy, MapNews } from '../lib/mapNews';
import type { MovementMode } from '../lib/movementMode';
import type { ChatMessage } from '../types/chat';
import { screen } from './screen';
import { sounds } from './sounds';

export type ChatLine = ChatMessage & { color: string };

export interface Told {
  /** This page and the app can talk */
  linked: boolean;
  /** The app is connected to the game */
  inGame: boolean;
  /** The Companion was turned off on the computer */
  turnedOff: boolean;
  /** Something could not be sent just now */
  refused: number;
  password: boolean;
  /** The game asks for a name or a password */
  atPrompt: boolean;
  walkMode: MovementMode;
  waiting: PhoneWaiting | null;
  history: string[];
  vitals: PhoneVital[];
  clock: { hour: number; timeOfDay: string; date: string; holiday: string | null } | null;
  who: PhoneWho | null;
  counters: PhoneCounter[];
  /** When those were told, for the clocks that run on */
  countersAt: number;
  buttons: PhoneButton[];
  running: PhoneRunning[];
  /** When those were told, for the clocks that run on */
  runningAt: number;
  chat: ChatLine[] | null;
  chatRules: PhoneChatRules | null;
  theme: TerminalTheme;
  numpad: Record<string, string>;
  macros: PhoneMacro[];
  maps: MapCopy | null;
  /** Goes up with everything new on the maps */
  mapVersion: number;
  place: PhoneMapState | null;
  automation: PhoneAutomation | null;
}

const NOTHING: Told = {
  linked: false,
  inGame: false,
  turnedOff: false,
  refused: 0,
  password: false,
  atPrompt: false,
  walkMode: 'normal',
  waiting: null,
  history: [],
  vitals: [],
  clock: null,
  who: null,
  counters: [],
  countersAt: 0,
  buttons: [],
  running: [],
  runningAt: 0,
  chat: null,
  chatRules: null,
  theme: DEFAULT_THEME,
  numpad: {},
  macros: [],
  maps: null,
  mapVersion: 0,
  place: null,
  automation: null,
};

/** One more command, as the computer puts it to those before (companion.rs) */
const withCommand = (history: string[], command: string, kept: number) =>
  [command, ...history.filter((c) => c !== command)].slice(0, kept);

/** The server pings every 20 s: this long without a word, the line is dead */
const SILENCE_LIMIT_MS = 45_000;
/** A socket that takes longer to connect is stuck */
const CONNECT_LIMIT_MS = 15_000;

type Shown = Extract<Ask, { do: 'show' }>['what'];

/**
 * Browsers keep `wakeLock` from pages that come over plain http, as this one
 * does. A phone's screen also stays on while a video plays: one of a still
 * picture, made here, out of sight and without sound.
 */
let still: HTMLVideoElement | null = null;
function playStill(): void {
  try {
    if (!still) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 2;
      const pen = canvas.getContext('2d');
      const stream = canvas.captureStream?.(1);
      if (!pen || !stream) return;
      still = document.createElement('video');
      Object.assign(still, { muted: true, playsInline: true, srcObject: stream });
      still.setAttribute('aria-hidden', 'true');
      still.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none';
      document.body.append(still);
      // (A stream has a picture only once something is drawn)
      const draw = () => pen.fillRect(0, 0, 2, 2);
      draw();
      setInterval(() => !still!.paused && draw(), 5000);
    }
    if (still.paused) void still.play().catch(() => {});
  } catch {
    // The screen goes dark as it always does
  }
}

class Link {
  private told = NOTHING;
  private listeners = new Set<() => void>();
  private ws: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private delay = 1000;
  private lastMessageAt = 0;
  private startedAt = 0;
  private wakeLock: WakeLockSentinel | null = null;
  private wakeLockPending = false;
  private shown = new Set<Shown>();
  /** How much of the game's text is here, as the computer counts it */
  private textRun: unknown;
  private textEnd: unknown;
  /** The commands as the computer has them: `told` may already hold one more */
  private history: string[] = [];
  /** Where the news of the maps goes in (MapView.tsx, which is loaded later) */
  maps: MapCopy | null = null;
  /** Who waits for an answer, by the number of the question */
  private answers = new Map<number, (answer: never) => void>();
  private asked = 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  get = () => this.told;
  private set(change: Partial<Told>) {
    this.told = { ...this.told, ...change };
    this.listeners.forEach((listener) => listener());
  }

  // ── Out ───────────────────────────────────────────────────────────

  private open = () => this.ws?.readyState === WebSocket.OPEN;
  /** Ready for a command to the game? */
  canSend = () => this.open() && this.told.inGame;

  command(text: string) {
    this.ws?.send(text);
    if (!text.trim() || this.told.password || this.told.atPrompt || this.told.history[0] === text)
      return;
    this.set({ history: [text, ...this.told.history] });
  }

  /** What was tapped can't be done now: the banner says why */
  refuse() {
    this.set({ refused: this.told.refused + 1 });
  }

  private tell(message: object): boolean {
    if (!this.open()) return false;
    this.ws!.send(JSON.stringify(message));
    return true;
  }

  pressButton = (id: string) => this.tell({ type: 'quickbutton', id });
  /** Connects the app to the game, or disconnects it */
  power = () => this.tell({ type: this.told.inGame ? 'disconnect' : 'reconnect' });
  ask = (ask: Ask) => this.tell({ type: 'ask', ...ask });

  /** The map or the lists are on this page, or no longer */
  show(what: Shown, on: boolean) {
    if (on) this.shown.add(what);
    else this.shown.delete(what);
    this.askToShow(what, on);
  }
  private askToShow = (what: Shown, on = true) =>
    this.ask({ do: 'show', what, on, ...(on && what === 'map' && { have: this.maps?.last }) });

  /** A question with an answer; null when none comes */
  private question<K extends 'search' | 'saved'>(
    make: (n: number) => Ask
  ): Promise<News[K] | null> {
    const n = ++this.asked;
    return new Promise((done) => {
      const finish = (answer: News[K] | null) => {
        clearTimeout(timer);
        this.answers.delete(n);
        done(answer);
      };
      const timer = setTimeout(finish, 8000, null);
      this.answers.set(n, finish);
      if (!this.ask(make(n))) finish(null);
    });
  }
  search = (text: string) => this.question<'search'>((n) => ({ do: 'search', n, text }));
  save = (item: Omit<Extract<Ask, { do: 'save' }>, 'do' | 'n'>) =>
    this.question<'saved'>((n) => ({ do: 'save', n, ...item }));

  // ── In ────────────────────────────────────────────────────────────

  private heard(msg: Record<string, unknown>) {
    switch (msg.type) {
      case 'output':
        screen.write(String(msg.data));
        this.textEnd = msg.end;
        return;
      case 'ping':
        this.tell({ type: 'pong' });
        return;
      case 'replay':
        if (msg.phase === 'start') {
          this.textRun = msg.run;
          // All of the last text comes again, unless only what was missed does:
          // begin with an empty screen, so that none of it is there twice
          if (!msg.goesOn) {
            screen.clear();
            this.textEnd = undefined;
          }
        } else if (msg.phase === 'end') {
          screen.toEnd();
          this.ask({ do: 'hello' });
          for (const what of this.shown) this.askToShow(what);
        }
        return;
      case 'server':
        if (msg.event !== 'stopping') return;
        this.stopRetry();
        this.set({ turnedOff: true });
        return;
      case 'status':
        this.set({ inGame: !!msg.connected });
        return;
      case 'history':
        if (Array.isArray(msg.history)) this.setHistory(msg.history as string[]);
        return;
      case 'sent':
        this.setHistory(withCommand(this.history, String(msg.command), Number(msg.kept)));
        return;
      case 'vitals':
        this.set({ vitals: Array.isArray(msg.readouts) ? (msg.readouts as PhoneVital[]) : [] });
        return;
      case 'config': {
        const { numpadMappings, theme } = (msg.config ?? {}) as Record<string, object | undefined>;
        this.set({
          ...(numpadMappings && { numpad: numpadMappings as Record<string, string> }),
          ...(theme && { theme: { ...DEFAULT_THEME, ...theme } }),
        });
        return;
      }
      case 'sound':
        sounds.play(msg.name as string);
        return;
      case 'state':
        this.heardState(String(msg.key), msg.data);
        return;
      case 'news':
        this.heardNews(String(msg.key), msg.data);
    }
  }

  private setHistory(history: string[]) {
    this.history = history;
    this.set({ history });
  }

  private heardState(key: string, data: unknown) {
    if (key === 'clock') this.set({ clock: data as Told['clock'] });
    else if (key === 'who') this.set({ who: data as PhoneWho | null });
    else if (key === 'counters')
      this.set({ counters: (data as PhoneCounter[]) ?? [], countersAt: Date.now() });
    else if (key === 'quickbuttons') this.set({ buttons: (data as PhoneButton[]) ?? [] });
    else if (key === 'running')
      this.set({ running: (data as PhoneRunning[]) ?? [], runningAt: Date.now() });
    else if (key === 'macros') this.set({ macros: (data as PhoneMacro[]) ?? [] });
    else if (key === 'input') {
      const { passwordMode, atPrompt } = (data ?? {}) as Record<string, unknown>;
      this.set({ password: !!passwordMode, atPrompt: !!atPrompt });
    } else if (key === 'walk')
      this.set({ walkMode: (data as { mode?: MovementMode } | null)?.mode ?? 'normal' });
    else if (key === 'waiting') this.set({ waiting: data as PhoneWaiting | null });
    else if (key === 'sounds') sounds.load(data as { names?: string[]; rev?: number });
  }

  private heardNews(key: string, data: unknown) {
    if (key === 'chat') {
      const { whole, messages, rules } = data as News['chat'];
      const had = this.told.chat;
      if (!whole && !had) return; // (Meant for another page: ours is on its way)
      const lines = messages.map(({ at, ...m }): ChatLine => ({ ...m, timestamp: new Date(at) }));
      this.set({
        chat: whole ? lines : [...had!, ...lines].slice(-PHONE_CHAT_MAX),
        chatRules: rules,
      });
    } else if (key === 'map') {
      if (!this.shown.has('map') || !this.maps) return;
      if (this.maps.take(data as MapNews))
        this.set({ maps: this.maps, mapVersion: this.told.mapVersion + 1 });
      else this.ask({ do: 'wholeMap' });
    } else if (key === 'place') this.set({ place: data as PhoneMapState });
    else if (key === 'automation') this.set({ automation: data as PhoneAutomation });
    else if (key === 'hidden') {
      // Another phone is done with it, this one is not
      if (this.shown.has(data as Shown)) this.askToShow(data as Shown);
    } else if (key === 'search' || key === 'saved') {
      const { n } = data as { n: number };
      this.answers.get(n)?.(data as never);
    }
  }

  // ── The connection ────────────────────────────────────────────────

  private stopRetry() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
  }

  private retryLater() {
    this.stopRetry();
    if (this.told.turnedOff) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      this.delay = Math.min(this.delay * 1.5, 10_000);
      this.connect();
    }, this.delay);
  }

  /** Drops whatever connection there is and makes a new one right away */
  again = () => {
    this.stopRetry();
    this.delay = 1000;
    const old = this.ws;
    this.ws = null;
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close();
      } catch {
        // It is gone either way
      }
    }
    this.set({ turnedOff: false, linked: false });
    this.connect();
  };

  private connect() {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    this.stopRetry();
    let sock: WebSocket;
    try {
      const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const had = this.textEnd === undefined ? '' : `?had=${this.textRun}-${this.textEnd}`;
      sock = new WebSocket(`${scheme}//${location.host}/ws${had}`);
    } catch {
      this.ws = null;
      this.set({ linked: false });
      this.retryLater();
      return;
    }
    this.ws = sock;
    this.startedAt = this.lastMessageAt = Date.now();

    sock.onopen = () => {
      if (sock !== this.ws) return;
      this.lastMessageAt = Date.now();
      this.delay = 1000;
      this.set({ linked: true, turnedOff: false });
      this.keepAwake();
    };
    sock.onmessage = (e) => {
      if (sock !== this.ws) return;
      this.lastMessageAt = Date.now();
      try {
        this.heard(JSON.parse(e.data));
      } catch (error) {
        console.error('Could not read a message:', error);
      }
    };
    sock.onclose = () => {
      if (sock !== this.ws) return;
      this.letSleep();
      this.set({ linked: false });
      this.retryLater();
    };
    sock.onerror = () => {
      if (sock === this.ws) sock.close();
    };
  }

  /** The page woke up, or the network came back: a browser often never says
   *  that the connection was lost meanwhile */
  private check = () => {
    if (this.told.turnedOff) return;
    if (this.open()) {
      this.keepAwake();
      return;
    }
    const starting = this.ws?.readyState === WebSocket.CONNECTING;
    if (starting && Date.now() - this.startedAt < CONNECT_LIMIT_MS) return;
    this.again();
  };

  start() {
    this.connect();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.check();
      else this.letSleep();
    });
    for (const event of ['pageshow', 'online', 'focus']) window.addEventListener(event, this.check);
    setInterval(() => {
      if (this.told.turnedOff || !this.ws) return;
      const { readyState } = this.ws;
      const now = Date.now();
      if (
        (readyState === WebSocket.OPEN && now - this.lastMessageAt > SILENCE_LIMIT_MS) ||
        (readyState === WebSocket.CONNECTING && now - this.startedAt > CONNECT_LIMIT_MS)
      )
        this.again();
    }, 5000);
  }

  // ── The phone's screen stays on while connected ───────────────────

  private keepAwake() {
    if (document.visibilityState !== 'visible' || !this.open()) return;
    if (!navigator.wakeLock) return playStill();
    if (this.wakeLock || this.wakeLockPending) return;
    this.wakeLockPending = true;
    navigator.wakeLock.request('screen').then(
      (lock) => {
        this.wakeLockPending = false;
        this.wakeLock = lock;
        lock.addEventListener('release', () => {
          if (this.wakeLock === lock) this.wakeLock = null;
        });
        // (It may have closed meanwhile)
        if (!this.open()) this.letSleep();
      },
      () => {
        this.wakeLockPending = false;
      }
    );
  }

  private letSleep() {
    const lock = this.wakeLock;
    this.wakeLock = null;
    lock?.release().catch(() => {});
    still?.pause();
  }
}

export const link = new Link();
/** Those parts of what was told. Something is told all the time, and a phone is
 *  slow: only what shows one of them is drawn anew when it changes */
export function useTold<K extends keyof Told>(...parts: K[]): Pick<Told, K> {
  const last = useRef(link.get());
  return useSyncExternalStore(link.subscribe, () => {
    const now = link.get();
    if (parts.some((part) => now[part] !== last.current[part])) last.current = now;
    return last.current;
  });
}
