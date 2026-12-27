import { javascriptLanguage } from '@codemirror/lang-javascript';
import type { Alias } from '../types/alias';
import type { TriggerMatch } from '../types/trigger';
import type { AutoKind } from './automationItems';
import { automationRuns, Stopped } from './automationRuns';
import type { CommandRunner } from './commandUtils';
import { executeCommands, sayTime, wait } from './commandUtils';
import { getTierForCount, getImprovesToNextTier } from './skillTiers';
import { getSkillCategory } from './skillCategories';
import { scriptFetch } from './scriptFetch';

/**
 * AsyncFunction constructor — allows `await` inside dynamically created functions.
 */
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => (...args: unknown[]) => Promise<void>;

// ── Idle tracking ────────────────────────────────────────────────────
// In-memory timestamp of the last user-typed command (not timers/triggers/aliases).
// Initialized to Date.now() so a fresh session counts as "active".

let _lastUserInputTimeTs = Date.now();

/** Called from handleSend / quick buttons and at a login: the player is here. */
export function stampUserInput(): void {
  _lastUserInputTimeTs = Date.now();
}

// ── Compiled function cache ──────────────────────────────────────────

type Compiled = (...args: unknown[]) => Promise<void>;
const fnCache = new Map<string, Compiled>();
const MAX_CACHE_SIZE = 200;

function getOrCompile(paramNames: string[], body: string, globalScript: string): Compiled {
  const key = `${paramNames.join()}\0${globalScript}\0${body}`;
  let fn = fnCache.get(key);
  if (fn) return fn;

  fn = new AsyncFunction(...paramNames, withShared(body, globalScript));

  // Evict oldest entries when cache grows too large
  if (fnCache.size >= MAX_CACHE_SIZE) {
    const first = fnCache.keys().next().value;
    if (first !== undefined) fnCache.delete(first);
  }
  fnCache.set(key, fn);
  return fn;
}

const withShared = (body: string, globalScript: string) =>
  globalScript ? `${globalScript}\n${body}` : body;

// ── Shared API builders ──────────────────────────────────────────────
// Extracted so both trigger and alias execution share one implementation.

