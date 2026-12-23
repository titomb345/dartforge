/**
 * Hides the logo DartMUD sends before its login prompt: DartForge shows its
 * own splash in its place. Recorded Dec 23 2026 (both reads of a connect):
 *
 *   std/obj/master: Connect to login.c... SUCCESS!
 *    ______   _______  _______ ...          (eight lines of ASCII art)
 *                          -= 1991 - 2026 =-
 *   Welcome to The Lands of Ferdarchi!
 *
 *   Welcome to DartMUD.                      (from here on it is shown)
 *
 * The game sends it on every connection. It is missing from session logs
 * before v1.31 only because the client removed it before logging: a log
 * without it is no sign that the game stopped (it was taken for one once,
 * and the logo came back on screen).
 *
 * Works by line, so a connection without the logo, or with the startup
 * notice in its place, loses nothing.
 */
import { stripAnsi } from './ansiUtils';

/** Lines of the logo: art, the years, the greeting, the driver's own line */
const BANNER_LINE_RE =
  /^(?:[ _|\\/]*|\s*-=\s*\d{4}\s*-\s*\d{4}\s*=-\s*|\s*Welcome to the Lands of Ferdarchi!\s*|std\/obj\/master: .*)$/i;
/** Beginnings of those lines, for one that two reads cut in half */
const BANNER_WORDS = ['-= 1991 - ', 'welcome to the lands of ferdarchi!', 'std/obj/master: '];

function mayBecomeBanner(partial: string): boolean {
  if (BANNER_LINE_RE.test(partial)) return true;
  const text = partial.trimStart().toLowerCase();
  return BANNER_WORDS.some((w) => w.startsWith(text) || text.startsWith(w));
}

export class LoginBannerFilter {
  private active = false;
  private held = '';

  /** A new connection: its logo is still to come */
  start(): void {
    this.active = true;
    this.held = '';
  }

  /** The connection ended */
  stop(): void {
    this.active = false;
    this.held = '';
  }

  /** The text to show and log of what just arrived */
  filter(data: string): string {
    if (!this.active) return data;
    let rest = this.held + data;
    this.held = '';
    for (;;) {
      const nl = rest.indexOf('\n');
      const line = stripAnsi(nl < 0 ? rest : rest.slice(0, nl)).replace(/\r/g, '');
      if (nl < 0) {
        if (mayBecomeBanner(line)) {
          this.held = rest;
          return '';
        }
        break;
      }
      if (!BANNER_LINE_RE.test(line)) break;
      rest = rest.slice(nl + 1);
    }
    // The first line that is no part of the logo: everything from here on shows
    this.active = false;
    return rest;
  }
}
