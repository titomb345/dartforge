import type { Alias, AliasId, ExpandedCommand } from '../types/alias';
import type { Variable } from '../types/variable';
import { expandVariables, expandSkillFunctions } from './variableEngine';

/**
 * Split a raw input string on the configured separator and newlines.
 * Prefix the separator with `\` to use it literally (e.g. `\;;` → `;;`).
 */
export function splitCommands(input: string, separator = ';;'): string[] {
  const parts: string[] = [];
  let current = '';
  const sepLen = separator.length;

  for (let i = 0; i < input.length; i++) {
    // Escaped separator: \ followed by the separator → emit separator literally
    if (input[i] === '\\' && input.substring(i + 1, i + 1 + sepLen) === separator) {
      current += separator;
      i += sepLen; // skip past the separator (loop increments past the \)
    } else if (input.substring(i, i + sepLen) === separator) {
      const ct = current.trim();
      // /spam and /var consume the rest of the line (separators included)
      if (/^\/spam\s+\d+\s/i.test(ct) || /^\/var\s+(-g\s+)?\S+\s/i.test(ct)) {
        current += separator;
        i += sepLen - 1;
      } else {
        parts.push(current);
        current = '';
        i += sepLen - 1; // -1 because the loop increments
      }
    } else if (input[i] === '\r') {
      // skip carriage returns (handle \r\n as just \n)
      continue;
    } else if (input[i] === '\n') {
      parts.push(current);
      current = '';
    } else {
      current += input[i];
    }
  }
  parts.push(current);
  return parts;
}

/**
 * Parse special directives (/delay, /echo) from a command string.
 * Returns an ExpandedCommand.
 */
export function parseDirective(cmd: string): ExpandedCommand {
  const trimmed = cmd.trim();

  // /delay <ms>
  const delayMatch = trimmed.match(/^\/delay\s+(\d+)$/i);
  if (delayMatch) {
    return { type: 'delay', ms: parseInt(delayMatch[1], 10) };
  }
  if (/^\/delay\b/i.test(trimmed)) {
    return { type: 'error', message: '[Delay] Usage: /delay <ms>' };
  }

  // /echo <text>
  const echoMatch = trimmed.match(/^\/echo\s+(.+)$/i);
  if (echoMatch) {
    return { type: 'echo', text: echoMatch[1] };
  }
  if (/^\/echo\b/i.test(trimmed)) {
    return { type: 'error', message: '[Echo] Usage: /echo <text>' };
  }

  // /spam <count> <command>
  const spamMatch = trimmed.match(/^\/spam\s+(\d+)\s+(.+)$/i);
  if (spamMatch) {
    const count = Math.min(parseInt(spamMatch[1], 10), 1000);
    return { type: 'spam', count, command: spamMatch[2] };
  }
  if (/^\/spam\b/i.test(trimmed)) {
    return { type: 'error', message: '[Spam] Usage: /spam <count> <command>' };
  }

  // /var [-g] <name> <value>
  const varMatch = trimmed.match(/^\/var\s+(-g\s+)?(\S+)\s+(.+)$/i);
  if (varMatch) {
    const scope = varMatch[1] ? ('global' as const) : ('character' as const);
    return { type: 'var', name: varMatch[2], value: varMatch[3], scope };
  }

  // /convert <args>
  const convertMatch = trimmed.match(/^\/convert\s+(.+)$/i);
  if (convertMatch) {
    return { type: 'convert', args: convertMatch[1] };
  }

  // Plain send
  return { type: 'send', text: trimmed };
}

/**
 * Format a list of expanded commands into human-readable preview text.
 * Flattens /spam by expanding the inner command and repeating it.
 * @param expand — optional callback to expand the spam inner command through the alias engine
 */
export function formatCommandPreview(
  commands: ExpandedCommand[],
  expand?: (input: string) => ExpandedCommand[],
  spamDepth = 0
): string[] {
  const lines: string[] = [];
  for (const cmd of commands) {
    switch (cmd.type) {
      case 'send':
        lines.push(cmd.text);
        break;
      case 'delay':
        lines.push(`[delay ${cmd.ms}ms]`);
        break;
      case 'echo':
        lines.push(`[echo] ${cmd.text}`);
        break;
      case 'spam': {
        if (cmd.count <= 0) break;
        if (spamDepth > 0) {
          lines.push('[Nested /spam not allowed]');
          break;
        }
        const inner = expand ? expand(cmd.command) : [parseDirective(cmd.command)];
        const once = formatCommandPreview(inner, expand, spamDepth + 1);
        for (let i = 0; i < cmd.count; i++) {
          lines.push(...once);
        }
        break;
      }
      case 'var':
        lines.push(`[var] $${cmd.name} = ${cmd.value}`);
        break;
      case 'convert':
        lines.push(`[convert] ${cmd.args}`);
        break;
      case 'error':
        lines.push(`[error] ${cmd.message}`);
        break;
      case 'script':
        lines.push(`[script] ${cmd.alias.name || cmd.alias.pattern}`);
        break;
    }
  }
  return lines;
}

