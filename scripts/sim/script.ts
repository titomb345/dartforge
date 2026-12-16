/**
 * The player and the game server, simulated together: a seeded player walks
 * a generated world (world.ts) and the server answers, producing a script of
 * timed events: the commands the client sent, the room text and server lines
 * it got back, wilderness surveys, logins, and the game's Room.Info messages.
 * The driver (driver.ts) feeds that script to the real town engine, once with
 * Room.Info and once without, so both runs see exactly the same game.
 *
 * The player decides from the TRUE world (a person reading the screen), and
 * the server runs every command against the true state, in order:
 *  - ordinary moves, with some momentum (streets get walked end to end) and a
 *    taste for rooms not seen yet; doors are opened first most of the time,
 *    and closed behind now and then;
 *  - speedwalks: 2-6 moves sent at once, run by the server one by one (a move
 *    that fails leaves the rest running from the wrong room, as in the game);
 *  - looks, a direction the room does not have ("There is no exit in that
 *    direction."), a closed door ("The oak door is closed."), named moves to
 *    nothing ("Enter what?", "What ?"), chatter and typos ("What ?");
 *  - a move blocked by prose the client does not recognize (a guard), so the
 *    client never learns it failed;
 *  - a move whose room text the client misses (lag, a spam filter);
 *  - a move the client never saw sent (a follow, an untracked alias): the
 *    room text arrives with no command;
 *  - a teleport (a recall spell) to a room visited before, no move command;
 *  - logouts and logins, the app sometimes restarted in between (its map
 *    saved and loaded), sometimes a game reboot that renumbers rooms;
 *  - trips out of a gate into the wilderness and back in through a gate.
 *
 * Room.Info follows CLAUDE.md: the game checks on a fixed 4-second beat and
 * sends a message when the player's room changed since the last one sent, so
 * a room passed through between two beats gets none, and the message comes
 * after all the text the server sent before it. At login it comes right
 * after the login room's text, and again in answer to the client's greeting
 * a moment later (test-town-room-numbers.ts case 11: the second message of
 * the same visit). Town rooms' exits have blank destinations (live).
 *
 * Guesses (not stated by CLAUDE.md or the code), each marked where it is
 * made: the timings (latency, the server's pace through queued moves, think
 * times), all the rates, that "changed" means "another room than the last
 * one sent" (a player who leaves and comes back between two beats gets no
 * message), what a reboot renumbers (CLAUDE.md saw one Bedchamber change;
 * a full renumbering was never seen), and the reply texts the engine does
 * not read.
 */
import { DIR_WORD, REVERSE, exitFor, hexInfoJson, roomInfoJson, blockFor } from './world';
import type { Door, WExit, World, WRoom } from './world';
import type { TownDir, TownRoomBlock } from '../../src/lib/townParser';
import { Rng } from './rng';

export type SimEvent =
  /** The client sent a command (the driver tracks every one, as live) */
  | { t: number; kind: 'send'; cmd: string }
  /** Room text for true room `room`; `missed`: it never reached the mapper */
  | { t: number; kind: 'block'; room: number; block: TownRoomBlock; missed: boolean }
  /** A server line that is not room text */
  | { t: number; kind: 'line'; text: string }
  /** A wilderness survey at `hex`; `anchorKnown`: the hex engine knows where it is */
  | { t: number; kind: 'survey'; hex: string; anchorKnown: boolean }
  /** A GMCP Room.Info: for true room `room`, or for a hex */
  | {
      t: number;
      kind: 'info';
      json: string;
      room: number | null;
      why: 'beat' | 'login' | 'greeting';
    }
  /** A login line; `restart`: the app was restarted before it */
  | { t: number; kind: 'login'; restart: boolean }
  | { t: number; kind: 'logout'; reboot: '' | 'partial' | 'full'; renumbered: number }
  /** Score the engine here: `truth` is the player's true room (null outdoors) */
  | { t: number; kind: 'check'; step: number; truth: number | null; action: string };

