/**
 * The /auto commands go on after a lost connection, and after DartForge was
 * closed, as long as the character never quit. What runs is written down per
 * character while it runs; after the next login each is started again with its
 * own "on", from where it was (`startFrom`).
 */

/** What this needs of the engines, by their command ("/autochannel") */
export type AutoEngines = Record<
  string,
  {
    getState(): { active: boolean };
    /** What "on" alone would lose; plain data */
    progress?(): unknown;
    /** For the next start only */
    startFrom?: unknown;
  }
>;

/** Progress by command; null where there is none to speak of */
export type RunningAutos = Record<string, unknown>;

export interface KeptAutos {
  autos: RunningAutos;
  /** Last known to run (ms) */
  at: number;
}

/** A login that is no "reconnecting to old object" (the game went down): this long after */
const GONE_LIMIT_MS = 60 * 60_000;

export function runningAutos(engines: AutoEngines): RunningAutos {
  const running: RunningAutos = {};
  for (const [command, engine] of Object.entries(engines))
    if (engine.getState().active) running[command] = engine.progress?.() ?? null;
  return running;
}

/** `stillIn`: the game says that the character never left */
export const mayGoOn = (kept: KeptAutos, stillIn: boolean, now: number) =>
  stillIn || now - kept.at < GONE_LIMIT_MS;

/** Starts them again, but none that was started meanwhile. `run` takes a command as typed. */
export async function goOnWith(
  autos: RunningAutos,
  engines: AutoEngines,
  run: (command: string) => Promise<unknown>
): Promise<void> {
  for (const [command, progress] of Object.entries(autos)) {
    const engine = engines[command];
    if (!engine || engine.getState().active) continue;
    engine.startFrom = progress;
    await run(`${command} on`);
    engine.startFrom = null;
  }
}

const key = (character: string) => `dartforge:running-autos:${character.toLowerCase()}`;

export function loadAutos(character: string): KeptAutos | null {
  try {
    const kept = JSON.parse(localStorage.getItem(key(character)) ?? 'null') as KeptAutos | null;
    return kept && typeof kept.at === 'number' && kept.autos ? kept : null;
  } catch {
    return null;
  }
}

/** Nothing running: nothing is kept */
export function saveAutos(character: string, autos: RunningAutos, at: number): void {
  try {
    if (Object.keys(autos).length === 0) localStorage.removeItem(key(character));
    else localStorage.setItem(key(character), JSON.stringify({ autos, at }));
  } catch {
    // No room or no storage: they stop with the connection
  }
}
