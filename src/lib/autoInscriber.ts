/**
 * Auto-Inscriber — inscribes a spell on the scroll in hand and invokes it, over
 * and over. Writing takes its skill check and its concentration at the start, so
 * it waits for bright-eyed; invoking takes them at the end, by when it is back,
 * so "a bit off balance" will do. "Somewhat distracted" is too soon: a short
 * spell can be over before it is back. An invoked scroll is blank again, so one
 * scroll is enough.
 *
 * It listens for the game's own concentration lines and only asks ("conc") when
 * nothing came for a while, and after each writing: a long spell is still being
 * written when concentration is back, and the game says so only once. What is in
 * hand is not known at the start, nor after something went wrong: a step the game
 * refuses is followed by the other one, and two refusals in a row mean there is no
 * scroll to go on with.
 *
 * With an aura set, each writing also waits until your aura is back there: that is
 * what takes it, at the start. Invoking takes none, so it never waits for it.
 *
 * Holds the ActionBlocker while writing and invoking, since typing a command
 * then breaks concentration, and an invoked scroll is lost with it.
 *
 * Instantiate once via useRef (same pattern as ActionBlocker). Not a React hook.
 */

import type { AuraLevel } from './auraPatterns';
import { matchConcentrationLine } from './concentrationPatterns';
import { sanitizeAuraTarget, targetLevel, targetWords } from './maxAura';

/** `waiting-*`: for concentration, before that step */
export type InscriberPhase =
  | 'idle'
  | 'waiting-inscribe'
  | 'inscribing'
  | 'waiting-invoke'
  | 'invoking';

/** Per character: outlives a stop and a restart of the program */
export interface AutoInscriberConfig {
  /** Aura to wait for before each writing: a level's key or MAX. Null = don't */
  auraTarget: string | null;
}

/** Turn whatever was saved (or nothing) into a valid config. */
export const sanitizeInscriberConfig = (
  raw: Partial<AutoInscriberConfig> | null | undefined
): AutoInscriberConfig => ({ auraTarget: sanitizeAuraTarget(raw?.auraTarget) });

export interface AutoInscriberState extends AutoInscriberConfig {
  active: boolean;
  spell: string | null;
  power: number | null;
  /** What the scrolls are written in; null leaves it to the game (magic) */
  language: string | null;
  phase: InscriberPhase;
  /** Concentration is there, the aura is not */
  waitingForAura: boolean;
  cycleCount: number;
}