function buildApi(runner: CommandRunner) {
  const delay = (ms: number): Promise<void> => (runner.wait ?? wait)(Number(ms) || 0);

  const startedOn = runner.connection?.();
  const send = async (text: string) => {
    // (See `connection` on CommandRunner)
    if (runner.connection?.() !== startedOn) throw new Stopped();
    const commands = runner.expand(String(text));
    await executeCommands(commands, runner);
  };

  const echo = (text: string) => runner.echo(String(text));

  const setVar = (name: string, value: string, scope?: 'character' | 'global') => {
    runner.setVar(String(name), String(value), scope ?? 'character');
  };

  const getVar = (name: string): string => {
    const vars = runner.getVariables();
    const found = vars.find((v) => v.name === String(name) && v.enabled);
    return found?.value ?? '';
  };

  const spam = async (count: number, text: string) => {
    const n = Math.min(Math.max(Math.floor(count), 1), 1000);
    for (let i = 0; i < n; i++) {
      await send(text);
    }
  };

  /** Returns the epoch ms of the last user-typed command (0 = none this session). */
  const lastUserInputTime = (): number => _lastUserInputTimeTs;

  // ── Skill accessors ──────────────────────────────────────────────

  const getSkillCount = (name: string): number => runner.getSkillCount(String(name));

  /** "dpd" -> "delior's_pocket_dimension"; '' when no one skill fits */
  const getSkillFromNickname = (nickname: string): string => runner.findSkill(String(nickname));

  const getSkillLevel = (name: string): string => {
    return getTierForCount(runner.getSkillCount(String(name))).name;
  };

  const getSkillTier = (name: string): number => {
    return getTierForCount(runner.getSkillCount(String(name))).level;
  };

  const getSkillNext = (name: string): number => {
    return getImprovesToNextTier(runner.getSkillCount(String(name)));
  };

  const getSkillGroup = (name: string): string => {
    return getSkillCategory(String(name))[0];
  };

  const getSkill = (
    name: string
  ): { level: string; count: number; tier: number; next: number; group: string } => {
    const n = String(name);
    const count = runner.getSkillCount(n);
    const t = getTierForCount(count);
    return {
      level: t.name,
      count,
      tier: t.level,
      next: getImprovesToNextTier(count),
      group: getSkillCategory(n)[0],
    };
  };

  const readFile = async (path: string): Promise<string> => runner.readFile(String(path));
  const writeFile = async (path: string, content: string): Promise<void> =>
    runner.writeFile(String(path), String(content));
  const playSound = (id: number | string) => {
    if (typeof id === 'string') runner.playSound(id);
    else runner.playSound(Number(id));
  };
  const enableTimer = (name: string) => runner.enableTimer(String(name));
  const disableTimer = (name: string) => runner.disableTimer(String(name));
  // startTimer/stopTimer are legacy aliases for enableTimer/disableTimer.
  const startTimer = enableTimer;
  const stopTimer = disableTimer;
  const enableTrigger = (name: string) => runner.enableTrigger(String(name));
  const disableTrigger = (name: string) => runner.disableTrigger(String(name));
  const enableAlias = (name: string) => runner.enableAlias(String(name));
  const disableAlias = (name: string) => runner.disableAlias(String(name));
  const enableTriggerGroup = (group: string) => runner.enableTriggerGroup(String(group));
  const disableTriggerGroup = (group: string) => runner.disableTriggerGroup(String(group));
  const enableAliasGroup = (group: string) => runner.enableAliasGroup(String(group));
  const disableAliasGroup = (group: string) => runner.disableAliasGroup(String(group));
  const enableTimerGroup = (group: string) => runner.enableTimerGroup(String(group));
  const disableTimerGroup = (group: string) => runner.disableTimerGroup(String(group));
  const getGameTime = () => runner.getGameTime();
  const getCounter = (name: string) => runner.getCounter(String(name));
  const getMovementMode = () => runner.getMovementMode();
  const setMovementMode = (mode: string) => runner.setMovementMode(String(mode));
  const isMuted = (name: string): boolean => runner.isMuted(String(name));

  // The names a script knows these by
  return {
    send,
    echo,
    delay,
    setVar,
    getVar,
    spam,
    lastUserInputTime,
    getSkillCount,
    getSkillFromNickname,
    getSkillLevel,
    getSkillTier,
    getSkillNext,
    getSkillGroup,
    getSkill,
    readFile,
    writeFile,
    playSound,
    enableTimer,
    disableTimer,
    startTimer,
    stopTimer,
    enableTrigger,
    disableTrigger,
    enableAlias,
    disableAlias,
    enableTriggerGroup,
    disableTriggerGroup,
    enableAliasGroup,
    disableAliasGroup,
    enableTimerGroup,
    disableTimerGroup,
    getGameTime,
    getCounter,
    getMovementMode,
    setMovementMode,
    isMuted,
  };
}

function charNames(activeCharacter: string | null) {
  const name = activeCharacter ?? '';
  return { name, cap: name.charAt(0).toUpperCase() + name.slice(1) };
}

// ── The words a script starts with ───────────────────────────────────

type Words = Record<string, unknown>;

export function triggerWords(match: TriggerMatch, activeCharacter: string | null): Words {
  const words: Words = {};
  for (let i = 0; i <= 9; i++) words[`$${i}`] = match.captures[i] ?? '';
  const { name, cap } = charNames(activeCharacter);
  return { ...words, $line: match.line, $me: name, $Me: cap };
}

export function aliasWords(args: string[], activeCharacter: string | null): Words {
  const words: Words = {};
  for (let i = 1; i <= 9; i++) words[`$${i}`] = args[i - 1] ?? '';
  const { name, cap } = charNames(activeCharacter);
  return { ...words, args: args.join(' '), argList: [...args], $me: name, $Me: cap };
}

export function timerWords(activeCharacter: string | null): Words {
  const { name, cap } = charNames(activeCharacter);
  return { $me: name, $Me: cap };
}

// ── Running ──────────────────────────────────────────────────────────