export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** "0.5 s", "45 s", "5 min", "1 min 30 s" */
export function sayTime(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 100) / 10} s`;
  const min = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return s ? `${min} min ${s} s` : `${min} min`;
}

/** Callbacks for command execution — lets callers customize send/echo behavior. */
export interface CommandRunner {
  send: (text: string) => Promise<void>;
  echo: (text: string) => void;
  /** `exclude`: aliases to leave alone (a script must not start itself again) */
  expand: (input: string, exclude?: Set<AliasId>) => ExpandedCommand[];
  /** Runs an alias written as a script, sending through `self` */
  runAlias: (
    alias: Alias,
    args: string[],
    exclude: Set<AliasId>,
    self: CommandRunner
  ) => Promise<void>;
  setVar: (name: string, value: string, scope: 'character' | 'global') => void;
  /**
   * Another number after every connect and disconnect. What was started on one
   * connection sends nothing on the next: after a wait it would land in the
   * login prompt. Left out: it does not matter
   */
  connection?: () => number;
  /** Between commands; left out: really wait */
  wait?: (ms: number) => Promise<void>;
  convert: (args: string) => void;
  getVariables: () => Variable[];
  getSkillCount: (skillName: string) => number;
  /** "dpd" -> "delior's_pocket_dimension" (skillLookup.ts); '' when no one skill fits */
  findSkill: (nickname: string) => string;
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
  playSound: (id: number | string) => void;
  enableTimer: (name: string) => void;
  disableTimer: (name: string) => void;
  enableTrigger: (name: string) => void;
  disableTrigger: (name: string) => void;
  enableAlias: (name: string) => void;
  disableAlias: (name: string) => void;
  enableTriggerGroup: (group: string) => void;
  disableTriggerGroup: (group: string) => void;
  enableAliasGroup: (group: string) => void;
  disableAliasGroup: (group: string) => void;
  enableTimerGroup: (group: string) => void;
  disableTimerGroup: (group: string) => void;
  getGameTime: () => { hour: number; timeOfDay: string; date: string; holiday: string | null };
  getCounter: (name: string) => {
    status: string;
    totalImps: number;
    elapsedMs: number;
    perMinute: number;
    perHour: number;
    skills: { skill: string; count: number }[];
  } | null;
  getMovementMode: () => string;
  setMovementMode: (mode: string) => void;
  /** Muted in the chat window, or a gagged NPC */
  isMuted: (name: string) => boolean;
}

/**
 * Execute a list of expanded commands using the provided runner.
 * Handles send, delay, echo, spam, var, and convert.
 * Variables are expanded just-in-time so /var updates are visible to later commands.
 * A local overlay ensures vars set via /var are immediately available to subsequent
 * commands in the same sequence (React state updates are async and wouldn't be visible).
 */
export async function executeCommands(
  commands: ExpandedCommand[],
  runner: CommandRunner,
  spamDepth = 0,
  localVars?: Variable[]
): Promise<void> {
  // Local overrides accumulate /var sets during this execution.
  // Placed BEFORE runner vars so they win on name collisions.
  const overrides = localVars ?? [];
  const ev = (text: string) => {
    const withVars = expandVariables(text, [...overrides, ...runner.getVariables()]);
    return expandSkillFunctions(withVars, runner.getSkillCount, runner.findSkill);
  };

  const startedOn = runner.connection?.();

  for (const cmd of commands) {
    // (A wait may have outlived the connection)
    if (runner.connection?.() !== startedOn) return;
    switch (cmd.type) {
      case 'send': {
        const expanded = ev(cmd.text);
        // If variable expansion changed the text (e.g., $reattackAction → /spam 1 k demon;sf),
        // re-process through the pipeline so directives are executed, not sent raw to the MUD.
        if (expanded !== cmd.text) {
          const reExpanded = runner.expand(expanded);
          await executeCommands(reExpanded, runner, spamDepth, overrides);
        } else {
          await runner.send(expanded);
        }
        break;
      }
      case 'delay':
        await (runner.wait ?? wait)(cmd.ms);
        break;
      case 'echo':
        runner.echo(ev(cmd.text));
        break;
      case 'spam': {
        if (cmd.count <= 0) break;
        if (spamDepth > 0) {
          runner.echo('[Nested /spam not allowed]');
          break;
        }
        runner.echo(`[Spam: ${cmd.command} (x${cmd.count})]`);
        const expanded = runner.expand(ev(cmd.command));
        for (let i = 0; i < cmd.count; i++) {
          if (runner.connection?.() !== startedOn) return;
          await executeCommands(expanded, runner, spamDepth + 1, overrides);
        }
        break;
      }
      case 'var': {
        const value = ev(cmd.value);
        runner.setVar(cmd.name, value, cmd.scope);
        // Add to local overrides so subsequent commands see it immediately
        overrides.push({
          id: '',
          name: cmd.name,
          value,
          enabled: true,
          createdAt: '',
          updatedAt: '',
        });
        runner.echo(`$${cmd.name} = ${value} (${cmd.scope})`);
        break;
      }
      case 'convert':
        runner.convert(ev(cmd.args));
        break;
      case 'error':
        runner.echo(`\x1b[31m${cmd.message}\x1b[0m`);
        break;
      case 'script':
        await runner.runAlias(cmd.alias, cmd.args.map(ev), cmd.exclude, runner);
        break;
    }
  }
}