const BEGUN = 'You begin your inscription';
const INSCRIPTION_COMPLETE = 'You have written a';
const INVOCATION_COMPLETE = 'the spell fades from your scroll';
const STILL_AT_IT = /^You continue (writing|incanting)/;
/** The language it was told to write in is not known well enough */
const NO_LANGUAGE = /^You cannot understand (.+) well enough to inscribe/;
const NOT_BLANK = 'You need to be holding a blank scroll';
/** To an invoke with no written scroll in hand */
const NO_SCROLL = /^(What \?|You don't (have|see) )/;
const CRITICAL_FAILURE = 'The spell critically fails!';
const UNCONSCIOUS = 'You fall unconscious!';
const CONCENTRATION_BROKEN = 'Your concentration is broken';
const TOO_WEAK = 'Your aura is too weak';

/** The worst concentration each step may begin at (`severity`) */
const ENOUGH = { 'waiting-inscribe': 0, 'waiting-invoke': 1 };

/** No word of concentration, or of the step under way, for so long: ask (ms) */
export const QUIET_TIMEOUT = 60_000;
/** What an invoke takes shows a moment after it ends. Nothing lost by then: ask (ms) */
export const HIT_WAIT = 5_000;

export class AutoInscriber {
  private _active = false;
  private _spell: string | null = null;
  /** The spell being written, or on the written scroll. Outlives a stop: the scroll does too */
  private _onScroll: string | null = null;
  /** The spell of the last inscribe that went out */
  private _writing: string | null = null;
  private _power: number | null = null;
  private _language: string | null = null;
  private _phase: InscriberPhase = 'idle';
  private _cycleCount = 0;
  /** Steps the game refused in a row */
  private _refusals = 0;
  /** Invoked, and what that took has not shown yet: "bright-eyed" is still from before it */
  private _hitDue = false;
  /** Something else was going on when concentration was back */
  private _held = false;
  private _config: AutoInscriberConfig = { auraTarget: null };
  /** Ready to write but for the aura */
  private _auraShort = false;
  /** Said so once for this scroll */
  private _auraSaid = false;
  private _busyFn: (() => boolean) | null = null;
  private _quietTimer: ReturnType<typeof setTimeout> | null = null;
  private _sendFn: ((cmd: string) => Promise<void>) | null = null;
  private _echoFn: ((msg: string) => void) | null = null;
  private _blockFn: ((key: string, label: string) => void) | null = null;

  /** Callback invoked whenever state changes — wire to React setState. */
  onChange: (() => void) | null = null;
  /** Callback invoked when the config is edited: wire to persistence. */
  onConfigChange: ((config: AutoInscriberConfig) => void) | null = null;
  /** What it reads: the live aura */
  aura: () => AuraLevel | null = () => null;

  get active(): boolean {
    return this._active;
  }
  get spell(): string | null {
    return this._spell;
  }
  get power(): number | null {
    return this._power;
  }
  get phase(): InscriberPhase {
    return this._phase;
  }
  get cycleCount(): number {
    return this._cycleCount;
  }

  getState(): AutoInscriberState {
    return {
      active: this._active,
      spell: this._spell,
      power: this._power,
      language: this._language,
      phase: this._phase,
      waitingForAura: this._auraShort,
      auraTarget: this._config.auraTarget,
      cycleCount: this._cycleCount,
    };
  }

  /** Apply a character's config silently (loading from disk / swapping characters). */
  configure(config: AutoInscriberConfig): void {
    this._config = { ...config };
    this._onChange();
    this.vitalsChanged();
  }

  updateConfig(patch: Partial<AutoInscriberConfig>): void {
    this._config = { ...this._config, ...patch };
    this.onConfigChange?.(this._config);
    this._onChange();
    this.vitalsChanged();
  }

  /** The aura changed, maybe without a line from the game (it came by GMCP). */
  vitalsChanged(): void {
    if (this._active && this._auraShort && this._auraFits()) this._step('inscribing');
  }

  /** The aura each writing waits for, in words */
  get auraWords(): string | null {
    return targetWords(this._config.auraTarget);
  }

  private _auraFits(): boolean {
    const target = targetLevel(this._config.auraTarget);
    if (!target) return true;
    const now = this.aura();
    return now !== null && now.severity <= target.severity;
  }

  /** Start the loop. `spell` goes into the commands, `label` into the messages. */
  start(
    spell: string,
    label: string,
    power: number,
    send: (cmd: string) => Promise<void>,
    echo: (msg: string) => void,
    block: (key: string, label: string) => void,
    /** Is another action under way, which a command would break? */
    busy: () => boolean = () => false,
    language: string | null = null
  ): void {
    // Another spell while a scroll is under way: that one is finished first
    const underWay = this._active && this._phase !== 'waiting-inscribe' ? this._phase : null;
    if (this._active) this._cleanup();

    this._active = true;
    this._spell = spell;
    this._refusals = 0;
    this._power = power;
    this._language = language;
    this._cycleCount = 0;
    this._sendFn = send;
    this._echoFn = echo;
    this._blockFn = block;
    this._busyFn = busy;

    const waits = this.auraWords ? `, waits for ${this.auraWords} before each scroll` : '';
    echo(
      `[Autoinscribe: ${label} ${power}${this._inLanguage()}, inscribe and invoke in turn${waits}]`
    );
    if (underWay && this._onScroll && this._onScroll !== spell) {
      echo(`[Autoinscribe: the scroll of ${this._onScroll} first]`);
    }
    if (underWay === 'inscribing' || underWay === 'invoking') {
      this._phase = underWay;
      this._listen();
      this._onChange();
      return;
    }
    this._wait(underWay === 'waiting-invoke' ? underWay : 'waiting-inscribe');
    send('conc');
  }

  /** Stop the loop. */
  stop(echo?: (msg: string) => void): void {
    if (this._active) this._finish(null, echo);
    else echo?.('[Autoinscribe: not running]');
  }

  /** Adjust power mid-loop. */
  setPower(power: number, echo: (msg: string) => void): void {
    this._power = Math.max(power, 100);
    this._onChange();
    echo(`[Autoinscribe: power adjusted to ${this._power}]`);
  }

  /** From the next scroll on; null: none named, which the game takes for magic */
  setLanguage(language: string | null, echo: (msg: string) => void): void {
    this._language = language;
    this._onChange();
    echo(`[Autoinscribe: the next scroll is written in ${language ?? 'magic'}]`);
  }

  private _inLanguage(): string {
    return this._language ? ` in ${this._language}` : '';
  }

  /**
   * Process a server output line. Called from onLine in OutputFilter.
   * Drives the state machine based on MUD responses.
   */
  processServerLine(stripped: string): void {
    if (!this._active) return;

    if (stripped.includes(UNCONSCIOUS)) return this._finish('you fell unconscious');

    const writing = this._phase === 'inscribing';
    if (writing || this._phase === 'invoking') {
      if (stripped.includes(CONCENTRATION_BROKEN)) {
        return this._finish('your concentration was broken');
      }
      if (stripped.includes(CRITICAL_FAILURE)) {
        return this._finish('the spell critically failed');
      }
      if (writing && stripped.includes(TOO_WEAK)) return this._finish('your aura was too weak');
      const unknown = NO_LANGUAGE.exec(stripped);
      if (unknown) return this._finish(`you don't know ${unknown[1]} well enough`);
      if (STILL_AT_IT.test(stripped)) return this._listen();
      if (writing && stripped.startsWith(BEGUN)) this._onScroll = this._writing;
      if (!writing && NO_SCROLL.test(stripped) && (this._onScroll ?? this._spell) !== this._spell) {
        // That one was used up some other way: then it is one of this spell
        this._onScroll = null;
        return this._step('invoking');
      }
      if (stripped.startsWith(NOT_BLANK) || (!writing && NO_SCROLL.test(stripped))) {
        if (++this._refusals > 1) return this._finish('no scroll in your hands to use');
        if (writing) return this._step('invoking');
        // (Begun with less than writing needs)
        this._wait('waiting-inscribe');
        this._sendFn?.('conc');
        return;
      }
      if (writing && stripped.startsWith(INSCRIPTION_COMPLETE)) {
        this._refusals = 0;
        this._wait('waiting-invoke');
        // (Something typed meanwhile may be under way by now: then after that)
        if (this._busyFn?.()) this._held = true;
        else this._sendFn?.('conc');
      } else if (!writing && stripped.includes(INVOCATION_COMPLETE)) {
        this._refusals = 0;
        this._onScroll = null;
        this._hitDue = true;
        this._cycleCount++;
        this._wait('waiting-inscribe');
      }
      return;
    }

    if (this._held && !this._busyFn?.()) {
      // That took concentration too
      this._held = false;
      this._sendFn?.('conc');
      return;
    }
    const match = matchConcentrationLine(stripped);
    if (!match) return this.vitalsChanged();
    const next = this._phase === 'waiting-invoke' ? 'waiting-invoke' : 'waiting-inscribe';
    if (match.level.severity > ENOUGH[next]) {
      this._hitDue = false;
      this._auraShort = false;
      this._listen();
      this._onChange();
    } else if (this._hitDue) this._listen(HIT_WAIT);
    else this._step(next === 'waiting-invoke' ? 'invoking' : 'inscribing');
  }

  /** Reset on disconnect. */
  reset(): void {
    this._cleanup();
    this._onChange();
  }

  private _wait(phase: 'waiting-inscribe' | 'waiting-invoke'): void {
    this._phase = phase;
    this._auraShort = false;
    this._listen();
    this._onChange();
  }

  private _step(phase: 'inscribing' | 'invoking'): void {
    if (this._busyFn?.()) {
      this._held = true;
      return this._wait(phase === 'inscribing' ? 'waiting-inscribe' : 'waiting-invoke');
    }
    if (phase === 'inscribing' && !this._auraFits()) {
      this._wait('waiting-inscribe');
      this._auraShort = true;
      this._onChange();
      if (!this._auraSaid) this._echoFn?.(`[Autoinscribe: waiting for ${this.auraWords}]`);
      this._auraSaid = true;
      return;
    }
    this._auraShort = false;
    this._auraSaid = false;
    this._phase = phase;
    if (phase === 'inscribing') this._writing = this._spell;
    this._listen();
    this._onChange();
    const cmd =
      phase === 'inscribing'
        ? `inscribe ${this._spell} ${this._power}${this._inLanguage()}`
        : `invoke ${this._onScroll ?? this._spell} !`;
    this._blockFn?.(phase === 'inscribing' ? 'inscribe' : 'invoke', 'Autoinscribing');
    this._echoFn?.(`[Autoinscribe: ${cmd}]`);
    this._sendFn?.(cmd);
  }

  /** Starts the time without a word over. When it is up: how is concentration? */
  private _listen(ms = QUIET_TIMEOUT): void {
    if (this._quietTimer !== null) clearTimeout(this._quietTimer);
    this._quietTimer = setTimeout(() => {
      this._quietTimer = null;
      if (!this._active) return;
      this._hitDue = false;
      if (this._auraShort) {
        // (The score shows both, in case the aura came back without a word)
        this._listen();
        this._sendFn?.('score');
        return;
      }
      // (A step whose end was missed: a refusal of the next one sets it right)
      if (this._phase === 'inscribing') this._phase = 'waiting-invoke';
      else if (this._phase === 'invoking') this._phase = 'waiting-inscribe';
      this._wait(this._phase as 'waiting-inscribe' | 'waiting-invoke');
      this._sendFn?.('conc');
    }, ms);
  }

  private _finish(reason: string | null, echo?: (msg: string) => void): void {
    const fn = echo ?? this._echoFn;
    const n = this._cycleCount;
    this._cleanup();
    this._onChange();
    const rounds = `${n} ${n === 1 ? 'scroll' : 'scrolls'}`;
    fn?.(`[Autoinscribe: stopped after ${rounds}${reason ? `, ${reason}` : ''}]`);
  }

  private _cleanup(): void {
    if (this._quietTimer !== null) clearTimeout(this._quietTimer);
    this._quietTimer = null;
    // NOTE: we intentionally do NOT force-unblock here. The blocker's
    // auto-unblock in onLine handles it when the MUD action resolves.
    this._active = false;
    this._spell = null;
    this._power = null;
    this._language = null;
    this._refusals = 0;
    this._hitDue = false;
    this._held = false;
    this._auraShort = false;
    this._auraSaid = false;
    this._phase = 'idle';
    this._cycleCount = 0;
    this._sendFn = null;
    this._echoFn = null;
    this._blockFn = null;
    this._busyFn = null;
  }

  private _onChange(): void {
    this.onChange?.();
  }
}