/** How often the player does each thing (all guesses, tuned to stress the engine) */
export interface Rates {
  /** Per town action (weights, normalized) */
  move: number;
  burst: number;
  look: number;
  noExit: number;
  namedFail: number;
  chatter: number;
  unseen: number;
  recall: number;
  logout: number;
  idle: number;
  /** Per move the server carries out: the client misses its room text */
  missed: number;
  /** Per move: blocked by prose the client does not recognize */
  silentFail: number;
  /** Per closed door in the way: the player opens it first */
  openFirst: number;
  /** Per door passed: the player closes it behind */
  closeBehind: number;
  /** Per logout: the game reboots meanwhile */
  reboot: number;
  /** Per reboot: every town room gets a new number (else only some indoor rooms) */
  fullRenumber: number;
  /** Per login: the app was restarted (map saved and loaded, fresh engine) */
  restart: number;
  /** Per survey: the hex engine knows the player's hex (an anchor to learn and use) */
  anchorKnown: number;
}

export const DEFAULT_RATES: Rates = {
  move: 0.62,
  burst: 0.08,
  look: 0.05,
  noExit: 0.03,
  namedFail: 0.02,
  chatter: 0.06,
  unseen: 0.03,
  recall: 0.006,
  logout: 0.006,
  idle: 0.01,
  missed: 0.03,
  silentFail: 0.015,
  openFirst: 0.8,
  closeBehind: 0.5,
  reboot: 0.15,
  fullRenumber: 0.25,
  restart: 0.5,
  anchorKnown: 0.9,
};

export interface Script {
  events: SimEvent[];
  /** True town rooms the player stood in */
  visited: Set<number>;
  /** What happened, by kind (for the report) */
  stats: Record<string, number>;
}

/** The Room.Info beat (CLAUDE.md: a fixed 4-second beat) */
const BEAT_MS = 4000;
const HEX_DIRS = ['n', 'ne', 'se', 's', 'sw', 'nw'];
const HEX_STEP: Record<string, [number, number]> = {
  n: [0, -1],
  ne: [1, -1],
  se: [1, 0],
  s: [0, 1],
  sw: [-1, 1],
  nw: [-1, 0],
};
const CHATTER = ['say hello', 'inventory', 'look at sign', 'emote stretches', 'drink water'];
const TYPOS = ['inventroy', 'sya hello', 'lok at sign', 'emtoe stretches'];

type Here = { room: number } | { hex: string };

class Sim {
  events: SimEvent[] = [];
  t = 1_000_000;
  here: Here;
  online = false;
  doorOpen: boolean[];
  /** Next beat time (the phase is random per run) */
  private nextBeat: number;
  /** What the last Room.Info described ('r12', 'h0:3,4') */
  private lastSent: string | null = null;
  private hexNums = new Map<string, string>();
  /** When the server finished the last command (it runs them one by one) */
  private serverFree = 0;
  private prevRoom = -1;
  private lastCmd = '';
  visited = new Set<number>();
  step = 0;
  stats: Record<string, number> = {};
  /** Wilderness steps left before heading back in */
  private wander = 0;
  private outGate = 0;

  constructor(
    private world: World,
    private rng: Rng,
    private rates: Rates
  ) {
    this.doorOpen = world.doors.map((d) => d.initiallyOpen);
    this.nextBeat = this.t + rng.int(0, BEAT_MS - 1);
    // The player starts in the first town, at its gate or on a street
    const starts = world.rooms.filter(
      (r) => r.town === 0 && (r.kind === 'street' || r.kind === 'gate')
    );
    this.here = { room: rng.pick(starts).id };
  }

  private count(k: string, n = 1): void {
    this.stats[k] = (this.stats[k] ?? 0) + n;
  }

  private room(): WRoom | null {
    return 'room' in this.here ? this.world.rooms[this.here.room] : null;
  }

  private open = (d: Door) => this.doorOpen[d.id];

  // -------------------------------------------------------------------------
  // Server side
  // -------------------------------------------------------------------------

  /** Let the clock run to `time`, sending the beats that fall before it */
  private advanceTo(time: number): void {
    while (this.nextBeat <= time) {
      this.beat(this.nextBeat);
      this.nextBeat += BEAT_MS;
    }
    if (time > this.t) this.t = time;
  }

  private locKey(): string {
    return 'room' in this.here ? `r${this.here.room}` : `h${this.here.hex}`;
  }

