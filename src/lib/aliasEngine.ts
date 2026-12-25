import type { Alias, AliasMatchMode, ExpandedCommand, ExpansionResult } from '../types/alias';
import { DIRECTIONS, OPPOSITE_DIRECTIONS } from './constants';
import type { Direction } from './constants';
import { splitCommands, parseDirective } from './commandUtils';

/** Maximum nesting depth to prevent infinite alias recursion */
const MAX_EXPANSION_DEPTH = 10;

/** Build regex alternation from directions list (already sorted longest-first) */
const DIR_PATTERN = DIRECTIONS.join('|');

/** Speedwalk segment regex: matches patterns like 3n, 2e, 5sw, 2out, etc. */
const SPEEDWALK_SEGMENT_RE = new RegExp(`(\\d+)(${DIR_PATTERN})`, 'gi');

/** Full speedwalk line: entire input must be direction groups, e.g., "3n2e4s" */
const SPEEDWALK_LINE_RE = new RegExp(`^(?:\\d+(?:${DIR_PATTERN}))+$`, 'i');

/**
 * Expand a speedwalk pattern into individual direction commands.
 * e.g., "3n2e" → ["n", "n", "n", "e", "e"]
 */
function expandSpeedwalk(input: string): string[] {
  const commands: string[] = [];
  let match: RegExpExecArray | null;
  SPEEDWALK_SEGMENT_RE.lastIndex = 0;
  while ((match = SPEEDWALK_SEGMENT_RE.exec(input)) !== null) {
    const count = parseInt(match[1], 10);
    const dir = match[2].toLowerCase();
    for (let i = 0; i < count; i++) {
      commands.push(dir);
    }
  }
  return commands;
}

/** Options threaded through expansion for special substitutions. */
interface SubstitutionOptions {
  activeCharacter?: string | null;
  /** Told of each alias used */
  onAlias?: (alias: Alias) => void;
}

/**
 * Look up the opposite of a direction string. Returns empty string if not a direction.
 */
function getOppositeDirection(dir: string): string {
  const lower = dir.toLowerCase() as Direction;
  return OPPOSITE_DIRECTIONS[lower] ?? '';
}

/**
 * Substitute argument variables in an alias body.
 *
 * - $1..$9          — positional args (space-delimited)
 * - $*              — all arguments after trigger
 * - $-              — all arguments except the last one
 * - $!              — the last argument only
 * - $opposite1..$9  — opposite direction of positional arg
 * - $me             — active character name
 */
function substituteArgs(body: string, args: string[], options?: SubstitutionOptions): string {
  const allArgs = args.join(' ');
  const allButLast = args.slice(0, -1).join(' ');
  const lastArg = args.length > 0 ? args[args.length - 1] : '';

  let result = body;

  // Replace $* first (greedy — all args)
  result = result.replace(/\$\*/g, allArgs);
  // Replace $- (all but last)
  result = result.replace(/\$-/g, allButLast);
  // Replace $! (last arg)
  result = result.replace(/\$!/g, lastArg);
  // Replace $Me (capitalized character name) — before $me to avoid partial match
  const charName = options?.activeCharacter ?? '';
  result = result.split('$Me').join(charName.charAt(0).toUpperCase() + charName.slice(1));
  // Replace $me (active character name)
  result = result.split('$me').join(charName);
  // Replace $opposite1..$opposite9 (direction reversal)
  for (let i = 1; i <= 9; i++) {
    result = result.split(`$opposite${i}`).join(getOppositeDirection(args[i - 1] ?? ''));
  }
  // Replace $1..$9 positional (AFTER $opposite to avoid partial match)
  for (let i = 1; i <= 9; i++) {
    result = result.split(`$${i}`).join(args[i - 1] ?? '');
  }

  return result;
}

/** Specificity order: exact > prefix > regex */
const MATCH_MODE_PRIORITY: Record<AliasMatchMode, number> = {
  exact: 0,
  prefix: 1,
  regex: 2,
};

/** An alias with what matching needs worked out once instead of per command */
interface PreparedAlias {
  alias: Alias;
  /** Lower-cased pattern (exact and prefix modes) */
  lower: string;
  /** Compiled on first use; null: not a valid regex */
  re?: RegExp | null;
}

/**
 * The enabled aliases of each list, by specificity. The app never changes a
 * list or an alias in place (useAliases replaces them on every edit), so the
 * array itself is the key, and a replaced list takes its regexes along.
 */
const preparedLists = new WeakMap<Alias[], PreparedAlias[]>();

