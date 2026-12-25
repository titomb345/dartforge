import type { Trigger, TriggerMatchMode, TriggerMatch } from '../types/trigger';
import type { ExpandedCommand } from '../types/alias';
import { splitCommands, parseDirective } from './commandUtils';

/** Specificity order: exact > substring > regex */
const MATCH_MODE_PRIORITY: Record<TriggerMatchMode, number> = {
  exact: 0,
  substring: 1,
  regex: 2,
};

/** Per-trigger last-fired timestamps for cooldown enforcement */
const cooldownMap = new Map<string, number>();

/** Global rate limiter: timestamps of recent trigger fires */
let recentFires: number[] = [];
const MAX_FIRES_PER_SECOND = 50;

/** A trigger with what matching needs worked out once instead of per line */
interface PreparedTrigger {
  trigger: Trigger;
  /** Lower-cased pattern (substring mode) */
  lower: string;
  /** Compiled on first use; null: not a valid regex */
  re?: RegExp | null;
  endRe?: RegExp | null;
}

interface PreparedTriggers {
  /** Every trigger's id, disabled ones included */
  ids: Set<string>;
  /** Enabled triggers by specificity, single-line and multi-line apart */
  single: PreparedTrigger[];
  multiLine: PreparedTrigger[];
}

/**
 * Prepared form of each trigger list. The app never changes a list or a
 * trigger in place (useTriggers replaces them on every edit), so the array
 * itself is the key, and a replaced list takes its regexes along.
 */
const preparedLists = new WeakMap<Trigger[], PreparedTriggers>();

function prepare(triggers: Trigger[]): PreparedTriggers {
  let prepared = preparedLists.get(triggers);
  if (!prepared) {
    const enabled = triggers
      .filter((t) => t.enabled)
      .sort((a, b) => MATCH_MODE_PRIORITY[a.matchMode] - MATCH_MODE_PRIORITY[b.matchMode])
      .map((trigger) => ({
        trigger,
        lower: trigger.matchMode === 'substring' ? trigger.pattern.toLowerCase() : '',
      }));
    prepared = {
      ids: new Set(triggers.map((t) => t.id)),
      single: enabled.filter(({ trigger }) => !(trigger.multiLine && trigger.endPattern)),
      multiLine: enabled.filter(({ trigger }) => trigger.multiLine && trigger.endPattern),
    };
    preparedLists.set(triggers, prepared);
  }
  return prepared;
}

function compile(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'i');
  } catch (e) {
    console.warn(`[Trigger] Invalid regex pattern "${pattern}":`, e);
    return null;
  }
}

/** Active multi-line buffers: triggerId → accumulated lines */
const mlBuffers = new Map<string, { stripped: string[]; raw: string[] }>();
const ML_MAX_LINES = 20;

/** What the trigger list made of one output line */
export interface TriggerLineResult {
  /** Triggers that fired on this line (multiple triggers can fire on the same line) */
  matches: TriggerMatch[];
  /**
   * The line opens or continues a multi-line block held by a gag trigger.
   * Lines show as they arrive, so the block's earlier lines have to be hidden
   * here; the line that completes the block is gagged by its match.
   */
  blockGag: boolean;
  /** Too many went off within a second: some that match were left out */
  skipped: boolean;
}

/** Counter to throttle cooldownMap pruning (runs every ~100 calls) */
let pruneCounter = 0;

/**
 * Match a single stripped output line against the trigger list.
 * Respects cooldown and global rate limit.
 */