  /** Room.Info for where the player is now */
  private info(at: number, why: 'beat' | 'login' | 'greeting'): void {
    let json: string;
    let room: number | null = null;
    if ('room' in this.here) {
      room = this.here.room;
      json = roomInfoJson(this.world.rooms[room]);
    } else {
      let num = this.hexNums.get(this.here.hex);
      if (!num) this.hexNums.set(this.here.hex, (num = this.rng.hex12()));
      json = hexInfoJson(num);
    }
    this.events.push({ t: at, kind: 'info', json, room, why });
    this.lastSent = this.locKey();
    this.count(`info:${why}`);
  }

  /** One beat: a message when the room is another than the last one sent.
   *  (Guess: a player who left and came back between two beats gets none.) */
  private beat(at: number): void {
    if (!this.online) return;
    if (this.locKey() !== this.lastSent) this.info(at, 'beat');
  }

  /** When the server gets to a command sent at `sent`. Guesses: 120-450 ms
   *  of latency (2% of the time a lag spike of seconds), and 250-700 ms
   *  between two moves it runs back to back. */
  private serverTime(sent: number): number {
    let lat = this.rng.int(120, 450);
    if (this.rng.chance(0.02)) lat += this.rng.int(2000, 6000);
    const at = Math.max(sent + lat, this.serverFree + this.rng.int(250, 700));
    this.serverFree = at;
    return at;
  }

  private emitBlock(room: WRoom, at: number, missed: boolean): void {
    this.events.push({
      t: at,
      kind: 'block',
      room: room.id,
      block: blockFor(room, at, this.open),
      missed,
    });
    if (missed) this.count('missed blocks');
    this.visited.add(room.id);
  }

  private line(at: number, text: string): void {
    this.events.push({ t: at, kind: 'line', text });
  }

  private survey(at: number, hex: string): void {
    this.events.push({
      t: at,
      kind: 'survey',
      hex,
      anchorKnown: this.rng.chance(this.rates.anchorKnown),
    });
  }

  private check(action: string): void {
    const truth = 'room' in this.here ? this.here.room : null;
    this.events.push({ t: this.t, kind: 'check', step: this.step++, truth, action });
  }

  /** A command leaves the client. The server state only changes when it runs
   *  one (run), which first sends the beats before it, so a send never needs
   *  to: the events are put in time order at the end. */
  private send(cmd: string, at: number): void {
    this.events.push({ t: at, kind: 'send', cmd });
  }

  /**
   * The server runs one command at `at` against the true state. `missed`:
   * if it moves the player, the room text never reaches the mapper;
   * `blocked`: a move the game refuses with prose the client cannot read.
   */
  private run(cmd: string, at: number, flags: { missed?: boolean; blocked?: boolean } = {}): void {
    this.advanceTo(at);
    if (!('room' in this.here)) {
      this.runOutdoors(cmd, at);
      return;
    }
    const room = this.world.rooms[this.here.room];
    if (cmd === 'l') {
      this.emitBlock(room, at, false);
      return;
    }
    const door = /^(open|close) (\w+) (\w+)$/.exec(cmd);
    if (door) {
      const e = room.exits.find((x) => x.dir === door[2] && x.door?.noun === door[3]);
      if (e?.door) {
        this.doorOpen[e.door.id] = door[1] === 'open';
        this.line(at, `You ${door[1]} the ${e.door.material} ${e.door.noun}.`);
      } else this.line(at, `${door[1] === 'open' ? 'Open' : 'Close'} what?`);
      return;
    }
    if (CHATTER.includes(cmd)) {
      this.line(at, 'Ok.');
      return;
    }
    if (TYPOS.includes(cmd)) {
      this.line(at, 'What ?');
      return;
    }
    const exit = exitFor(room, cmd);
    if (!exit) {
      const isDir = Object.keys(DIR_WORD).includes(cmd);
      this.line(
        at,
        isDir
          ? 'There is no exit in that direction.'
          : cmd.startsWith('enter ')
            ? 'Enter what?'
            : 'What ?'
      );
      this.count('failed: no such exit');
      return;
    }
    if (exit.door && !this.doorOpen[exit.door.id]) {
      this.line(at, `The ${exit.door.material} ${exit.door.noun} is closed.`);
      this.count('failed: closed door');
      return;
    }
    if (flags.blocked) {
      // Guess at the words; what matters is that no failure pattern knows them
      this.line(at, 'A burly guard eyes you, and you think better of going that way.');
      this.count('failed: unrecognized');
      return;
    }
    this.move(room, exit, at, !!flags.missed);
  }

