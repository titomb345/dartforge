/**
 * The game's GMCP Char.Body message: how each part of the body is.
 *
 *   { "parts": [ { "condition": "in perfect health", "status": "ok",
 *                  "name": "upper left hand" }, ... ],
 *     "overall": { "condition": "in perfect health" },
 *     "body_type": "arachnid", "form": "spyder" }
 *
 * `status` is "ok", "disabled" or "destroyed" (https://dartmud.com/docs/gmcp).
 * Sent at login and when something changed; "Char.Body.Get" asks for it.
 * Live since Dec 24 2026.
 */

import type { ThemeColorKey } from './defaultTheme';
import { HEALTH_DANGER_SEVERITY, HEALTH_LEVELS, healthFromWords } from './healthPatterns';

export interface BodyPart {
  name: string;
  status: 'ok' | 'disabled' | 'destroyed';
  /** In the game's words ("fairly healthy") */
  condition: string;
}

export interface BodyState {
  /** What the body is now ("spyder", "bear" after a morph) */
  form: string;
  /** The body as a whole, in the game's words ("": not told) */
  overall: string;
  parts: BodyPart[];
}

/** Severity from which a part counts as hurt: "fairly healthy" */
const HURT_SEVERITY = HEALTH_LEVELS.findIndex((l) => l.key === 'fairly');
/** A part that can't be used is worse than any wound */
const DISABLED_SEVERITY = HEALTH_LEVELS.length;
const DESTROYED_SEVERITY = DISABLED_SEVERITY + 1;

/** Severity from which the status bar flashes for a part */
export const BODY_DANGER_SEVERITY = HEALTH_DANGER_SEVERITY;

/** Read a Char.Body message's data (the JSON as sent); null when it is none */
export function parseBody(data: string): BodyState | null {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }
  const body = raw as { form?: unknown; parts?: unknown; overall?: unknown } | null;
  if (!body || typeof body !== 'object' || !Array.isArray(body.parts)) return null;
  const parts: BodyPart[] = [];
  for (const p of body.parts as (Record<string, unknown> | null)[]) {
    if (!p || typeof p.name !== 'string' || !p.name) continue;
    const status = p.status === 'disabled' || p.status === 'destroyed' ? p.status : 'ok';
    const condition = typeof p.condition === 'string' && p.condition ? p.condition : status;
    parts.push({ name: p.name, status, condition });
  }
  if (parts.length === 0) return null;
  const whole = (body.overall as { condition?: unknown } | null | undefined)?.condition;
  const overall = typeof whole === 'string' ? whole : '';
  return { overall, form: typeof body.form === 'string' ? body.form : '', parts };
}

/** How bad a part is (0 best), on the health readout's scale and past it */
export function partSeverity(part: BodyPart): number {
  if (part.status === 'destroyed') return DESTROYED_SEVERITY;
  if (part.status === 'disabled') return DISABLED_SEVERITY;
  return healthFromWords(part.condition).level.severity;
}

export const isHurt = (part: BodyPart) => partSeverity(part) >= HURT_SEVERITY;

/** "bad off", or "disabled" whatever the condition says */
export const partLabel = (part: BodyPart) => (part.status === 'ok' ? part.condition : part.status);

/** Color for a health in the game's words (null, or words not known: gray) */
export function conditionColor(words: string | null): string {
  if (!words) return '#4b5563';
  const known = HEALTH_LEVELS.find((l) => l.label === words);
  if (!known) return '#9ca3af';
  const { severity } = known;
  if (severity === 0) return '#50fa7b';
  if (severity === 1) return '#a3e635';
  if (severity < HURT_SEVERITY) return '#d9f99d';
  if (severity <= HURT_SEVERITY + 1) return '#fbbf24';
  if (severity < HEALTH_DANGER_SEVERITY - 1) return '#fb923c';
  return '#ef4444';
}

export const partColor = (part: BodyPart) =>
  part.status === 'ok' ? conditionColor(part.condition) : '#ef4444';

/** Between two asks; the game answers one a second at most */
export const BODY_POLL_MS = 5000;
/** Asks without an answer before the body counts as unknown */
const UNANSWERED_MAX = 3;

/**
 * Keeps the body current when the game's own updates may not come: after a
 * login on a connection it resumed (see gmcpRestart.ts). Asks right away,
 * then again and again until an update shows that they run. When the asks
 * stay unanswered it gives up and says so: an old body shown as today's
 * would hide a wound.
 */
export class BodyPoll {
  private timer: ReturnType<typeof setInterval> | null = null;
  private unanswered = 0;

  constructor(
    private readonly ask: () => void,
    private readonly lost: () => void
  ) {}

  start(): void {
    this.stop();
    this.unanswered = 0;
    this.next();
    this.timer = setInterval(() => this.next(), BODY_POLL_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** A GMCP message came in */
  received(pkg: string): void {
    if (pkg === 'Char.Body') this.unanswered = 0;
    else if (pkg === 'Char.Vitals' || pkg === 'Room.Info') this.stop();
  }

  private next(): void {
    if (this.unanswered >= UNANSWERED_MAX) {
      this.stop();
      this.lost();
      return;
    }
    this.unanswered++;
    this.ask();
  }
}

/** The status bar's reading: the worst part, null while nothing is hurt */
export interface BodyReading {
  key: string;
  label: string;
  /** Every hurt part, worst first, a line each */
  message: string;
  themeColor: ThemeColorKey;
  color: string;
  severity: number;
}

export function bodyReading(body: BodyState | null): BodyReading | null {
  const hurt = (body?.parts ?? []).filter(isHurt);
  if (hurt.length === 0) return null;
  hurt.sort((a, b) => partSeverity(b) - partSeverity(a));
  const [worst] = hurt;
  const more = hurt.length > 1 ? ` +${hurt.length - 1}` : '';
  return {
    key: `${worst.name}:${partLabel(worst)}`,
    label: `${worst.name}: ${partLabel(worst)}${more}`,
    message: hurt.map((p) => `${p.name}: ${partLabel(p)}`).join('\n'),
    themeColor: 'red',
    color: partColor(worst),
    severity: partSeverity(worst),
  };
}
