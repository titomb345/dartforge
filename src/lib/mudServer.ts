import type { MudServer } from '../types';

/**
 * The beta server (beta.dartmud.com) is a public test copy of DartMUD on the
 * upgraded LDMud 3.6 / PostgreSQL stack. Its characters are copies of the
 * live ones with the same names, so anything DartForge keeps per character
 * would mix beta play into the live records. Skill counts, improve counters
 * and session logs are kept apart on beta; aliases, triggers, settings and
 * maps are shared, so beta feels like home.
 */

export const BETA_HOST = 'beta.dartmud.com';

/** The outline around the game screen while it shows beta: the BETA tag's amber */
export const DEFAULT_BETA_OUTLINE_COLOR = '#f59e0b';

/**
 * The name a character's kept-apart records are filed under: the character
 * on live, `<name>.beta` on beta (skills-<name>.beta.json, counters:<name>.beta).
 */
export function recordsName(character: string, server: MudServer): string {
  return server === 'beta' ? `${character}.beta` : character;
}

/**
 * sessionStorage key: the server the live connection went to. sessionStorage
 * outlives a webview reload but not the app, which is exactly the lifetime of
 * the backend's TCP session, so a reload mid-session still files beta play
 * under beta.
 */
const SESSION_SERVER_KEY = 'dartforge:server';

export function readSessionServer(): MudServer {
  try {
    return sessionStorage.getItem(SESSION_SERVER_KEY) === 'beta' ? 'beta' : 'live';
  } catch {
    return 'live';
  }
}

export function writeSessionServer(server: MudServer): void {
  try {
    sessionStorage.setItem(SESSION_SERVER_KEY, server);
  } catch {
    // Storage unavailable: a reload falls back to live
  }
}