export function matchTriggers(
  strippedLine: string,
  rawLine: string,
  triggers: Trigger[]
): TriggerLineResult {
  const now = Date.now();

  // Prune old entries from global rate limiter
  if (recentFires.length > 0) recentFires = recentFires.filter((t) => now - t < 1000);

  const { ids, single, multiLine } = prepare(triggers);

  // Periodically prune cooldownMap of deleted trigger IDs
  if (++pruneCounter >= 100) {
    pruneCounter = 0;
    for (const id of cooldownMap.keys()) {
      if (!ids.has(id)) cooldownMap.delete(id);
    }
  }

  const matches: TriggerMatch[] = [];
  let blockGag = false;
  let skipped = false;

  const lowerLine = strippedLine.toLowerCase();

  for (const prepared of single) {
    const { trigger } = prepared;
    // Global rate limit check
    if (recentFires.length >= MAX_FIRES_PER_SECOND) {
      skipped = true;
      break;
    }

    if (coolingDown(trigger, now)) continue;

    const result = matchSingle(strippedLine, lowerLine, rawLine, prepared);
    if (result) {
      matches.push(result);
      cooldownMap.set(trigger.id, now);
      recentFires.push(now);
    }
  }

  // --- Multi-line trigger processing ---

  // Phase 1: Check active buffers — append line and test end pattern
  for (const prepared of multiLine) {
    const { trigger } = prepared;
    const buf = mlBuffers.get(trigger.id);
    if (!buf) continue;

    if (recentFires.length >= MAX_FIRES_PER_SECOND) {
      skipped = true;
      break;
    }

    buf.stripped.push(strippedLine);
    buf.raw.push(rawLine);
    if (trigger.gag) blockGag = true;

    const endMatched = testEndPattern(prepared, strippedLine);
    if (endMatched || buf.stripped.length >= ML_MAX_LINES) {
      // Buffer complete — join and match full pattern
      const result = fireMultiLineBuffer(prepared, buf);
      mlBuffers.delete(trigger.id);
      if (result) {
        matches.push(result);
        cooldownMap.set(trigger.id, now);
        recentFires.push(now);
      }
    }
  }

  // Phase 2: Check multi-line triggers not currently buffering — test start pattern
  for (const prepared of multiLine) {
    const { trigger } = prepared;
    if (mlBuffers.has(trigger.id)) continue;

    if (recentFires.length >= MAX_FIRES_PER_SECOND) {
      skipped = true;
      break;
    }
    if (coolingDown(trigger, now)) continue;

    const startResult = matchSingle(strippedLine, lowerLine, rawLine, prepared);
    if (startResult) {
      // Start buffering
      const buf = { stripped: [strippedLine], raw: [rawLine] };

      // Check if end pattern also matches on the same line (single-line case)
      const endMatched = testEndPattern(prepared, strippedLine);
      if (endMatched) {
        // Fire immediately with this single line
        const result = fireMultiLineBuffer(prepared, buf);
        if (result) {
          matches.push(result);
          cooldownMap.set(trigger.id, now);
          recentFires.push(now);
        }
      } else {
        mlBuffers.set(trigger.id, buf);
        if (trigger.gag) blockGag = true;
      }
    }
  }

  return { matches, blockGag, skipped };
}

function coolingDown(trigger: Trigger, now: number): boolean {
  return trigger.cooldownMs > 0 && now - (cooldownMap.get(trigger.id) ?? 0) < trigger.cooldownMs;
}

/**
 * What would go off on a line, in the order it would: for trying things out.
 * Cooldowns and the live triggers' counts play no part and are not touched.
 * A multi-line trigger is asked for the line it starts on.
 */
export function previewTriggers(line: string, triggers: Trigger[]): TriggerMatch[] {
  const { single, multiLine } = prepare(triggers);
  const lower = line.toLowerCase();
  return [...single, ...multiLine].flatMap((p) => matchSingle(line, lower, line, p) ?? []);
}

/**
 * The same for a multi-line trigger and the lines of a block: where it starts,
 * and where it ends (null: it does not within these lines). Null when none of
 * them starts it.
 */
export function previewBlock(
  lines: string[],
  trigger: Trigger
): { from: number; to: number | null; match: TriggerMatch } | null {
  const [prepared] = prepare([{ ...trigger, enabled: true }]).multiLine;
  if (!prepared) return null;
  const from = lines.findIndex((l) => matchSingle(l, l.toLowerCase(), l, prepared));
  if (from < 0) return null;
  const block = lines.slice(from, from + ML_MAX_LINES);
  const end = block.findIndex((l) => testEndPattern(prepared, l));
  const held = end < 0 ? block : block.slice(0, end + 1);
  const full = end >= 0 || held.length === ML_MAX_LINES;
  const match = fireMultiLineBuffer(prepared, { stripped: held, raw: held });
  return match && { from, to: full ? from + held.length - 1 : null, match };
}

