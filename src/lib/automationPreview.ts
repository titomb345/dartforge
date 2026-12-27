/**
 * "Try it" in the editors: runs an alias, trigger or timer as the game would
 * have it run, but with a runner that only writes down what it is told.
 */

import type { AutoItem, AutoKind } from './automationItems';
import type { Alias, ExpandedCommand } from '../types/alias';
import type { Macro } from '../types/macro';
import type { Timer } from '../types/timer';
import type { Trigger, TriggerMatch } from '../types/trigger';
import type { Variable } from '../types/variable';
import { expandInput, matchAlias } from './aliasEngine';
import { executeCommands, sayTime, splitCommands, type CommandRunner } from './commandUtils';
import { Stopped } from './automationRuns';
import { aliasWords, timerWords, triggerWords, tryScript, type ScriptError } from './scriptEngine';
import {
  expandTriggerBody,
  previewBlock,
  previewTriggers,
  substituteCaptures,
} from './triggerEngine';

/** Whatever has commands or a script to run */
export type BodyKind = AutoKind | 'macro';

/** What a try may look at (it changes nothing) */
export type Reads = Pick<
  CommandRunner,
  | 'getVariables'
  | 'getSkillCount'
  | 'findSkill'
  | 'getGameTime'
  | 'getCounter'
  | 'getMovementMode'
  | 'isMuted'
  | 'readFile'
>;

export interface TryTools {
  aliases: Alias[];
  separator: string;
  enableSpeedwalk: boolean;
  activeCharacter: string | null;
  globalScript: string;
  reads: Reads;
}

export interface TriedLine {
  text: string;
  /** Goes to the game, or is what DartForge does by itself */
  sent: boolean;
  /** This many of it in a row */
  times: number;
}

export interface Tried {
  lines: TriedLine[];
  /** There was more: a loop, or a very long list */
  cut: boolean;
  error: ScriptError | null;
}

const MAX_LINES = 100;
const MAX_STEPS = 5000;