  /** The player goes through `exit` of `room` */
  private move(room: WRoom, exit: WExit, at: number, missed: boolean): void {
    if (exit.to === null) {
      this.here = { hex: exit.hex! };
      this.outGate = room.id;
      this.wander = this.rng.int(0, 4);
      this.survey(at, exit.hex!);
      this.count('wilderness trips');
      return;
    }
    this.prevRoom = room.id;
    this.here = { room: exit.to };
    this.emitBlock(this.world.rooms[exit.to], at, missed);
  }

  /** A command in the wilderness: a hex step, or the step back in through a gate */
  private runOutdoors(cmd: string, at: number): void {
    const hex = (this.here as { hex: string }).hex;
    const gate = this.world.gates.find((g) => g.hex === hex && g.back === cmd);
    if (gate) {
      this.prevRoom = -1;
      this.here = { room: gate.room };
      this.emitBlock(this.world.rooms[gate.room], at, false);
      return;
    }
    const step = HEX_STEP[cmd];
    if (!step) return;
    const m = /^(\d+):(-?\d+),(-?\d+)$/.exec(hex)!;
    this.here = { hex: `${m[1]}:${Number(m[2]) + step[0]},${Number(m[3]) + step[1]}` };
    this.survey(at, this.here.hex);
  }

  // -------------------------------------------------------------------------
  // Player side
  // -------------------------------------------------------------------------

  /** Think time before the next action. Guess: mostly 0.5-3.5 s, sometimes longer. */
  private think(): number {
    return this.rng.chance(0.1) ? this.rng.int(5000, 20000) : this.rng.int(500, 3500);
  }

  /** The exit an ordinary walk takes: momentum along streets, a taste for new rooms */
  private chooseExit(room: WRoom, prev: number, last: string, outdoorsOk = true): WExit | null {
    const options: [WExit, number][] = room.exits.map((e) => {
      let w = 2;
      if (e.to === null) w = outdoorsOk ? 0.35 : 0;
      else {
        if (e.dir && e.cmd === last) w = 5;
        if (e.to === prev) w = 0.6;
        if (!this.visited.has(e.to)) w *= 1.5;
      }
      return [e, w];
    });
    return this.rng.weighted(options) ?? null;
  }

  /** One ordinary move, opening a closed door first (usually) and closing it after (sometimes) */
  private actMove(): void {
    const room = this.room()!;
    const exit = this.chooseExit(room, this.prevRoom, this.lastCmd);
    if (!exit) return this.actLook();
    let s = this.t + this.think();
    if (exit.door && !this.doorOpen[exit.door.id] && this.rng.chance(this.rates.openFirst)) {
      const cmd = `open ${exit.dir} ${exit.door.noun}`;
      this.send(cmd, s);
      this.run(cmd, this.serverTime(s));
      this.check('open door');
      s = this.t + this.rng.int(200, 900);
    }
    this.send(exit.cmd, s);
    this.lastCmd = exit.cmd;
    const before = this.locKey();
    const missed = this.rng.chance(this.rates.missed);
    const blocked = this.rng.chance(this.rates.silentFail);
    this.run(exit.cmd, this.serverTime(s), { missed, blocked });
    this.check(`move ${exit.cmd}${note(missed, blocked)}`);
    const now = this.room();
    if (exit.door && exit.dir && now && this.locKey() !== before) {
      if (this.doorOpen[exit.door.id] && this.rng.chance(this.rates.closeBehind)) {
        const cmd = `close ${REVERSE[exit.dir]} ${exit.door.noun}`;
        const c = this.t + this.rng.int(200, 900);
        this.send(cmd, c);
        this.run(cmd, this.serverTime(c));
        this.check('close door');
      }
    }
  }

