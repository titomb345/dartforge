/**
 * Gets the game's room numbers and vitals going again after a reconnect.
 *
 * DartMUD sends Room.Info and Char.Vitals every few seconds, but a login
 * answered "You are already playing, reconnecting to old object" often gets
 * none for the rest of the session (most of the resumed logins of Dec 15
 * to 23 2026; a full login always got them). The re-sent greeting changes
 * nothing. A likely reason is that the game still holds the old
 * connection's subscriptions and takes the greeting for no change, so this
 * takes them back first and then asks anew; if that brings nothing, it
 * turns GMCP itself off and on. Which of the two the game answers is not
 * known yet: each step goes in the session log ("[gmcp] DartForge.Restart").
 * Before either, the backend takes the game's own offer of GMCP when it
 * makes one at the login (GmcpWill in connection.rs), logged the same way.
 *
 * When neither helps, the player is told once, and only after they moved
 * with nothing coming in: the game sends changes only, so silence while
 * standing still means nothing.
 */

/** What Core.Supports.Set asks for (GMCP_SUPPORTS in connection.rs), taken back */
const SUPPORTS_REMOVE =
  'Core.Supports.Remove ["Core", "Char", "Char.Vitals", "Char.Status", "Char.Body", ' +
  '"Char.Skills", "Char.Items", "Char.Afflictions", "Char.Defences", "Room", "Room.Info", "Comm", ' +
  '"Comm.Channel", "Group", "Game", "Client.Media"]';

/** The game checks for changes every 4 seconds: a step gets two checks */
export const GMCP_STEP_WAIT_MS = 9000;
/** Moves that must bring nothing before the player is told */
const SILENT_MOVES = 4;

/** Packages that show the updates are running (chat comes either way) */
const LIVE_PACKAGES = new Set(['Room.Info', 'Char.Vitals']);

const MOVE_RE = /^(?:n|s|e|w|ne|nw|se|sw|u|d|(?:north|south)(?:east|west)?|east|west|up|down)$/i;

export const GMCP_SILENT_NOTICE =
  'The game is not sending room numbers after this reconnect, so the map goes by room text alone. Quitting and logging back in brings them back.';

export interface GmcpRestartDeps {
  /** Did the game agree to GMCP on this connection? */
  agreed(): Promise<boolean>;
  send(message: string): Promise<void>;
  /** Core.Hello and Core.Supports.Set again */
  hello(): Promise<void>;
  /** Telnet: GMCP off, on, and the greeting again */
  renegotiate(): Promise<void>;
  /** For the session log */
  log(step: string): void;
  /** Tell the player */
  notify(text: string): void;
}

export class GmcpRestart {
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Steps taken so far; null: not watching */
  private step: number | null = null;
  private moves = 0;

  constructor(private readonly deps: GmcpRestartDeps) {}

  /** The character is in, on a connection the game resumed */
  start(): void {
    this.stop();
    this.step = 0;
    this.moves = 0;
    this.wait();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.step = null;
  }

  /** A GMCP message came in */
  received(pkg: string): void {
    if (this.step === null || !LIVE_PACKAGES.has(pkg)) return;
    if (this.step > 0) this.deps.log(`updates came back after step ${this.step}`);
    this.stop();
  }

  /** A command went out */
  sent(command: string): void {
    // Only once every step had its wait
    if (this.step !== 3 || !MOVE_RE.test(command.trim())) return;
    if (++this.moves < SILENT_MOVES) return;
    // The last move's own update may still be on its way
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.stop();
      this.deps.log('no updates');
      this.deps.notify(GMCP_SILENT_NOTICE);
    }, GMCP_STEP_WAIT_MS);
  }

  private wait(): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.next();
    }, GMCP_STEP_WAIT_MS);
  }

  private async next(): Promise<void> {
    const step = this.step;
    if (step === null) return;
    if (step === 2) {
      this.step = 3;
      return;
    }
    try {
      if (!(await this.deps.agreed())) {
        // (Unless a new connection started over meanwhile)
        if (this.step === step && !this.timer) this.stop();
        return;
      }
      if (this.step !== step || this.timer) return;
      this.step = step + 1;
      if (step === 0) {
        this.deps.log('step 1: Core.Supports.Remove, then the greeting');
        await this.deps.send(SUPPORTS_REMOVE);
        await this.deps.hello();
      } else {
        this.deps.log('step 2: GMCP off and on');
        await this.deps.renegotiate();
      }
    } catch {
      // Not connected any more, most likely: onStatus stops the watch
    }
    if (this.step === step + 1 && !this.timer) this.wait();
  }
}