function prepare(aliases: Alias[]): PreparedAlias[] {
  let prepared = preparedLists.get(aliases);
  if (!prepared) {
    prepared = aliases
      .filter((a) => a.enabled)
      .sort((a, b) => MATCH_MODE_PRIORITY[a.matchMode] - MATCH_MODE_PRIORITY[b.matchMode])
      .map((alias) => ({
        alias,
        lower: alias.matchMode === 'regex' ? '' : alias.pattern.toLowerCase(),
      }));
    preparedLists.set(aliases, prepared);
  }
  return prepared;
}

/**
 * Try to match a single command segment against the alias list.
 * Aliases are checked in specificity order (exact → prefix → regex)
 * so that e.g. an exact "port" fires before a prefix "port".
 * Returns the matched alias and extracted arguments, or null.
 */
export function matchAlias(
  segment: string,
  aliases: Alias[],
  excludeIds?: Set<string>
): { alias: Alias; args: string[] } | null {
  const trimmed = segment.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();

  // In order of specificity, so exact matches always win over prefix over regex
  for (const prepared of prepare(aliases)) {
    const { alias, lower: pat } = prepared;
    if (excludeIds?.has(alias.id)) continue;

    switch (alias.matchMode) {
      case 'exact': {
        if (lower === pat) {
          return { alias, args: [] };
        }
        break;
      }
      case 'prefix': {
        if (lower === pat) {
          return { alias, args: [] };
        }
        if (lower.startsWith(pat) && trimmed[pat.length] === ' ') {
          const rest = trimmed.slice(pat.length).trim();
          return { alias, args: rest ? rest.split(/\s+/) : [] };
        }
        break;
      }
      case 'regex': {
        if (prepared.re === undefined) {
          try {
            prepared.re = new RegExp(alias.pattern, 'i');
          } catch (e) {
            console.warn(`[Alias] Invalid regex pattern "${alias.pattern}":`, e);
            prepared.re = null;
          }
        }
        const match = prepared.re?.exec(trimmed);
        if (match) {
          const args =
            match.length > 1 ? match.slice(1).map((g) => g ?? '') : trimmed.split(/\s+/).slice(1);
          return { alias, args };
        }
        break;
      }
    }
  }

  return null;
}

/**
 * Expand a single command segment through alias matching and substitution.
 * Handles nested expansion with depth protection.
 */
function expandSegment(
  segment: string,
  aliases: Alias[],
  enableSpeedwalk: boolean,
  depth: number,
  subOptions?: SubstitutionOptions,
  separator = ';;',
  excludeIds?: Set<string>
): ExpandedCommand[] {
  const trimmed = segment.trim();
  if (!trimmed) return [{ type: 'send', text: '' }];

  // Recursion protection
  if (depth >= MAX_EXPANSION_DEPTH) {
    return [
      { type: 'echo', text: '[Alias recursion limit reached]' },
      { type: 'send', text: trimmed },
    ];
  }

  // Check for speedwalk before alias matching
  if (enableSpeedwalk && SPEEDWALK_LINE_RE.test(trimmed)) {
    const dirs = expandSpeedwalk(trimmed);
    return dirs.map((d) => ({ type: 'send' as const, text: d }));
  }

  // Try alias match
  const match = matchAlias(trimmed, aliases, excludeIds);
  if (!match) {
    return [parseDirective(trimmed)];
  }

  // Exclude this alias from matching in its own body expansion to prevent self-recursion
  const childExcludeIds = excludeIds ? new Set(excludeIds) : new Set<string>();
  childExcludeIds.add(match.alias.id);
  subOptions?.onAlias?.(match.alias);

  // A script runs as one, with its words as arguments, wherever it stands
  if (match.alias.bodyMode === 'script') {
    return [{ type: 'script', alias: match.alias, args: match.args, exclude: childExcludeIds }];
  }

  // Substitute arguments into alias body (variables expanded at execution time)
  const expanded = substituteArgs(match.alias.body, match.args, subOptions);

  // Split the expanded body on the separator and recursively expand each part
  const subSegments = splitCommands(expanded, separator);
  const commands: ExpandedCommand[] = [];
  for (const sub of subSegments) {
    const subTrimmed = sub.trim();
    if (!subTrimmed) continue;

    // Check if this is a slash command (no alias expansion needed).
    // Known directives are parsed into typed commands; unknown slash
    // commands pass through as 'send' so executeCommands can route
    // them to dispatchBuiltinCommand.
    if (subTrimmed.startsWith('/')) {
      commands.push(parseDirective(subTrimmed));
    } else {
      // Recursively expand (may hit another alias, but not this one)
      commands.push(
        ...expandSegment(
          subTrimmed,
          aliases,
          enableSpeedwalk,
          depth + 1,
          subOptions,
          separator,
          childExcludeIds
        )
      );
    }
  }

  return commands;
}

/**
 * Find the position of the next unescaped separator or newline in the input.
 * Respects /spam and /var which consume the rest of the line.
 * Null if there is none; `length` is what to leave out there.
 */