/** The runner that only writes down, and what it wrote */
function paper(tools: TryTools) {
  const lines: TriedLine[] = [];
  const own: Variable[] = [];
  let steps = 0;
  let cut = false;
  let fill = () => {};
  const full = new Promise<void>((resolve) => (fill = resolve));
  const add = (text: string, sent: boolean) => {
    if (cut) throw new Stopped();
    const last = lines[lines.length - 1];
    if (last && last.text === text && last.sent === sent) last.times++;
    else if (lines.length < MAX_LINES) lines.push({ text, sent, times: 1 });
    else cut = true;
    if (++steps > MAX_STEPS) cut = true;
    if (!cut) return;
    fill();
    throw new Stopped();
  };
  /** Once it is full nothing goes on: a loop must not run for ever */
  const step = async (text: string, sent: boolean): Promise<void> => {
    try {
      add(text, sent);
    } catch {
      await new Promise(() => {});
    }
  };
  const does = (what: string) => (name: unknown) => add(`${what} ${String(name)}`, false);
  const { aliases, activeCharacter, globalScript, separator, enableSpeedwalk, reads } = tools;
  const runner: CommandRunner = {
    ...reads,
    send: (text) => step(text, true),
    echo: (text) => {
      // (The game screen says these for /spam and /var; here the lines do)
      const plain = text.replace(/\x1b\[[0-9;]*m/g, '');
      if (!/^\[Spam: |^\$\S+ = .* \((character|global)\)$/.test(plain))
        add(`shows you: ${plain}`, false);
    },
    wait: (ms) => step(`waits ${sayTime(ms)}`, false),
    expand: (input, exclude) =>
      expandInput(input, aliases, {
        enableSpeedwalk,
        activeCharacter,
        separator,
        excludeAliasIds: exclude,
      }).commands,
    runAlias: async (alias, args, exclude, self) => {
      const inner: CommandRunner = {
        ...self,
        expand: (input, more) => self.expand(input, new Set([...exclude, ...(more ?? [])])),
      };
      const words = aliasWords(args, activeCharacter);
      const error = await tryScript(alias.body, words, inner, globalScript, note);
      if (error) note(`script error in “${alias.pattern}”: ${error.message}`);
    },
    setVar: (name, value) => {
      own.unshift({ id: '', name, value, enabled: true, createdAt: '', updatedAt: '' });
      add(`$${name} becomes ${value}`, false);
    },
    getVariables: () => [...own, ...reads.getVariables()],
    convert: (args) => add(`converts ${args}`, false),
    writeFile: async (path) => step(`writes the file ${path}`, false),
    playSound: does('plays'),
    enableTimer: does('turns on the timer'),
    disableTimer: does('turns off the timer'),
    enableTrigger: does('turns on the trigger'),
    disableTrigger: does('turns off the trigger'),
    enableAlias: does('turns on the alias'),
    disableAlias: does('turns off the alias'),
    enableTriggerGroup: does('turns on the triggers in'),
    disableTriggerGroup: does('turns off the triggers in'),
    enableAliasGroup: does('turns on the aliases in'),
    disableAliasGroup: does('turns off the aliases in'),
    enableTimerGroup: does('turns on the timers in'),
    disableTimerGroup: does('turns off the timers in'),
    setMovementMode: does('sets the movement mode to'),
  };
  const note = (text: string) => add(text, false);
  /** Runs `work` until it ends or there is no more room */
  const run = async (work: () => Promise<ScriptError | null | void>): Promise<Tried> => {
    let error: ScriptError | null = null;
    try {
      error = (await Promise.race([work(), full])) ?? null;
    } catch (e) {
      if (!(e instanceof Stopped)) error = { message: String(e), line: null };
    }
    return { lines, cut, error };
  };
  return { runner, note, run };
}

function runCommands(commands: ExpandedCommand[], tools: TryTools): Promise<Tried> {
  const { runner, run } = paper(tools);
  return run(() => executeCommands(commands, runner));
}

function runBody(body: string, words: Record<string, unknown>, tools: TryTools): Promise<Tried> {
  const { runner, note, run } = paper(tools);
  return run(() => tryScript(body, words, runner, tools.globalScript, note));
}

/** Runs a script that is only written down until the player asks for it */
export type Trial =
  | { script: true; run: () => Promise<Tried> }
  | { script: false; tried: Promise<Tried> };

export type AliasTry =
  | { hit: false; other: Alias | null }
  | { hit: true; args: string[]; trial: Trial };

/** `line` typed with `draft` saved: `aliases` as withDraft gives them, those before it have their say */
export function tryAlias(draft: Alias, aliases: Alias[], line: string, tools: TryTools): AliasTry {
  const mine = aliases.find((a) => a.id === draft.id) ?? draft;
  const won = matchAlias(line.trim(), aliases);
  if (won?.alias.id !== mine.id) {
    const alone = matchAlias(line.trim(), [mine]);
    return { hit: false, other: alone ? (won?.alias ?? null) : null };
  }
  const own = { ...tools, aliases };
  if (mine.bodyMode === 'script') {
    const words = aliasWords(won.args, tools.activeCharacter);
    return {
      hit: true,
      args: won.args,
      // (Not started again by what it sends itself)
      trial: {
        script: true,
        run: () =>
          runBody(mine.body, words, { ...own, aliases: aliases.filter((a) => a !== mine) }),
      },
    };
  }
  const commands = expandInput(line, aliases, {
    enableSpeedwalk: tools.enableSpeedwalk,
    activeCharacter: tools.activeCharacter,
    separator: tools.separator,
  }).commands;
  return { hit: true, args: won.args, trial: { script: false, tried: runCommands(commands, own) } };
}

export interface TriggerTry {
  match: TriggerMatch;
  /** The line as it is shown instead, when it is */
  shown: string | null;
  /** For one of several lines: it did not come to its end within what was typed */
  open: boolean;
  trial: Trial | null;
}

export function tryTrigger(draft: Trigger, text: string, tools: TryTools): TriggerTry | null {
  const mine = { ...draft, enabled: true };
  const lines = text.split('\n');
  const block = mine.multiLine && mine.endPattern ? previewBlock(lines, mine) : null;
  const match = mine.multiLine && mine.endPattern ? block?.match : previewTriggers(text, [mine])[0];
  if (!match) return null;
  const { activeCharacter, separator } = tools;
  const shown =
    !mine.gag && mine.replacement
      ? substituteCaptures(mine.replacement, match, activeCharacter)
      : null;
  let trial: Trial | null = null;
  if (mine.body.trim() && mine.bodyMode === 'script') {
    const words = triggerWords(match, activeCharacter);
    trial = { script: true, run: () => runBody(mine.body, words, tools) };
  } else if (mine.body.trim()) {
    const expand = (input: string) =>
      expandInput(input, tools.aliases, {
        enableSpeedwalk: tools.enableSpeedwalk,
        activeCharacter,
        separator,
      }).commands;
    const commands = expandTriggerBody(mine.body, match, activeCharacter, separator).flatMap((c) =>
      c.type === 'send' ? expand(c.text) : [c]
    );
    trial = { script: false, tried: runCommands(commands, tools) };
  }
  return { match, shown, open: block !== null && block.to === null, trial };
}

export function tryTimer(draft: Timer, tools: TryTools): Trial | null {
  if (!draft.body.trim()) return null;
  if (draft.bodyMode === 'script')
    return {
      script: true,
      run: () => runBody(draft.body, timerWords(tools.activeCharacter), tools),
    };
  const { commands } = expandInput(draft.body, tools.aliases, {
    enableSpeedwalk: tools.enableSpeedwalk,
    activeCharacter: tools.activeCharacter,
    separator: tools.separator,
  });
  return { script: false, tried: runCommands(commands, tools) };
}

/** A macro, as the key would run it: line by line */
export function tryMacro(body: string, bodyMode: Macro['bodyMode'], tools: TryTools): Trial | null {
  if (!body.trim()) return null;
  if (bodyMode === 'script')
    return { script: true, run: () => runBody(body, aliasWords([], tools.activeCharacter), tools) };
  const { aliases, enableSpeedwalk, activeCharacter, separator } = tools;
  const commands = body
    .split('\n')
    .filter((line) => line.trim())
    .flatMap(
      (line) =>
        expandInput(line.trim(), aliases, { enableSpeedwalk, activeCharacter, separator }).commands
    );
  return { script: false, tried: runCommands(commands, tools) };
}

/** What will not do in commands what it seems to; null: nothing of the kind */
export function strayWords(kind: BodyKind, item: AutoItem, separator: string): string | null {
  const all = splitCommands(item.body, separator).join('\n');
  const stray = {
    alias: /\$line\b|\$0/,
    trigger: /\$\*|\$!|\$opposite\d/,
    timer: /\$\d|\$\*|\$line\b/,
    macro: /\$\d|\$\*|\$line\b/,
  }[kind].exec(all)?.[0];
  if (stray) return `${stray} means nothing in ${kind === 'alias' ? 'an alias' : `a ${kind}`}`;
  const numbered = kind === 'trigger' && (item as Trigger).matchMode !== 'regex';
  const found = numbered && /\$[1-9]/.exec(all)?.[0];
  if (found) return `${found} is empty here: only a regex with ( ) finds parts of a line`;
  // "wear cloak; smile" is one command, unless the separator says otherwise
  if (/[^;];\s*\w/.test(all) && separator !== ';')
    return `A single ; does not start a new command. Use a new line, or ${separator}`;
  return null;
}
