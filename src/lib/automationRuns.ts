import type { AutoKind } from './automationItems';
import { wait, type CommandRunner } from './commandUtils';

/** One alias, trigger or timer that went off, for "Just went off" */
export interface Run {
  kind: AutoKind;
  id: string;
  /** Times in a row, less than a minute apart */
  times: number;
  at: number;
  /** Of those, how many with hardly a moment between: a trigger that sets itself off */
  fast: number;
}

const KEPT = 100;
const IN_A_ROW_MS = 60_000;
const FAST_MS = 2_000;
/** A trigger can go off many times a second: whoever watches hears of it this often */
const TELL_MS = 250;

/** What a runner is asked that changes nothing */
const SAYS_NOTHING = new Set([
  'expand',
  'getVariables',
  'getSkillCount',
  'findSkill',
  'getGameTime',
  'getCounter',
  'getMovementMode',
  'isMuted',
]);

/** What goes off, and the last error of each script; for this session only */
export class RunLog {
  /** The latest last */
  private readonly runs = new Map<string, Run>();
  private readonly errors = new Map<string, string>();
  private readonly watchers = new Set<() => void>();
  private telling: ReturnType<typeof setTimeout> | null = null;
  /** Triggers and timers are stopped until the player starts them again */
  paused = false;
  private stops = 0;
  /** Changes with everything shown, for useSyncExternalStore */
  version = 0;

  went(kind: AutoKind, id: string, now = Date.now()): void {
    const before = this.runs.get(id);
    this.runs.delete(id);
    const times = before && now - before.at < IN_A_ROW_MS ? before.times + 1 : 1;
    const fast = before && now - before.at < FAST_MS ? before.fast + 1 : 1;
    this.runs.set(id, { kind, id, times, at: now, fast });
    // It ran again: an old error no longer counts, a new one follows
    this.errors.delete(id);
    if (this.runs.size > KEPT) this.runs.delete(this.runs.keys().next().value!);
    this.tell();
  }

  failed(id: string, message: string): void {
    this.errors.set(id, message);
    this.tell();
  }

  /** Its script was changed: what went wrong before says nothing about it */
  mended(id: string): void {
    if (this.errors.delete(id)) this.tell(true);
  }

  latest(): Run[] {
    return [...this.runs.values()].reverse();
  }

  of(id: string): Run | undefined {
    return this.runs.get(id);
  }

  errorOf(id: string): string | undefined {
    return this.errors.get(id);
  }

  /** Also ends what they have running: a loop, a long wait */
  stopAll(): void {
    this.paused = true;
    this.stops++;
    this.tell(true);
  }

  startAll(): void {
    this.paused = false;
    this.tell(true);
  }

  /** `runner` until the player stops everything; what is running then ends at its next command */
  stoppable(runner: CommandRunner): CommandRunner {
    const from = this.stops;
    let told = false;
    const check = () => {
      if (this.stops !== from) throw new Stopped();
    };
    /** A script that catches its errors and tries again would never end: the second time it hangs */
    const checkOrHang = async () => {
      if (this.stops === from) return;
      if (told) await new Promise(() => {});
      told = true;
      throw new Stopped();
    };
    const own = Object.fromEntries(
      Object.entries(runner).map(([name, does]) => [
        name,
        SAYS_NOTHING.has(name)
          ? does
          : (...args: unknown[]) => {
              check();
              return (does as (...args: unknown[]) => unknown)(...args);
            },
      ])
    ) as unknown as CommandRunner;
    return {
      ...own,
      send: async (text) => {
        await checkOrHang();
        await runner.send(text);
      },
      wait: async (ms) => {
        await checkOrHang();
        await (runner.wait ?? wait)(ms);
        await checkOrHang();
      },
    };
  }

  subscribe = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => this.watchers.delete(watcher);
  };

  private tell(now = false): void {
    this.version++;
    if (this.watchers.size === 0) return;
    if (now) {
      for (const watcher of [...this.watchers]) watcher();
      return;
    }
    this.telling ??= setTimeout(() => {
      this.telling = null;
      for (const watcher of [...this.watchers]) watcher();
    }, TELL_MS);
  }
}

/** Thrown into a script or a list of commands the player stopped: not an error */
export class Stopped extends Error {}

export const automationRuns = new RunLog();
