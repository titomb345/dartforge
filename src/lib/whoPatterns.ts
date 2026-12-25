import type { AnsiStyledText, MudColor } from './ansiColorExtract';
import { extractAnsiColor, styledText, withoutColors } from './ansiColorExtract';

/** A player entry from the `who` output */
export interface WhoPlayer {
  /** Display name, e.g. "Braid the rowan" */
  name: string;
  /** Guild tag, e.g. "MG", "HG", or null */
  guild: string | null;
  /** The tag with its brackets as the game drew it (people can fly an old
   *  flag of their guild), when it came with colors */
  flag: AnsiStyledText[] | null;
  /** Player soul state. Vibrant = active, engaged = busy, distant = afk,
   *  receptive = open to walkups, dim = inactive (or dead for a while). */
  state: 'vibrant' | 'engaged' | 'distant' | 'receptive' | 'dim';
  /** Color extracted from the player's ANSI name color, or null for default */
  nameColor: MudColor | null;
  /** The name as the game drew it, when any of it has a color */
  drawn: AnsiStyledText[] | null;
  /** True if this entry is a who title (doesn't match "Name the race" pattern) */
  isTitle: boolean;
}

/** A parsed snapshot of the full `who` output */
export interface WhoSnapshot {
  players: WhoPlayer[];
  /** "We extrapolate that there are N players on" */
  totalEstimated: number | null;
  /** "Only N returned their census forms" */
  censusReturned: number | null;
  /** "Estimated active characters: N this month" */
  activeThisMonth: number | null;
  /** "N today" */
  activeToday: number | null;
  /** "Ferdarchi was last renewed X ago" */
  renewedAgo: string | null;
  /** When this snapshot was captured */
  timestamp: number;
}

// ---------------------------------------------------------------------------
// Line matchers
// ---------------------------------------------------------------------------

const WHO_HEADER_RE =
  /^\s*Name\s+(?:Idle(?: Time)?|State)(?:\s+Name\s+(?:Idle(?: Time)?|State))?\s*$/;

/** Real DartMUD names follow "Name the race", optionally with a title prefix like "Master" */
const REAL_NAME_RE = /^(?:[A-Z][a-z]+ )*[A-Z][a-z]+ the \w+$/;
const WHO_PLAYER_RE = /^\s*(?:\[(\w+)\]\s+)?(.+?)\s{2,}(Vibrant|Engaged|Distant|Receptive|Dim)\s*$/;

// Variation 1: "We extrapolate that there are N players/people on. Only N returned..."
// Also handles "...N players, but Only N..." alternative phrasing.
const WHO_EXTRAPOLATE_RE = /(\d+) (?:players?|people)(?:\s+on\.\s+|\s*,\s*but\s+)[Oo]nly (\d+)/;

// Variation 2: "...N players on. Strangely, that many are on who."
// All players returned census — censusReturned === totalEstimated.
const WHO_EXTRAPOLATE_ALL_RE = /(\d+) (?:players?|people)(?:\s+on\.\s+|\s*,\s*but\s+)Strangely/;

// Variation 3: "If a tree falls in the forest, and none of the roughly N..."
// No one returned census forms.
const WHO_EXTRAPOLATE_TREE_RE = /If a tree falls in the forest.*?roughly (\d+)/;

const WHO_ACTIVE_RE = /Estimated active characters:\s*(\d+)\s*this month,\s*(\d+)\s*today/;
const WHO_RENEWED_RE = /Ferdarchi was last renewed (.+?) ago/;
const WHO_WHERE_RE = /Most people seem to be in (?:the )?\w+ right now/;

/** Detect the who list header line */
export function isWhoHeaderLine(stripped: string): boolean {
  return WHO_HEADER_RE.test(stripped);
}

// ---------------------------------------------------------------------------
// ANSI color extraction — shared utility in ansiColorExtract.ts
// ---------------------------------------------------------------------------

/** Parse a single-player segment. Returns null if the segment doesn't match. */
export function parseWhoPlayerLine(stripped: string): WhoPlayer | null {
  const m = WHO_PLAYER_RE.exec(stripped);
  if (!m) return null;
  const name = m[2].trim();
  return {
    guild: m[1] ?? null,
    flag: null,
    name,
    state: m[3].toLowerCase() as WhoPlayer['state'],
    nameColor: null,
    drawn: null,
    isTitle: !REAL_NAME_RE.test(name),
  };
}

/**
 * Regex to find state boundaries in a who line. Used to split two-column
 * lines into individual player segments.
 */