function findNextSplit(input: string, separator = ';;'): { at: number; length: number } | null {
  const sepLen = separator.length;
  for (let i = 0; i < input.length; i++) {
    // Escaped separator: \ followed by separator → skip
    if (input[i] === '\\' && input.substring(i + 1, i + 1 + sepLen) === separator) {
      i += sepLen; // skip past the separator (loop increments past the \)
    } else if (input.substring(i, i + sepLen) === separator) {
      const before = input.slice(0, i).trim();
      // /spam and /var consume the rest of the line (separators included)
      if (/^\/spam\s+\d+\s/i.test(before) || /^\/var\s+(-g\s+)?\S+\s/i.test(before)) {
        i += sepLen - 1;
        continue;
      }
      return { at: i, length: sepLen };
    } else if (input[i] === '\r') {
      continue;
    } else if (input[i] === '\n') {
      return { at: i, length: 1 };
    }
  }
  return null;
}

/**
 * Main entry point: expand raw user input through the alias system.
 *
 * Processes the input left-to-right, trying prefix alias matching BEFORE
 * separator splitting so that prefix aliases with $* capture the full
 * argument string (including separators). Falls back to separator splitting
 * when no prefix alias matches.
 *
 * Also handles speedwalk expansion, special directives, and nested alias
 * expansion with recursion protection.
 */
export function expandInput(
  input: string,
  aliases: Alias[],
  options?: {
    enableSpeedwalk?: boolean;
    activeCharacter?: string | null;
    separator?: string;
    excludeAliasIds?: Set<string>;
    onAlias?: (alias: Alias) => void;
  }
): ExpansionResult {
  const enableSpeedwalk = options?.enableSpeedwalk ?? true;
  const separator = options?.separator ?? ';;';
  const excludeIds = options?.excludeAliasIds;
  const subOptions: SubstitutionOptions = {
    activeCharacter: options?.activeCharacter,
    onAlias: options?.onAlias,
  };

  const commands: ExpandedCommand[] = [];
  let remaining = input;

  while (remaining.length > 0) {
    const trimmed = remaining.trim();
    if (!trimmed) break;

    // A script gets its line as it was typed, separators and all, but not
    // the lines after it: those are other commands of a list
    const end = trimmed.indexOf('\n');
    const line = end < 0 ? trimmed : trimmed.slice(0, end).trimEnd();
    if (matchAlias(line, aliases, excludeIds)?.alias.bodyMode === 'script') {
      commands.push(
        ...expandSegment(line, aliases, enableSpeedwalk, 0, subOptions, separator, excludeIds)
      );
      remaining = end < 0 ? '' : trimmed.slice(end + 1);
      continue;
    }

    // Try matching the full remaining text against a prefix alias BEFORE
    // separator splitting so that prefix aliases with $* capture the full
    // argument string (including separators). Only consume across separators
    // when the alias arguments start with a directive that itself consumes
    // separators (/spam, /var), or when the alias body starts with a greedy
    // directive (so $* captures separators too). Otherwise split normally so that e.g.
    // "ta scrip;;wear scrip" becomes two separate commands.
    const fullMatch = matchAlias(trimmed, aliases, excludeIds);
    const argsStartWithDirective = fullMatch && /^\/(?:spam|var)$/i.test(fullMatch.args[0] ?? '');
    const bodyStartsWithGreedy =
      fullMatch && /^\/(?:spam|var)\s/i.test(fullMatch.alias.body.trim());
    if (
      fullMatch &&
      fullMatch.alias.bodyMode !== 'script' &&
      fullMatch.alias.matchMode === 'prefix' &&
      fullMatch.args.length > 0 &&
      (!findNextSplit(trimmed, separator) || argsStartWithDirective || bodyStartsWithGreedy)
    ) {
      // It takes the rest of the line
      commands.push(
        ...expandSegment(trimmed, aliases, enableSpeedwalk, 0, subOptions, separator, excludeIds)
      );
      break;
    }

    // No prefix alias match on the full remaining text.
    // Extract the next command up to the first unescaped separator/newline.
    const split = findNextSplit(remaining, separator);
    if (!split) {
      // No separators — process the rest as a single segment
      commands.push(
        ...expandSegment(trimmed, aliases, enableSpeedwalk, 0, subOptions, separator, excludeIds)
      );
      break;
    }

    const segment = remaining.slice(0, split.at).trim();
    remaining = remaining.slice(split.at + split.length);

    if (segment) {
      commands.push(
        ...expandSegment(segment, aliases, enableSpeedwalk, 0, subOptions, separator, excludeIds)
      );
    }
  }

  // If no commands produced, send the raw input
  if (commands.length === 0) {
    commands.push({ type: 'send', text: input });
  }

  return { commands };
}
