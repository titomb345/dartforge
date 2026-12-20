/**
 * What the player is waiting for between asking to connect and the login
 * prompt. The game can take half a minute to get there, so the status bar and
 * the game screen say what is going on (LoginWaitNotice.tsx,
 * useMudConnection.ts).
 *
 * The startup wait, recorded on both ports (Dec 20 2026):
 *
 *    0.3s  Welcome to DartMUD.
 *          Ferdarchi is finishing startup, please wait a moment...>
 *    4s    .            (a dot every 2 to 4 seconds, no newline)
 *   30s    Startup is taking longer than expected -- proceeding to login.
 *          Enter your Character Name (direct login) or Email Address ...
 *          Character Name or Email:
 *
 * The game had been up for more than four days at the time, so the notice does
 * not mean it has just been rebooted. Every new connection waits the full 30
 * seconds, and commands sent meanwhile are answered "What ?". On other days
 * the prompt follows the welcome line at once.
 */
import { stripAnsi } from './ansiUtils';

export type LoginWaitPhase =
  /** Reaching the server */
  | 'connecting'
  /** Connected, no login prompt yet */
  | 'prompt'
  /** The game said it is still starting up */
  | 'startup';

export interface LoginWait {
  phase: LoginWaitPhase;
  /** When the phase began (ms) */
  since: number;
}

/** How long the game holds a login back before it lets the player in anyway */
export const STARTUP_WAIT_SECONDS = 30;
/** Past this the wait is longer than any seen */
const STARTUP_OVERDUE_SECONDS = 40;
/** A wait this short is an ordinary connect: not worth a notice */
const BRIEF_WAIT_SECONDS = 2;

/** "Ferdarchi is finishing startup, please wait a moment..." */
const STARTUP_RE = /please wait|(?:finishing|still) start/i;
/** A login prompt waiting for input: "Character Name or Email: " */
const LOGIN_PROMPT_RE = /(?:name|email|password)[^\n:]*:\s*$/i;
/** Text kept to find a prompt or notice that two reads cut in half */
const SEEN_MAX = 2000;

export interface LoginOutput {
  /**
   * Set when this output completes the first login prompt: everything the
   * game has said so far, colors removed, so a prompt cut in half by two
   * reads is still recognized
   */
  promptText: string | null;
  /** This output is the game saying it is still starting up */
  startupNotice: boolean;
}

export class LoginWaitTracker {
  private wait: LoginWait | null = null;
  /** Connected, and the first login prompt has not come yet */
  private awaitingPrompt = false;
  private seen = '';

  constructor(
    private readonly onChange: (wait: LoginWait | null) => void,
    private readonly now: () => number = Date.now
  ) {}

  private set(phase: LoginWaitPhase | null): void {
    if ((this.wait?.phase ?? null) === phase) return;
    this.wait = phase && { phase, since: this.now() };
    this.onChange(this.wait);
  }

  /**
   * A connection status from the backend. Its progress messages end in "..."
   * ("Connecting to dartmud.com..."); its final ones don't. Returns true when
   * this one is a connection attempt failing for good.
   */
  status(connected: boolean, message: string): boolean {
    const wasConnecting = this.wait?.phase === 'connecting';
    this.awaitingPrompt = connected;
    this.seen = '';
    if (connected) {
      this.set('prompt');
      return false;
    }
    const inProgress = message.endsWith('...');
    this.set(inProgress ? 'connecting' : null);
    return wasConnecting && !inProgress && message !== 'Disconnected';
  }

  /** Text from the game, as it arrived */
  output(data: string): LoginOutput {
    if (!this.awaitingPrompt) return { promptText: null, startupNotice: false };
    this.seen = (this.seen + data).slice(-SEEN_MAX);
    const text = stripAnsi(this.seen);
    if (LOGIN_PROMPT_RE.test(text)) {
      this.finish();
      return { promptText: text, startupNotice: false };
    }
    const startupNotice = this.wait?.phase !== 'startup' && STARTUP_RE.test(text);
    if (startupNotice) this.set('startup');
    return { promptText: null, startupNotice };
  }

  /** The prompt came, or a character is in: nothing left to wait for */
  finish(): void {
    this.awaitingPrompt = false;
    this.seen = '';
    this.set(null);
  }
}

/** The status bar's line for a wait, or null while it is too short to mention */
export function loginWaitText(
  phase: LoginWaitPhase,
  seconds: number,
  statusMessage: string
): string | null {
  if (phase === 'startup') {
    return seconds <= STARTUP_OVERDUE_SECONDS
      ? `DartMUD is still starting up. Login should open after about ${STARTUP_WAIT_SECONDS}s (${seconds}s so far)`
      : `DartMUD is still starting up after ${seconds}s, longer than usual. Keep waiting, or reconnect to try again`;
  }
  if (seconds < BRIEF_WAIT_SECONDS) return null;
  return phase === 'connecting'
    ? `${statusMessage} ${seconds}s`
    : `Connected. Waiting for DartMUD to ask for your name... ${seconds}s`;
}

/** What the game screen says under the game's own startup notice, in lines
 *  short enough not to wrap */
export function startupNoticeLines(autoLogin: boolean): string[] {
  const next = autoLogin
    ? 'You will be logged in when it is ready.'
    : 'The login prompt will appear below.';
  return [
    `DartMUD is not taking logins yet. This usually lasts about ${STARTUP_WAIT_SECONDS} seconds.`,
    `${next} Reconnecting starts the wait over.`,
  ];
}