/** Whose script it is, for its errors */
export interface ScriptOwner {
  kind: AutoKind | 'button' | 'macro';
  id?: string;
  name: string;
}

/** Runs a script. An error is shown on the game screen and kept for its row in the panel. */
export async function runScript(
  owner: ScriptOwner,
  body: string,
  words: Words,
  runner: CommandRunner,
  globalScript: string
): Promise<void> {
  const params = { ...buildApi(runner), fetch: scriptFetch, ...words };
  try {
    await getOrCompile(Object.keys(params), body, globalScript)(...Object.values(params));
  } catch (err) {
    if (err instanceof Stopped) return;
    const { message } = scriptError(err, body, globalScript, 2);
    if (owner.id) automationRuns.failed(owner.id, message);
    const whose = owner.name ? `${owner.kind} "${owner.name}"` : `a ${owner.kind}`;
    runner.echo(`\x1b[31m[Script error in ${whose}] ${message}\x1b[0m`);
  }
}

/** An alias written as a script, sending through `self`; those in `exclude` are not run inside it */
export function runAliasScript(
  alias: Alias,
  args: string[],
  exclude: Set<string>,
  self: CommandRunner,
  activeCharacter: string | null,
  globalScript: string
): Promise<void> {
  return runScript(
    { kind: 'alias', id: alias.id, name: alias.name || alias.pattern },
    alias.body,
    aliasWords(args, activeCharacter),
    {
      ...self,
      expand: (input, more) => self.expand(input, new Set([...exclude, ...(more ?? [])])),
    },
    globalScript
  );
}

export interface ScriptError {
  message: string;
  /** In the script itself; null: not known, or in the shared script */
  line: number | null;
}

/** `offset`: lines of the compiled function before the script's first */
function scriptError(
  err: unknown,
  body: string,
  globalScript: string,
  offset: number
): ScriptError {
  const said = err instanceof Error ? err.message : String(err);
  const own = checkScript(body);
  if (own) return own;
  const at = /<anonymous>:(\d+):\d+/.exec((err instanceof Error && err.stack) || '');
  const shared = globalScript ? globalScript.split('\n').length : 0;
  if (!at) {
    // It does not even start, and not for its own words
    const inShared = err instanceof SyntaxError && shared > 0 && checkScript(globalScript);
    return { message: inShared ? `In your shared script: ${inShared.message}` : said, line: null };
  }
  const line = Number(at[1]) - offset;
  if (line <= shared)
    return { message: `In your shared script, line ${line}: ${said}`, line: null };
  return { message: `Line ${line - shared}: ${said}`, line: line - shared };
}

const checked = new Map<string, string | null>();
/** Of a script in a list: its mistake, looked for once */
export function scriptMistake(body: string): string | null {
  let said = checked.get(body);
  if (said === undefined) {
    if (checked.size > 500) checked.clear();
    checked.set(body, (said = checkScript(body)?.message ?? null));
  }
  return said;
}

/** Can it run at all? Null when it can. */
export function checkScript(body: string): ScriptError | null {
  try {
    new AsyncFunction(body);
    return null;
  } catch (err) {
    const said = err instanceof Error ? err.message : String(err);
    let at: number | null = null;
    javascriptLanguage.parser.parse(body).iterate({
      enter: (node) => {
        if (node.type.isError) at ??= node.from;
      },
    });
    const line = at === null ? null : body.slice(0, at).split('\n').length;
    return { message: line === null ? said : `Line ${line}: ${said}`, line };
  }
}

/** JavaScript's own, and what of the browser changes nothing: a try may use these */
const HARMLESS = new Set(
  (
    'undefined NaN Infinity Object Function Array String Number Boolean Symbol BigInt Math JSON ' +
    'Date RegExp Map Set WeakMap WeakSet WeakRef Promise Proxy Reflect Intl Iterator ' +
    'Error TypeError RangeError SyntaxError ReferenceError EvalError URIError AggregateError ' +
    'ArrayBuffer DataView Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array ' +
    'Int32Array Uint32Array Float32Array Float64Array BigInt64Array BigUint64Array ' +
    'parseInt parseFloat isNaN isFinite encodeURI encodeURIComponent decodeURI ' +
    'decodeURIComponent escape unescape console performance crypto structuredClone atob btoa ' +
    'TextEncoder TextDecoder URL URLSearchParams Headers Response Blob FormData ' +
    'AbortController AbortSignal Event EventTarget'
  ).split(' ')
);
/** Timers a try sees through; a script that sets itself again would go on for ever */
const MAX_LATER = 20;
/** A try that still has not ended by then waits for something that will not come */
const PATIENCE_MS = 3_000;

