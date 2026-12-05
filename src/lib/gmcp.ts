/**
 * GMCP viewer: what the game has sent on its GMCP side channel this app run.
 *
 * GMCP is structured data a MUD can send beside the text ("Char.Vitals
 * {...}", "Room.Info {...}"). Beta speaks it when asked, and the backend asks
 * on every beta connection (connection.rs); live refuses it. DartForge
 * doesn't act on any of it yet. Every message goes in the session log, and
 * /gmcp shows them on screen as they arrive and lists what has come in, so
 * we can see what beta offers before building on it.
 *
 * The state is per app run and shared by both tabs (only one of them is
 * ever on beta at a time in practice, and either can be).
 */

import type { GmcpPayload } from '../types';

export interface GmcpSeen {
  /** Messages of this package received this run */
  count: number;
  /** The newest one's data (the JSON as sent, empty when none) */
  last: string;
  /** When the newest one arrived */
  at: Date;
}

const seen = new Map<string, GmcpSeen>();
let shown = false;

/** Note a message for /gmcp's list */
export function recordGmcp(p: GmcpPayload, now = new Date()): void {
  const s = seen.get(p.package);
  if (s) {
    s.count++;
    s.last = p.data;
    s.at = now;
  } else {
    seen.set(p.package, { count: 1, last: p.data, at: now });
  }
}

/** Are messages shown on screen as they arrive? */
export function isGmcpShown(): boolean {
  return shown;
}

export function setGmcpShown(on: boolean): void {
  shown = on;
}

/** Every package received this run, by name */
export function gmcpSeen(): Array<[string, GmcpSeen]> {
  return [...seen.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/** The packages whose name is `name` (any case), or else starts with it */
export function findGmcp(name: string): Array<[string, GmcpSeen]> {
  const want = name.toLowerCase();
  const all = gmcpSeen();
  const exact = all.filter(([pkg]) => pkg.toLowerCase() === want);
  return exact.length > 0 ? exact : all.filter(([pkg]) => pkg.toLowerCase().startsWith(want));
}

/** One message as a screen line (magenta, so it stands apart from game text) */
export function formatGmcpLine(p: GmcpPayload): string {
  return `\x1b[35m[GMCP] ${p.package}${p.data ? ` ${p.data}` : ''}\x1b[0m\r\n`;
}