const WHO_STATE_SPLIT_RE = /(?<= {2})(Vibrant|Engaged|Distant|Receptive|Dim)(?=\s|$)/g;

/**
 * Parse all players from a who line (handles both single- and two-column format).
 * Splits the line at state-word boundaries, then parses each segment individually.
 */
export function parseWhoPlayersFromLine(stripped: string): WhoPlayer[] {
  WHO_STATE_SPLIT_RE.lastIndex = 0;
  const segments: string[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = WHO_STATE_SPLIT_RE.exec(stripped)) !== null) {
    segments.push(stripped.substring(cursor, match.index + match[0].length));
    cursor = match.index + match[0].length;
  }

  if (segments.length === 0) return [];

  return segments
    .map((seg) => parseWhoPlayerLine(seg.trimEnd()))
    .filter((p): p is WhoPlayer => p !== null);
}

/** Check if a line is part of the who footer block */
export function isWhoFooterLine(stripped: string): boolean {
  return (
    WHO_EXTRAPOLATE_RE.test(stripped) ||
    WHO_EXTRAPOLATE_ALL_RE.test(stripped) ||
    WHO_EXTRAPOLATE_TREE_RE.test(stripped) ||
    WHO_ACTIVE_RE.test(stripped) ||
    WHO_RENEWED_RE.test(stripped) ||
    WHO_WHERE_RE.test(stripped)
  );
}

/** Check if a line is the final footer line (Ferdarchi renewal) */
export function isWhoFinalLine(stripped: string): boolean {
  return WHO_RENEWED_RE.test(stripped);
}

/** Build a WhoSnapshot from accumulated lines between header and footer.
 *  If `rawLines` is provided, ANSI name colors are extracted from them. */
export function buildWhoSnapshot(lines: string[], rawLines?: string[]): WhoSnapshot {
  const players: WhoPlayer[] = [];
  let totalEstimated: number | null = null;
  let censusReturned: number | null = null;
  let activeThisMonth: number | null = null;
  let activeToday: number | null = null;
  let renewedAgo: string | null = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const linePlayers = parseWhoPlayersFromLine(line);
    if (linePlayers.length > 0) {
      // `line` has lost the spaces in front, so places come from the raw one
      const drawn = withoutColors(rawLines?.[idx] ?? '');
      let at = 0; // two on a line can have the same tag
      for (const player of linePlayers) {
        if (rawLines?.[idx]) {
          player.nameColor = extractAnsiColor(rawLines[idx], player.name);
          const tag = `[${player.guild}]`;
          const from = player.guild ? drawn.indexOf(tag, at) : -1;
          if (from >= 0) {
            at = from + tag.length;
            const flag = styledText(rawLines[idx], from, at);
            if (flag.some((part) => part.color || part.bg)) player.flag = flag;
          }
          const start = drawn.indexOf(player.name, at);
          if (start >= 0) {
            at = start + player.name.length;
            const name = styledText(rawLines[idx], start, at);
            if (name.some((part) => part.color || part.bg)) player.drawn = name;
          }
        }
        players.push(player);
      }
      continue;
    }

    // Variation 1: "N players on. Only N returned..."
    const extrapolateMatch = WHO_EXTRAPOLATE_RE.exec(line);
    if (extrapolateMatch) {
      totalEstimated = parseInt(extrapolateMatch[1], 10);
      censusReturned = parseInt(extrapolateMatch[2], 10);
      continue;
    }

    // Variation 2: "N players on. Strangely, that many are on who."
    const allMatch = WHO_EXTRAPOLATE_ALL_RE.exec(line);
    if (allMatch) {
      totalEstimated = parseInt(allMatch[1], 10);
      censusReturned = totalEstimated;
      continue;
    }

    // Variation 3: "If a tree falls in the forest... roughly N..."
    const treeMatch = WHO_EXTRAPOLATE_TREE_RE.exec(line);
    if (treeMatch) {
      totalEstimated = parseInt(treeMatch[1], 10);
      censusReturned = 0;
      continue;
    }

    const activeMatch = WHO_ACTIVE_RE.exec(line);
    if (activeMatch) {
      activeThisMonth = parseInt(activeMatch[1], 10);
      activeToday = parseInt(activeMatch[2], 10);
      continue;
    }

    const renewedMatch = WHO_RENEWED_RE.exec(line);
    if (renewedMatch) {
      renewedAgo = renewedMatch[1];
    }
  }

  return {
    players,
    totalEstimated,
    censusReturned,
    activeThisMonth,
    activeToday,
    renewedAgo,
    timestamp: Date.now(),
  };
}