/** Stands for whatever a try must not touch: takes every call and does nothing */
function nothing(): unknown {
  const it: unknown = new Proxy(function () {}, {
    get: (_, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : it),
    set: () => true,
    apply: () => it,
    construct: () => it as object,
  });
  return it;
}

/**
 * Runs a script for "Try it": `runner` only writes down what it is told. The
 * network is not asked, functions that running scripts left in the window are
 * not called (they still talk to the game), and what this one leaves there is
 * gone after it.
 */
export async function tryScript(
  body: string,
  words: Words,
  runner: CommandRunner,
  globalScript: string,
  say: (line: string) => void
): Promise<ScriptError | null> {
  const real = globalThis as unknown as Record<PropertyKey, unknown>;
  let left = MAX_LATER;
  let waiting = 0;
  let ended = () => {};
  let failed = (_: unknown) => {};
  const failure = new Promise<never>((_, reject) => (failed = reject));
  failure.catch(() => {});
  /** What a script does after a while is done at once here */
  const later =
    (how: string) =>
    (does: unknown, ms?: number, ...args: unknown[]) => {
      say(`${how} ${sayTime(Number(ms) || 0)}`);
      if (typeof does !== 'function' || left-- <= 0) return 0;
      waiting++;
      Promise.resolve()
        .then(() => does(...args))
        .catch(failed)
        .finally(() => {
          if (--waiting === 0) ended();
        });
      return 0;
    };
  const own: Record<PropertyKey, unknown> = {
    fetch: async (url: unknown) => {
      say(`asks ${String(url).replace(/^(\w+:\/\/[^/]+).*/, '$1')} on the web`);
      return new Response('{}', { status: 200 });
    },
    setTimeout: later('goes on after'),
    setInterval: later('goes on every'),
    clearTimeout: () => {},
    clearInterval: () => {},
  };
  const known = (key: PropertyKey) => key in own || key in real;
  const read = (key: PropertyKey): unknown => {
    if (key in own || !(key in real)) return own[key];
    const value = real[key];
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
    if (HARMLESS.has(String(key))) return value;
    // Something a script left there: its own copy, when there is no more to it than data
    try {
      own[key] = structuredClone(value);
    } catch {
      say(`uses ${String(key)}, which is left out here`);
      own[key] = nothing();
    }
    return own[key];
  };
  const outside: unknown = new Proxy(own, {
    has: (_, key) => known(key),
    get: (_, key) => read(key),
  });
  own.window = own.globalThis = own.self = outside;
  const params = { ...buildApi(runner), ...words };
  // A name that is only written to ("x = 1") would land in the real window
  const written = new Set(
    [...withShared(body, globalScript).matchAll(/([\w$]+)\s*=(?!=)/g)].map((m) => m[1])
  );
  const scope = new Proxy(own, {
    has: (_, key) => known(key) || written.has(String(key)),
    get: (_, key) => (key === Symbol.unscopables ? undefined : read(key)),
  });
  try {
    const make = new Function(
      'scope',
      `with (scope) return async function (${Object.keys(params).join()}\n) {\n${withShared(body, globalScript)}\n}`
    );
    const work = async () => {
      await make(scope)(...Object.values(params));
      while (waiting > 0) await new Promise<void>((resolve) => (ended = resolve));
      return true;
    };
    const tired = new Promise<false>((resolve) => setTimeout(resolve, PATIENCE_MS, false));
    if (!(await Promise.race([work(), failure, tired]))) say('still waits for something');
    return null;
  } catch (err) {
    if (err instanceof Stopped) return null;
    return scriptError(err, body, globalScript, 4);
  }
}
