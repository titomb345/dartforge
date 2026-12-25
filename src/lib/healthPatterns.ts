import type { ThemeColorKey } from './defaultTheme';
import {
  extractAnsiColor,
  extractAnsiColorSegments,
  type AnsiColorSegment,
  type MudColor,
} from './ansiColorExtract';
import { cleanLine } from './lineUtils';

/** A single health state with display metadata */
export interface HealthLevel {
  key: string;
  /** The game's own words for it ("not too bad") */
  label: string;
  message: string;
  /** Stand-in color, for a reading that came without the game's (GMCP) */
  themeColor: ThemeColorKey;
  /** The color the MUD draws this message in, once a line showed it */
  mudColor?: MudColor | null;
  /** Per-word colors, when the MUD draws the words in more than one */
  mudColors?: AnsiColorSegment[] | null;
  severity: number; // 0 = best
}

/** The game's words from best to worst, with a stand-in color */
const HEALTH_WORDS: [key: string, words: string, themeColor: ThemeColorKey][] = [
  ['perfect', 'in perfect health', 'green'],
  ['very-healthy', 'very healthy', 'brightGreen'],
  ['healthy', 'healthy', 'brightGreen'],
  ['fairly', 'fairly healthy', 'brightYellow'],
  ['not-too-bad', 'not too bad', 'brightYellow'],
  ['not-feeling-well', 'not feeling well', 'brightYellow'],
  ['not-in-good-shape', 'not in good shape', 'brightRed'],
  ['bad-off', 'bad off', 'red'],
  ['very-bad-off', 'very bad off', 'red'],
  ['terribly-injured', 'terribly injured', 'red'],
  ['near-death', 'near death', 'red'],
  ['almost-dead', 'almost dead', 'red'],
  ['very-near-death', 'very near death', 'red'],
];

/**
 * All health states from best to worst. Wording from the 2021-2026 logs, order
 * from how heals and fights move through them there (yours, and creatures looked
 * at over and over). Too rare to be sure of: "terribly injured" against "near
 * death", and "almost dead" against the two "near death"s.
 */
export const HEALTH_LEVELS: HealthLevel[] = [
  ...HEALTH_WORDS.map(([key, words, themeColor], severity) => ({
    key,
    label: words,
    message: `You are ${words}.`,
    themeColor,
    severity,
  })),
  {
    key: 'dead',
    label: 'dead',
    message: 'You have died!',
    themeColor: 'red',
    severity: HEALTH_WORDS.length,
  },
];

/** Severity from which the status bar flashes: "very bad off" and worse */
export const HEALTH_DANGER_SEVERITY = HEALTH_WORDS.findIndex(([key]) => key === 'very-bad-off');

/**
 * Extract the health descriptor from a cleaned line, handling both
 * "You are <state>." and "You are now <state>." formats.
 */
function extractHealthText(cleaned: string): string | null {
  // "You are now <state>.", alone or ending a heal's own line ("Your wounds
  // close.  You are now <state>.")
  const nowMatch = cleaned.match(/(?:^|\. +)You are now ([a-z ]+)\.$/);
  if (nowMatch) return nowMatch[1];

  // "You are <state>." (hp command response)
  const match = cleaned.match(/^You are (.+)\.$/);
  if (match) return match[1];

  return null;
}

/** Result from matching a health line */
export interface HealthMatch {
  level: HealthLevel;
  raw: string;
}

/** Map from health descriptor text to its level (for fast lookup) */
const HEALTH_LOOKUP = new Map<string, HealthLevel>();
for (const level of HEALTH_LEVELS) {
  // Extract descriptor from the message (e.g., "in perfect health" from "You are in perfect health.")
  const match = level.message.match(/^You are (.+)\.$/);
  if (match) {
    HEALTH_LOOKUP.set(match[1], level);
  }
}

/** The death level (matched separately since it doesn't follow "You are..." format) */
const DEAD_LEVEL = HEALTH_LEVELS.find((l) => l.key === 'dead')!;

/**
 * Match a single ANSI-stripped line against known health messages.
 * Handles "You are <state>.", "You are now <state>.", and "You have died!".
 *
 * Pass `rawLine` (the same line with its ANSI codes intact) to pick up the
 * color the MUD drew the message in.
 */
export function matchHealthLine(line: string, rawLine?: string): HealthMatch | null {
  const cleaned = cleanLine(line);
  if (!cleaned) return null;

  // Death
  if (cleaned === 'You have died!') {
    return colored(DEAD_LEVEL, cleaned, rawLine, cleaned);
  }

  const descriptor = extractHealthText(cleaned);
  if (!descriptor) return null;

  const level = HEALTH_LOOKUP.get(descriptor);
  if (!level) return null;

  return colored(level, cleaned, rawLine, descriptor);
}

/**
 * Attach the MUD's own color for `target`. A line it draws without one shows
 * in the terminal's plain text color, so that is its color. Without the raw
 * line there is none to attach (`mudColor` stays unset).
 */
function colored(
  level: HealthLevel,
  cleaned: string,
  rawLine: string | undefined,
  target: string
): HealthMatch {
  if (!rawLine) return { level, raw: cleaned };
  const mudColors = extractAnsiColorSegments(rawLine, target);
  // (The last word's, as the aura readout does)
  const mudColor = mudColors
    ? mudColors[mudColors.length - 1].color
    : (extractAnsiColor(rawLine, target) ?? 'foreground');
  return { level: { ...level, mudColor, mudColors }, raw: cleaned };
}

/** A line that says how you are and nothing else ("You are now very healthy.") */
export function isOnlyHealth(line: string): boolean {
  return /^You are [a-z ]+\.$/.test(cleanLine(line));
}

/**
 * The health the game names in a GMCP Char.Vitals ("not too bad"). Words not
 * known here are shown as they came: the game always names a health there.
 */
export function healthFromWords(words: string): HealthMatch {
  const message = `You are ${words}.`;
  const level = HEALTH_LOOKUP.get(words) ?? {
    key: words,
    label: words,
    message,
    themeColor: 'foreground' as const,
    severity: 2, // neither the best nor a danger
  };
  return { level, raw: message };
}
