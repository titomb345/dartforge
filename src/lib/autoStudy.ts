/**
 * Auto-Study — study a spellbook over and over.
 *
 * Sends `study <spell>`, and each time the game says "You finish studying the
 * book." sends it again, after the delay the player chose, or else a short
 * pause so a book that vanishes or falls apart at the end of a study is seen
 * before the next one goes out. Stops on
 * its own when studying can't go on: the book vanishes (a teacher's book
 * does once it has taught you the spell) or falls apart, the book is too
 * simple to teach you anything (the study under way finishes first), the
 * study is interrupted, you fall unconscious, or no study starts at all.
 *
 * Studies go out through the normal send path, so the action blocker holds
 * typed commands while one is under way and the session log records them.
 * The other way round too: while the blocker holds for something else (a
 * spell a trigger cast, say), the next study waits for that to finish.
 *
 * Instantiate once via useEngineRef (same pattern as AutoConc). Not a React hook.
 */

export type AutoStudyPhase = 'idle' | 'starting' | 'studying' | 'waiting';

export interface AutoStudyState {
  active: boolean;
  /** What follows `study` in the command, as typed (e.g. "lg") */
  spell: string | null;
  /** The spell's name for display (e.g. "lirrin's_glow") */
  label: string | null;
  phase: AutoStudyPhase;
  /** Studies finished since the loop started */
  cycleCount: number;
  /** Seconds to wait after a study finishes before the next (0 = none) */
  delaySeconds: number;
  /** Studies to stop after (0 = no end) */
  times: number;
}

const STUDY_STARTED = 'You study ';
const STUDY_FINISHED = 'You finish studying the book.';
const BOOK_TOO_SIMPLE = 'You waste your time with this simple book.';
const BOOK_VANISHED = 'Your spellbook shimmers and vanishes.';
const BOOK_FELL_APART = 'The pages of the book disintegrate';
const STUDY_REFUSED = "You can't study";
const CONCENTRATION_BROKEN = 'Your concentration is broken';
const UNCONSCIOUS = 'You fall unconscious!';

/** The shortest pause after a study finishes before the next one goes out (ms). */
export const NEXT_STUDY_DELAY = 500;
/** How long a sent study may go without the game starting it (ms). */
export const STUDY_START_TIMEOUT = 15_000;

export class AutoStudy {
  private _active = false;
  private _spell: string | null = null;
  private _label: string | null = null;
  private _phase: AutoStudyPhase = 'idle';
  private _cycleCount = 0;
  private _delaySeconds = 0;
  private _times = 0;
  /** The game called the book too simple: finish this study, then stop */
  private _stopAfterThis = false;
  /** The next study is held back until the blocker lets go of something else */
  private _heldForOther = false;
  private _timers = new Set<ReturnType<typeof setTimeout>>();
  private _startTimer: ReturnType<typeof setTimeout> | null = null;
  private _sendFn: ((cmd: string) => Promise<void>) | null = null;
  private _echoFn: ((msg: string) => void) | null = null;
  private _busyFn: (() => string | null) | null = null;

  /** Callback invoked whenever state changes — wire to React setState. */
  onChange: (() => void) | null = null;
  /** For the next start only: studies done already, of those asked for (autoKeep.ts) */
  startFrom: number | null = null;

  progress(): number {
    return this._cycleCount;
  }

  get active(): boolean {
    return this._active;
  }

  getState(): AutoStudyState {
    return {
      active: this._active,
      spell: this._spell,
      label: this._label,
      phase: this._phase,
      cycleCount: this._cycleCount,
      delaySeconds: this._delaySeconds,
      times: this._times,
    };
  }

  /**
   * Start the loop. `spell` goes after `study` in the command; `label` is
   * the name shown in messages. `delaySeconds` is the wait between studies
   * (0 for none). `busy` names what else holds the action blocker, or null
   * when nothing does. `times`: stop after so many studies (0 for no end).
   */
  start(
    spell: string,
    label: string,
    delaySeconds: number,
    send: (cmd: string) => Promise<void>,
    echo: (msg: string) => void,
    busy: () => string | null,
    times = 0
  ): void {
    if (this._active) this._cleanup();

    this._active = true;
    this._spell = spell;
    this._label = label;
    this._delaySeconds = Math.max(0, delaySeconds);
    this._times = times;
    this._cycleCount = this.startFrom ?? 0;
    this.startFrom = null;
    this._sendFn = send;
    this._echoFn = echo;
    this._busyFn = busy;

    const wait =
      this._delaySeconds > 0 ? `, ${formatDelay(this._delaySeconds)} between studies` : '';
    const often = times > 0 ? formatStudies(times) : 'on repeat';
    echo(`[Autostudy: studying ${label}, ${often}${wait}]`);
    this._studyOrWait();
  }

  /** Change the wait between studies; it applies from the next study that finishes. */
  setDelay(delaySeconds: number, echo: (msg: string) => void): void {
    this._delaySeconds = Math.max(0, delaySeconds);
    this._onChange();
    echo(
      this._delaySeconds > 0
        ? `[Autostudy: ${formatDelay(this._delaySeconds)} between studies]`
        : '[Autostudy: no wait between studies]'
    );
  }

