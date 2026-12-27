/**
 * Auto-Channel: fills a focus with aura and does nothing else with it.
 *
 * It sends `channel <power> <item>` with a pause between, and keeps count of
 * what is stored (storedAura.ts), until it holds the powercasts you asked for
 * or you stop it. The count also follows what you channel or discharge
 * yourself, also while this is off, and is kept with the settings.
 *
 * With an aura set, each channel waits until your aura is back there. Out of
 * aura, it waits for some. Several channels in a row of which some dissipates
 * mean that the focus is full.
 *
 * Instantiate once via useRef (same pattern as AutoCaster). Not a React hook.
 */
import { findAuraLevel, type AuraLevel } from './auraPatterns';
import {
  CHANNEL_LOST,
  CHANNEL_NO_AURA,
  CHANNEL_OK,
  CHANNEL_REFUSED,
  CHANNEL_WASTED,
  casts,
  sameItem,
  sayStored,
  SCINT,
  scints,
  StoreReader,
} from './storedAura';

/** Per-character config: survives stop/start and app restarts. */
export interface AutoChannelConfig {
  /** Focus to fill. Empty = not set up yet. */
  item: string;
  /** Percent of your aura per channel */
  power: number;
  /** Seconds between channels */
  delaySec: number;
  /** Aura level key to wait for before each channel. Null = don't check. */
  auraTarget: string | null;
  /** Stop when it holds this many powercasts. 0 = go on until stopped. */
  goal: number;
  /** What the focus holds by now */
  stored: number;
}

export interface AutoChannelState extends AutoChannelConfig {
  active: boolean;
  /** Waiting for aura to come back */
  waiting: boolean;
  channels: number;
  /** Stored a minute since it started; 0 when it is too early to say */
  perMinute: number;
}

/** Few channels waste less than many, and this leaves the aura time to come back */
export const DEFAULT_CHANNEL_CONFIG: AutoChannelConfig = {
  item: '',
  power: 17,
  delaySec: 30,
  auraTarget: null,
  goal: 0,
  stored: 0,
};