/** Test an end pattern (regex) against a stripped line */
function testEndPattern(prepared: PreparedTrigger, strippedLine: string): boolean {
  if (prepared.endRe === undefined) prepared.endRe = compile(prepared.trigger.endPattern!);
  return prepared.endRe?.test(strippedLine) ?? false;
}

/** Join a multi-line buffer and run the trigger's pattern against it for captures */
function fireMultiLineBuffer(
  prepared: PreparedTrigger,
  buf: { stripped: string[]; raw: string[] }
): TriggerMatch | null {
  const { trigger } = prepared;
  const joinedStripped = buf.stripped.join(' ');
  const joinedRaw = buf.raw.join(' ');

  // Run trigger's pattern as regex against joined text for captures
  if (prepared.re === undefined) prepared.re = compile(trigger.pattern);
  const match = prepared.re?.exec(joinedStripped);
  if (match) {
    const captures = match.slice(0).map((g) => g ?? '');
    return { trigger, line: joinedStripped, rawLine: joinedRaw, captures };
  }

  // Pattern didn't match joined text — still fire with basic captures
  return { trigger, line: joinedStripped, rawLine: joinedRaw, captures: [joinedStripped] };
}

function matchSingle(
  stripped: string,
  /** `stripped` in lower case */
  lowerLine: string,
  raw: string,
  prepared: PreparedTrigger
): TriggerMatch | null {
  const { trigger } = prepared;
  switch (trigger.matchMode) {
    case 'exact':
      if (stripped === trigger.pattern) {
        return { trigger, line: stripped, rawLine: raw, captures: [stripped] };
      }
      return null;

    case 'substring': {
      const idx = lowerLine.indexOf(prepared.lower);
      if (idx >= 0) {
        const matched = stripped.substring(idx, idx + trigger.pattern.length);
        return { trigger, line: stripped, rawLine: raw, captures: [matched] };
      }
      return null;
    }

    case 'regex': {
      if (prepared.re === undefined) prepared.re = compile(trigger.pattern);
      const match = prepared.re?.exec(stripped);
      if (match) {
        const captures = match.slice(0).map((g) => g ?? '');
        return { trigger, line: stripped, rawLine: raw, captures };
      }
      return null;
    }
  }
}

/**
 * Expand a trigger match into commands, using the same body syntax as aliases.
 * Substitutes $0 (matched text), $1–$9 (regex captures), $line (full line), $me.
 */
/**
 * Substitute trigger-match placeholders in a template string:
 * $line (full matched line), $Me/$me (character name), $0 (matched text),
 * $1–$9 (regex capture groups). Shared by command-body expansion and the
 * optional line rewrite.
 */
export function substituteCaptures(
  template: string,
  match: TriggerMatch,
  activeCharacter?: string | null
): string {
  let result = template;
  // $line = full stripped line
  result = result.split('$line').join(match.line);
  // $Me = capitalized character name — before $me to avoid partial match
  const charName = activeCharacter ?? '';
  result = result.split('$Me').join(charName.charAt(0).toUpperCase() + charName.slice(1));
  // $me = active character
  result = result.split('$me').join(charName);
  // $0 = full regex match or matched substring
  result = result.split('$0').join(match.captures[0] ?? '');
  // $1–$9 = capture groups
  for (let i = 9; i >= 1; i--) {
    result = result.split(`$${i}`).join(match.captures[i] ?? '');
  }
  return result;
}

export function expandTriggerBody(
  body: string,
  match: TriggerMatch,
  activeCharacter?: string | null,
  separator?: string
): ExpandedCommand[] {
  const result = substituteCaptures(body, match, activeCharacter);

  // Split on configured separator and parse directives (variables expanded at execution time)
  const segments = splitCommands(result, separator);
  const commands: ExpandedCommand[] = [];
  for (const segment of segments) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    commands.push(parseDirective(trimmed));
  }

  return commands;
}

/** Reset all cooldown state and multi-line buffers (call on disconnect) */
export function resetTriggerCooldowns(): void {
  cooldownMap.clear();
  recentFires = [];
  mlBuffers.clear();
}