  /** A speedwalk: a path planned on the true map, sent at once, run one by one */
  private actBurst(): void {
    const k = this.rng.int(2, 6);
    const cmds: string[] = [];
    let at = this.room()!;
    let prev = this.prevRoom;
    let last = this.lastCmd;
    for (let i = 0; i < k; i++) {
      const e = this.chooseExit(at, prev, last, false);
      if (!e || e.to === null) break;
      cmds.push(e.cmd);
      prev = at.id;
      last = e.cmd;
      at = this.world.rooms[e.to];
    }
    if (cmds.length === 0) return this.actLook();
    const s = this.t + this.think();
    cmds.forEach((c, i) => this.send(c, s + i * 25));
    this.count('speedwalks');
    for (const c of cmds) {
      this.lastCmd = c;
      const missed = this.rng.chance(this.rates.missed);
      const blocked = this.rng.chance(this.rates.silentFail);
      this.run(c, this.serverTime(s), { missed, blocked });
      this.check(`walk ${c}${note(missed, blocked)}`);
    }
  }

  private actLook(): void {
    const s = this.t + this.think();
    this.send('l', s);
    this.run('l', this.serverTime(s));
    this.check('look');
  }

  /** A direction the room does not have */
  private actNoExit(): void {
    const room = this.room()!;
    const have = new Set(room.exits.map((e) => e.dir));
    const options = (Object.keys(DIR_WORD) as TownDir[]).filter((d) => !have.has(d));
    if (options.length === 0) return this.actLook();
    const cmd = this.rng.pick(options);
    const s = this.t + this.think();
    this.send(cmd, s);
    this.run(cmd, this.serverTime(s));
    this.check(`bump ${cmd}`);
  }

  /** A named move to nothing: "out" where there is no out, "enter shed" */
  private actNamedFail(): void {
    const room = this.room()!;
    const cmd = !exitFor(room, 'out') && this.rng.chance(0.5) ? 'out' : 'enter shed';
    if (exitFor(room, cmd)) return this.actLook();
    const s = this.t + this.think();
    this.send(cmd, s);
    this.run(cmd, this.serverTime(s));
    this.check(`dead ${cmd}`);
  }

  private actChatter(): void {
    const typo = this.rng.chance(0.25);
    const cmd = typo ? this.rng.pick(TYPOS) : this.rng.pick(CHATTER);
    const s = this.t + this.think();
    this.send(cmd, s);
    this.run(cmd, this.serverTime(s));
    this.check(typo ? 'typo' : 'chatter');
  }

  /** The server moves the player and the client tracked no command for it */
  private actUnseen(): void {
    const room = this.room()!;
    const options = room.exits.filter(
      (e) => e.to !== null && (!e.door || this.doorOpen[e.door.id])
    );
    if (options.length === 0) return this.actLook();
    const exit = this.rng.pick(options);
    const at = this.serverTime(this.t + this.think());
    this.advanceTo(at);
    this.move(room, exit, at, false);
    this.count('unseen moves');
    this.check(`unseen ${exit.cmd}`);
  }

  /** A recall to a room visited before: no move command, an arrival far away */
  private actRecall(): void {
    const here = this.room()!;
    const options = [...this.visited].filter((id) => id !== here.id);
    if (options.length === 0) return this.actLook();
    const dest = this.world.rooms[this.rng.pick(options)];
    const s = this.t + this.think();
    this.send('cast recall', s);
    const at = this.serverTime(s) + this.rng.int(500, 1500);
    this.advanceTo(at);
    this.line(at, 'You feel a sharp tug, and the world spins away.');
    this.prevRoom = -1;
    this.here = { room: dest.id };
    this.emitBlock(dest, at, false);
    this.count('recalls');
    this.check('recall');
  }