/** Turn whatever was saved (or nothing) into a valid config. */
export function sanitizeChannelConfig(
  raw: Partial<AutoChannelConfig> | null | undefined
): AutoChannelConfig {
  const d = DEFAULT_CHANNEL_CONFIG;
  const num = (v: unknown, fallback: number, min: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min ? v : fallback;
  return {
    item: typeof raw?.item === 'string' ? raw.item.trim() : d.item,
    power: num(raw?.power, d.power, 1),
    delaySec: num(raw?.delaySec, d.delaySec, 0),
    auraTarget:
      typeof raw?.auraTarget === 'string' ? (findAuraLevel(raw.auraTarget)?.key ?? null) : null,
    goal: num(raw?.goal, d.goal, 0),
    stored: num(raw?.stored, d.stored, 0),
  };
}

/** Give up after this many channels in a row store nothing. */
const MAX_LOST = 8;
/** Full after this many in a row of which some dissipates. */
const MAX_WASTED = 3;
/** Shortest gap before trying again, so a zero delay can't flood the game (ms). */
const MIN_RETRY_MS = 5_000;
/** Out of aura with no news of it coming back: try anyway after this long (ms). */
const AURA_RETRY_MS = 60_000;
/** A channel the game hasn't answered by now isn't going to be (ms). */
const REPLY_TIMEOUT = 60_000;
/** Channels before the pace is worth telling */
const PACE_AFTER = 3;

export class AutoChannel {
  private _config: AutoChannelConfig = { ...DEFAULT_CHANNEL_CONFIG };
  private _active = false;
  private _waiting: 'target' | 'any' | null = null;
  /** True between sending a channel and seeing the answer to it. */
  private _awaiting = false;
  private _channels = 0;
  private _lost = 0;
  private _wasted = 0;
  private _startedAt = 0;
  private _added = 0;
  private _timer: ReturnType<typeof setTimeout> | null = null;
  private _replyTimer: ReturnType<typeof setTimeout> | null = null;
  private _sendFn: ((cmd: string) => Promise<void>) | null = null;
  private _echoFn: ((msg: string) => void) | null = null;
  private _reader = new StoreReader();

  /** What it reads: the live aura, and what a powercast costs (0: not known) */
  aura: () => AuraLevel | null = () => null;
  castCost: () => number = () => 0;

  /** Callback invoked whenever state changes: wire to React setState. */
  onChange: (() => void) | null = null;
  /** Callback invoked when the config or what is stored changes: wire to persistence. */
  onConfigChange: ((config: AutoChannelConfig) => void) | null = null;

  getState(): AutoChannelState {
    const minutes = (Date.now() - this._startedAt) / 60_000;
    return {
      ...this._config,
      active: this._active,
      waiting: this._waiting !== null,
      channels: this._channels,
      perMinute:
        this._active && this._channels >= PACE_AFTER && minutes > 0 ? this._added / minutes : 0,
    };
  }

  /** Apply a character's config silently (loading from disk / swapping characters). */
  configure(config: AutoChannelConfig): void {
    this._reader.reset();
    this._config = { ...config };
    this.onChange?.();
  }

  updateConfig(patch: Partial<AutoChannelConfig>): void {
    const other = patch.item !== undefined && !sameItem(patch.item, this._config.item);
    // (Another focus: what the last one held says nothing about it)
    this._config = { ...this._config, ...(other ? { stored: 0 } : null), ...patch };
    this.onChange?.();
    this.onConfigChange?.({ ...this._config });
  }

  get goalReached(): boolean {
    const cost = this.castCost();
    return this._config.goal > 0 && cost > 0 && this._config.stored >= this._config.goal * cost;
  }

  start(send: (cmd: string) => Promise<void>, echo: (msg: string) => void): void {
    this._cleanup();
    this._sendFn = send;
    this._echoFn = echo;
    const { item, power, delaySec, goal, stored } = this._config;
    if (this.goalReached) {
      echo(`[Autochannel: ${item} is there already, ${sayStored(stored, this.castCost())}]`);
      return;
    }
    this._active = true;
    this._startedAt = Date.now();
    const until =
      goal && this.castCost() > 0
        ? `until it holds ${goal} powercast${goal === 1 ? '' : 's'}`
        : 'until you stop it';
    echo(
      `[Autochannel: channel ${power} ${item} every ${delaySec}s ${until}, ${sayStored(stored, this.castCost())}]`
    );
    this._next();
  }

  stop(echo?: (msg: string) => void): void {
    const fn = echo ?? this._echoFn;
    const was = this._active;
    this._cleanup();
    this.onChange?.();
    fn?.(was ? `[Autochannel: stopped, ${this._holds()}]` : '[Autochannel: not running]');
  }

  /** Reset on disconnect. What is stored stays. */
  reset(): void {
    this._cleanup();
    this._reader.reset();
    this.onChange?.();
  }

  /** Every command that goes out, whoever sent it */
  noteSent(command: string): void {
    this._reader.sent(command, this.aura(), Date.now());
  }

  /**
   * Every line of the game. True when it only says that a channel of this loop
   * worked: that is kept off the game screen, since the chip counts them.
   */
  processServerLine(line: string): boolean {
    const own = this._active && this._awaiting;
    const change = this._reader.feedLine(line);
    if (change && sameItem(change.item, this._config.item)) {
      if (own && change.adds !== null) this._added += change.adds;
      this.updateConfig({
        stored: change.adds === null ? 0 : this._config.stored + change.adds,
      });
    }
    if (!this._active) return false;
    if (line.includes('You fall unconscious!')) {
      this._end('you fell unconscious');
      return false;
    }
    if (this._waiting) this._auraBack();
    else if (own) return this._reply(line);
    return false;
  }

  /** The aura changed without a line from the game (it came by GMCP). */
  vitalsChanged(): void {
    if (this._active && this._waiting) this._auraBack();
  }

  private _reply(line: string): boolean {
    if (CHANNEL_OK.test(line)) {
      this._answered();
      this._lost = 0;
      this._channels++;
      const wasted = CHANNEL_WASTED.test(line);
      this._wasted = wasted ? this._wasted + 1 : 0;
      if (this._wasted >= MAX_WASTED) this._end(`${this._config.item} seems to be full`);
      else if (this.goalReached) this._end('done');
      else this._later(this._config.delaySec * 1000);
      this.onChange?.();
      return !wasted;
    }
    if (CHANNEL_NO_AURA.test(line)) {
      this._answered();
      this._wait('any');
    } else if (CHANNEL_LOST.test(line)) {
      this._answered();
      if (++this._lost >= MAX_LOST) this._end(`${this._lost} channels in a row stored nothing`);
      else this._later(Math.max(this._config.delaySec * 1000, MIN_RETRY_MS));
    } else if (CHANNEL_REFUSED.test(line)) {
      this._end(`cannot channel to "${this._config.item}". Is that the right item name?`);
    }
    return false;
  }

  /** The next channel, now or once the aura is back */
  private _next(): void {
    if (!this._auraFits()) {
      this._wait('target');
      return;
    }
    const cmd = `channel ${this._config.power} ${this._config.item}`;
    this._awaiting = true;
    this._replyTimer = setTimeout(
      () => this._end(`"${cmd}" got no reply that DartForge recognizes`),
      REPLY_TIMEOUT
    );
    void this._sendFn?.(cmd);
    this.onChange?.();
  }

  private _auraFits(): boolean {
    const target = this._config.auraTarget ? findAuraLevel(this._config.auraTarget) : null;
    if (!target) return true;
    const now = this.aura();
    return now !== null && now.severity <= target.severity;
  }

  private _wait(what: 'target' | 'any'): void {
    this._waiting = what;
    this.onChange?.();
    // In case some aura comes back without the game saying so
    if (what === 'any') {
      this._later(AURA_RETRY_MS);
    }
  }

  private _auraBack(): void {
    const now = this.aura();
    const back = this._waiting === 'any' ? now !== null && now.key !== 'none' : this._auraFits();
    if (!back) return;
    this._waiting = null;
    this._clear();
    this._next();
  }

  private _later(ms: number): void {
    this._clear();
    this._timer = setTimeout(() => {
      this._timer = null;
      this._waiting = null;
      if (this._active) this._next();
    }, ms);
  }

  private _holds(): string {
    const { item, stored } = this._config;
    return `${item}: ${sayStored(stored, this.castCost())}`;
  }

  private _end(why: string): void {
    const fn = this._echoFn;
    this._cleanup();
    this.onChange?.();
    fn?.(`[Autochannel: ${why === 'done' ? 'done' : `stopped, ${why}`}. ${this._holds()}]`);
  }

  private _answered(): void {
    this._awaiting = false;
    if (this._replyTimer) clearTimeout(this._replyTimer);
    this._replyTimer = null;
  }

  private _clear(): void {
    if (this._timer) clearTimeout(this._timer);
    this._timer = null;
  }

  private _cleanup(): void {
    this._answered();
    this._clear();
    this._active = false;
    this._waiting = null;
    this._channels = 0;
    this._lost = 0;
    this._wasted = 0;
    this._added = 0;
  }
}

/** "16 min", "1 h 20 min" */
const inTime = (minutes: number) => {
  const m = Math.max(1, Math.round(minutes));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};

/** How long it takes yet, or for each powercast; empty when it is too early to say */
export function channelPace(s: AutoChannelState, castCost: number): string {
  if (s.perMinute <= 0) return '';
  if (castCost <= 0) return `a scint about every ${inTime(SCINT / s.perMinute)}`;
  return s.goal > 0
    ? `about ${inTime((s.goal * castCost - s.stored) / s.perMinute)} left`
    : `a powercast about every ${inTime(castCost / s.perMinute)}`;
}

/** For the chip: "2.4/5 casts" and the whole of it */
export function channelWords(
  s: AutoChannelState,
  castCost: number
): [short: string, about: string] {
  const short =
    castCost > 0
      ? `${casts(s.stored, castCost)}${s.goal > 0 ? `/${s.goal}` : ''} casts`
      : `${scints(s.stored)} scints`;
  const more = [channelPace(s, castCost), s.waiting && 'waiting for your aura to come back'].filter(
    Boolean
  );
  return [
    short,
    `Autochannel into ${s.item}: ${[sayStored(s.stored, castCost), ...more].join(', ')}`,
  ];
}