  /** Stop the loop. A study already under way still finishes in the game. */
  stop(echo?: (msg: string) => void): void {
    if (!this._active) {
      (echo ?? this._echoFn)?.('[Autostudy: not running]');
      return;
    }
    const midStudy = this._phase === 'starting' || this._phase === 'studying';
    this._finish(midStudy ? 'the study under way still finishes' : null, echo);
  }

  /**
   * Process a server output line. Called from onLine, after the action
   * blocker has seen the same line.
   */
  processServerLine(stripped: string): void {
    if (!this._active) return;

    if (stripped.includes(UNCONSCIOUS)) {
      this._finish('you fell unconscious');
      return;
    }
    if (stripped.includes(BOOK_VANISHED)) {
      this._finish('the spellbook vanished');
      return;
    }
    if (stripped.startsWith(BOOK_FELL_APART)) {
      this._finish('the book fell apart');
      return;
    }

    // The next study waited for something else: go once the blocker is free
    if (this._heldForOther) {
      if (!this._busyFn?.()) this._studyOrWait();
      return;
    }

    if (this._phase !== 'starting' && this._phase !== 'studying') return;

    if (stripped.includes(CONCENTRATION_BROKEN)) {
      this._finish('your study was interrupted');
      return;
    }
    if (stripped.startsWith(STUDY_REFUSED)) {
      this._finish('the game would not start the study');
      return;
    }

    if (this._phase === 'starting' && stripped.startsWith(STUDY_STARTED)) {
      this._clearStartTimer();
      this._phase = 'studying';
      this._onChange();
      return;
    }

    if (stripped.startsWith(BOOK_TOO_SIMPLE) && !this._stopAfterThis) {
      this._stopAfterThis = true;
      this._echoFn?.(
        '[Autostudy: this book is too simple to teach you anything, stopping after this study]'
      );
      return;
    }

    if (stripped.startsWith(STUDY_FINISHED)) {
      this._clearStartTimer();
      this._cycleCount++;
      if (this._stopAfterThis) {
        this._finish('the book is too simple for you');
        return;
      }
      if (this._times > 0 && this._cycleCount >= this._times) {
        this._finish('as many as you asked for');
        return;
      }
      this._phase = 'waiting';
      this._onChange();
      const wait = Math.max(NEXT_STUDY_DELAY, this._delaySeconds * 1000);
      this._later(wait, () => this._studyOrWait());
    }
  }

  /** Reset on disconnect. */
  reset(): void {
    this._cleanup();
    this._onChange();
  }

  /** Send the next study, or hold it while the blocker is busy with something else. */
  private _studyOrWait(): void {
    const other = this._busyFn?.();
    if (other) {
      if (!this._heldForOther) {
        this._heldForOther = true;
        this._echoFn?.(`[Autostudy: waiting, ${other.toLowerCase()} in progress]`);
      }
      this._phase = 'waiting';
      this._onChange();
      return;
    }
    this._heldForOther = false;
    this._phase = 'starting';
    this._onChange();
    this._clearStartTimer();
    this._startTimer = this._later(STUDY_START_TIMEOUT, () => {
      this._startTimer = null;
      if (this._phase === 'starting') {
        this._finish('no study started. Are you holding the book?');
      }
    });
    this._sendFn?.(`study ${this._spell}`);
  }

  private _finish(reason: string | null, echo?: (msg: string) => void): void {
    const fn = echo ?? this._echoFn;
    const studies = formatStudies(this._cycleCount);
    this._cleanup();
    this._onChange();
    fn?.(`[Autostudy: stopped after ${studies}${reason ? `, ${reason}` : ''}]`);
  }

  private _later(ms: number, fn: () => void): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      this._timers.delete(timer);
      if (this._active) fn();
    }, ms);
    this._timers.add(timer);
    return timer;
  }

  private _clearStartTimer(): void {
    if (this._startTimer === null) return;
    clearTimeout(this._startTimer);
    this._timers.delete(this._startTimer);
    this._startTimer = null;
  }

  private _cleanup(): void {
    for (const timer of this._timers) clearTimeout(timer);
    this._timers.clear();
    this._startTimer = null;
    // The action blocker lets go on its own when the game ends the study
    this._active = false;
    this._spell = null;
    this._label = null;
    this._phase = 'idle';
    this._cycleCount = 0;
    this._delaySeconds = 0;
    this._times = 0;
    this._stopAfterThis = false;
    this._heldForOther = false;
    this._sendFn = null;
    this._echoFn = null;
    this._busyFn = null;
  }

  private _onChange(): void {
    this.onChange?.();
  }
}

/** "1 study", "20 studies" */
export function formatStudies(n: number): string {
  return `${n} ${n === 1 ? 'study' : 'studies'}`;
}

/** "1 second", "5 seconds", "1.5 seconds". */
export function formatDelay(seconds: number): string {
  return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
}