  /** Log out, maybe a reboot meanwhile, then log back in where the player was */
  private actLogout(): void {
    const at = this.t + this.think();
    this.advanceTo(at);
    let reboot: '' | 'partial' | 'full' = '';
    let renumbered = 0;
    if (this.rng.chance(this.rates.reboot)) {
      // Guess: CLAUDE.md saw town rooms keep their numbers through a reboot,
      // but one Bedchamber change later; a full renumbering was never seen
      reboot = this.rng.chance(this.rates.fullRenumber) ? 'full' : 'partial';
      for (const r of this.world.rooms) {
        if (reboot === 'full' || (r.indoors && this.rng.chance(0.15))) {
          r.oldNums.push(r.num);
          r.num = this.rng.hex12();
          renumbered++;
        }
      }
      this.count(`reboots (${reboot})`);
      this.hexNums.clear(); // hex numbers change at every reboot (CLAUDE.md)
    }
    this.events.push({ t: at, kind: 'logout', reboot, renumbered });
    this.online = false;
    this.count('logouts');
    this.login(at + this.rng.int(120_000, 5_400_000));
  }

  /** A login: the room text of where the player stands, then the login burst's
   *  Room.Info, then the answer to the client's greeting */
  private login(at: number): void {
    this.advanceTo(at);
    const restart = this.rng.chance(this.rates.restart);
    this.events.push({ t: at, kind: 'login', restart });
    if (restart) this.count('app restarts');
    this.online = true;
    this.serverFree = at;
    this.prevRoom = -1;
    const room = this.room();
    const shown = at + this.rng.int(100, 300);
    this.advanceTo(shown);
    if (room) this.emitBlock(room, shown, false);
    else this.survey(shown, (this.here as { hex: string }).hex);
    this.info(shown, 'login');
    const greet = shown + this.rng.int(300, 1500);
    this.advanceTo(greet);
    this.info(greet, 'greeting');
    this.check('login');
  }

  private actIdle(): void {
    this.advanceTo(this.t + this.rng.int(60_000, 600_000));
  }

  /** Outdoors: a few hex steps, then back in through a gate (usually the same one) */
  private actOutdoors(): void {
    const hex = (this.here as { hex: string }).hex;
    const s = this.t + this.think();
    if (this.wander > 0) {
      this.wander--;
      const d = this.rng.pick(HEX_DIRS);
      this.send(d, s);
      this.run(d, this.serverTime(s));
      this.check(`hex ${d}`);
      return;
    }
    const same = this.world.gates.find((g) => g.room === this.outGate);
    const gate = same && this.rng.chance(0.7) ? same : this.rng.pick(this.world.gates);
    if (hex !== gate.hex) {
      // The walk back is summed up as one step onto the gate's hex
      this.send('w', s);
      this.advanceTo(this.serverTime(s));
      this.here = { hex: gate.hex };
      this.survey(this.t, gate.hex);
      this.check('hex back to a gate');
      return;
    }
    this.send(gate.back, s);
    this.run(gate.back, this.serverTime(s), { missed: this.rng.chance(this.rates.missed) });
    this.check(`enter gate ${gate.back}`);
  }

  generate(steps: number): void {
    this.login(this.t);
    while (this.step < steps) {
      if (!('room' in this.here)) {
        this.actOutdoors();
        continue;
      }
      const r = this.rates;
      const act = this.rng.weighted<() => void>([
        [() => this.actMove(), r.move],
        [() => this.actBurst(), r.burst],
        [() => this.actLook(), r.look],
        [() => this.actNoExit(), r.noExit],
        [() => this.actNamedFail(), r.namedFail],
        [() => this.actChatter(), r.chatter],
        [() => this.actUnseen(), r.unseen],
        [() => this.actRecall(), r.recall],
        [() => this.actLogout(), r.logout],
        [() => this.actIdle(), r.idle],
      ])!;
      act();
    }
    // Events were produced in order of decision; the stream is in order of time
    this.events.sort((a, b) => a.t - b.t);
  }
}

/** The script of one run: the same seed always gives the same script. A
 *  reboot renumbers rooms in `world` itself (WRoom.num, oldNums), so the
 *  scoring sees the numbers the game ended with: generate a fresh world
 *  for every script. */
export function generateScript(
  world: World,
  seed: number,
  steps: number,
  rates: Rates = DEFAULT_RATES
): Script {
  const sim = new Sim(world, new Rng(seed), rates);
  sim.generate(steps);
  return { events: sim.events, visited: sim.visited, stats: sim.stats };
}

/** What went wrong with a move, for the check's label */
function note(missed: boolean, blocked: boolean): string {
  return blocked ? ' (stopped, unrecognized line)' : missed ? ' (room text missed)' : '';
}
