import type { ActionBlocker } from './actionBlocker';
import { buildDoorSequence, type DoorAhead } from './doorSequence';
import {
  applyMovementMode,
  movementModeLabel,
  movementModeNamed,
  type MovementMode,
} from './movementMode';
import type { AutoInscriber } from './autoInscriber';
import type { AutoLast } from './autoLast';
import {
  AUTOCAST_BLOCK_LABEL,
  describeBatchRule,
  isValidBatchRule,
  type AutoCaster,
} from './autoCaster';
import type { AutoConc } from './autoConc';
import { formatDelay, formatStudies, type AutoStudy } from './autoStudy';
import { MAX_REFRESH_TARGETS, type AutoRefresh } from './autoRefresh';
import type { PowercastJournal } from '../contexts/PowercastContext';
import { byModifier, castTable, percentText, sayBest } from './powercasts';
import { channelPace, type AutoChannel } from './autoChannel';
import { sayStored, SCINT } from './storedAura';
import { formatModifier, type AutoPowercast, type Vitals } from './autoPowercast';
import { AURA_LEVELS, findAuraLevel } from './auraPatterns';
import { MAX, maxAura, targetWords } from './maxAura';
import { parseConvertCommand, formatMultiConversion } from './currency';
import { lookUpSkill, splitSkillArg } from './skillLookup';
import { getSpellByAbbr, findSpellFuzzy } from './spellData';
import { SKILL_TIERS, getTierForCount, getImprovesToNextTier } from './skillTiers';
import type { Variable } from '../types/variable';
import type { AnnounceMode } from '../types';
import type { ImproveCounter } from '../types/counter';
import type { MudTransport } from './transport';
import { findGmcp, formatGmcpLine, gmcpSeen, isGmcpShown, setGmcpShown } from './gmcp';
import { applyAllocChange, formatLimbAlloc, parseAllocArgs, sameLimbAlloc } from './allocPatterns';
import { EMPTY_LIMB, type AllocData, type AllocProfile, type LimbAllocation } from '../types/alloc';

/** Shared context passed to all built-in command handlers */
export interface BuiltinContext {
  writeToTerm: (text: string) => void;
  sendCommand: (cmd: string) => Promise<unknown>;
  sendCommandViaRef: () => Promise<(cmd: string) => Promise<void>>;
  /** Send a command the action blocker held, now released: past the
   *  blocker, but tracked (mapper, loadout) and logged as sent like any */
  sendReleased: (cmd: string) => Promise<unknown>;
  /** Run the app's own checks (who, equip, ...) that came due during a block. */
  runBackgroundChecks: () => void;
  actionBlocker: ActionBlocker;
  actionBlockingEnabled: () => boolean;
  autoInscriber: AutoInscriber;
  autoCaster: AutoCaster;
  autoConc: AutoConc;
  autoStudy: AutoStudy;
  autoRefresh: AutoRefresh;
  autoPowercast: AutoPowercast;
  autoChannel: AutoChannel;
  /** The powercast journal, oldest first */
  powercasts: () => PowercastJournal;
  /** What /autocast, /autoinscribe and /autostudy were last started with */
  autoLast: AutoLast;
  cycleMovementMode: () => void;
  setMovementMode: (mode: MovementMode) => void;
  /** The door this way, as the town map knows it */
  doorAhead: (dir: string) => DoorAhead | null;
  /** The live movement mode (lead / row / sneak prefix for bare moves) */
  movementMode: () => MovementMode;
  appSettings: {
    announceMode: AnnounceMode;
    announcePetMode: AnnounceMode;
    autoConcAction: string;
    doorKeys: number;
    updateAnnounceMode: (m: AnnounceMode) => void;
    updateAnnouncePetMode: (m: AnnounceMode) => void;
    updateAutoConcAction: (a: string) => void;
  };
  mergedVariables: () => Variable[];
  setVar: (name: string, value: string, scope: 'character' | 'global') => void;
  deleteVariableByName: (name: string) => boolean;
  skillData: () => { skills: Record<string, { count: number }> };
  /** The status bar's live concentration and aura readings. */
  vitals: () => Vitals;
  improveCounters: () => {
    /** As they are now, though the page has not drawn it yet */
    newest: () => { counters: ImproveCounter[]; activeCounterId: string | null };
    periodLengthMinutes: number;
    getElapsedMs: (c: ImproveCounter) => number;
    getPerMinuteRate: (c: ImproveCounter) => number;
    getPerPeriodRate: (c: ImproveCounter) => number;
    getPerHourRate: (c: ImproveCounter) => number;
    getSkillsSorted: (c: ImproveCounter) => Array<{ skill: string; count: number }>;
    setActiveCounterId: (id: string) => void;
  };
  counterValue: () => {
    startCounter: (id: string) => void;
    pauseCounter: (id: string) => void;
    resumeCounter: (id: string) => void;
    stopCounter: (id: string) => void;
    clearCounter: (id: string) => void;
  };
  expandAndExecute: (action: string) => Promise<void>;
  /** The connection's GMCP side (desktop only): /gmcp send and its status */
  gmcpTransport?: Pick<MudTransport, 'sendGmcp' | 'gmcpStatus'>;
  /** The Allocations panel, for /alloc (main session only) */
  alloc: () => AllocCommandTarget;
}

/** What /alloc needs from the Allocations panel (useAllocations provides it). */
export interface AllocCommandTarget {
  /** The newest data, including /alloc changes the panel hasn't drawn yet */
  getData: () => AllocData;
  setLimbAllocation: (limb: string, alloc: LimbAllocation) => Promise<string | null>;
  applyAll: (profileId: string) => Promise<void>;
  updateProfileFromLive: (profileId: string) => void;
  /** False: there is nothing to put back */
  putBack: () => Promise<boolean>;
}

type Handler = (trimmed: string, ctx: BuiltinContext) => Promise<boolean>;

/** Write cyan info text to the terminal. */
function echo(ctx: BuiltinContext, text: string): void {
  ctx.writeToTerm(`\x1b[36m${text}\x1b[0m\r\n`);
}

/** Write red error text to the terminal. */
function error(ctx: BuiltinContext, text: string): void {
  ctx.writeToTerm(`\x1b[31m${text}\x1b[0m\r\n`);
}

/** Callback suitable for engine .start/.stop/.set* echo parameters. */
function echoFn(ctx: BuiltinContext): (msg: string) => void {
  return (msg) => echo(ctx, msg);
}

// ── What all /auto commands have in common ───────────────────────────
//
// `/autoX <what> <numbers>` starts it, `on` starts the last one again, `off`
// stops, nothing at all says how it stands and shows examples, and a setting is
// its name and its value ("power 200"), running or not. The older forms with
// "set" and "adjust" in front, and with @ before a power, keep working.

/** Everything after the command, without "set" or "adjust" in front of a setting */
const autoArgs = (trimmed: string, command: string) =>
  trimmed
    .slice(command.length)
    .trim()
    .replace(/^(?:set|adjust)(?:\s+|$)/i, '');

const isOn = (args: string) => /^(on|start)$/i.test(args);
const isOff = (args: string) => /^(off|stop)$/i.test(args);
/** Nothing typed after it, or a word that asks */
const asksHow = (args: string) => /^(status|help|\?)?$/i.test(args);

/** "200" or "@200"; null for anything else */
function powerOf(word: string | undefined): number | null {
  const m = /^@?(\d+)$/.exec(word ?? '');
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** A few lines of "what you type   what it does" */
function examples(ctx: BuiltinContext, rows: [string, string][]): void {
  const width = Math.max(...rows.map(([typed]) => typed.length)) + 3;
  echo(ctx, rows.map(([typed, does]) => `  ${typed.padEnd(width)}${does}`).join('\r\n'));
}

const handleBlock: Handler = async (trimmed, ctx) => {
  if (!/^\/block\b/i.test(trimmed)) return false;
  const blocker = ctx.actionBlocker;
  if (blocker.blocked) {
    ctx.writeToTerm(`\x1b[33m[Already blocked: ${blocker.blockLabel}]\x1b[0m\r\n`); // yellow — intentionally different from echo
  } else {
    blocker.block({ key: 'manual', label: 'Manual', pattern: /^$/ });
    ctx.writeToTerm('\x1b[33m[BLOCKED — manual]\x1b[0m\r\n'); // yellow
  }
  return true;
};

const handleUnblock: Handler = async (trimmed, ctx) => {
  if (!/^\/unblock\b/i.test(trimmed)) return false;
  const arg = trimmed.slice('/unblock'.length).trim().toLowerCase();
  // An unknown argument must not fall through to a release: a typo of
  // "clear" would send the very queue the user meant to throw away
  if (arg && arg !== 'clear') {
    error(ctx, '[Unblock] Usage: /unblock (send queued) | /unblock clear (drop queued)');
    return true;
  }
  const blocker = ctx.actionBlocker;
  const waiting = blocker.queueLength;
  if (arg === 'clear') {
    blocker.reset();
    ctx.writeToTerm(
      // green — intentionally different from echo
      `\x1b[32m[UNBLOCKED — ${waiting} queued command(s) cleared, nothing sent]\x1b[0m\r\n`
    );
    ctx.runBackgroundChecks();
    return true;
  }
  const queued = blocker.forceUnblock();
  ctx.writeToTerm(
    // green — intentionally different from echo
    `\x1b[32m[UNBLOCKED — ${queued.length} queued command(s) released]\x1b[0m\r\n`
  );
  // Released like the automatic unblock's flush: a move typed during the
  // block used to go out untracked here, a room change the mapper never saw
  for (const cmd of queued) {
    await ctx.sendReleased(cmd);
  }
  ctx.runBackgroundChecks();
  return true;
};

/** "/movemode" goes to the next one, "/movemode lead" to that one */
const handleMovemode: Handler = async (trimmed, ctx) => {
  const m = /^\/movemode(?:\s+(.*))?$/i.exec(trimmed);
  if (!m) return false;
  const word = m[1]?.trim();
  if (!word) {
    ctx.cycleMovementMode();
    return true;
  }
  const mode = movementModeNamed(word);
  if (mode) ctx.setMovementMode(mode);
  else {
    if (!asksHow(word)) error(ctx, `/movemode: "${word}" is no way to move`);
    echo(ctx, `[Movement mode: ${movementModeLabel(ctx.movementMode())}]`);
    examples(ctx, [
      ['/movemode', 'Go to the next one'],
      ['/movemode walk', 'Just walk'],
      ['/movemode lead', 'Lead your party: "e" becomes "lead e"'],
      ['/movemode row', 'Row a boat'],
      ['/movemode sneak', 'Sneak'],
    ]);
  }
  return true;
};

const handleAutoinscribe: Handler = async (trimmed, ctx) => {
  if (!/^\/autoinscribe\b/i.test(trimmed)) return false;
  let args = autoArgs(trimmed, '/autoinscribe');
  const inscriber = ctx.autoInscriber;
  const last = ctx.autoLast.get('autoinscribe');
  const showExamples = () =>
    examples(ctx, [
      ['/autoinscribe yb 250', 'Inscribe yb at 250 and invoke it, over and over'],
      ['/autoinscribe yb 250 in spyder', 'The same, with the scrolls written in spyder'],
      ['/autoinscribe power 300', 'Change the power'],
      ['/autoinscribe language spyder', 'Change the language (none: magic, as usual)'],
      ['/autoinscribe aura violet', 'Wait for this aura before each scroll (off: do not)'],
      ['/autoinscribe aura max', 'The same, for the one you set with /maxaura'],
      ['/autoinscribe off', 'Stop'],
      ['/autoinscribe on', last ? `Start again: ${last}` : 'Start the last one again'],
    ]);

  if (isOff(args)) {
    inscriber.stop(echoFn(ctx));
    return true;
  }

  if (asksHow(args) || (isOn(args) && inscriber.active)) {
    const s = inscriber.getState();
    const aura = inscriber.auraWords;
    if (!s.active) {
      echo(ctx, `[Autoinscribe: OFF${aura ? `, waits for ${aura} before each scroll` : ''}]`);
    } else {
      const doing = {
        idle: '',
        'waiting-inscribe': s.waitingForAura
          ? `waiting for ${aura} to inscribe`
          : 'waiting for concentration to inscribe',
        inscribing: 'inscribing',
        'waiting-invoke': 'waiting for concentration to invoke',
        invoking: 'invoking',
      }[s.phase];
      const written = s.language ? ` in ${s.language}` : '';
      echo(ctx, `[Autoinscribe: ${s.spell} ${s.power}${written}, ${doing}, ${s.cycleCount} done]`);
    }
    showExamples();
    return true;
  }

  if (isOn(args)) {
    if (!last) {
      error(ctx, '[Autoinscribe] Nothing to start again yet. Say what to inscribe:');
      showExamples();
      return true;
    }
    args = last;
  }

  /** Changed while it is off: for the next "on" */
  const keep = (next: string) => {
    ctx.autoLast.set('autoinscribe', next);
    echo(ctx, `[Autoinscribe: OFF. "/autoinscribe on" starts ${next}]`);
  };
  const noneNamed = /^(none|off|clear|magic)$/i;

  const toLanguage = /^language(?:\s+(?:in\s+)?(.+))?$/i.exec(args);
  if (toLanguage) {
    if (!toLanguage[1]) {
      error(ctx, '[Autoinscribe] Which language? Like this: /autoinscribe language spyder');
      return true;
    }
    const language = noneNamed.test(toLanguage[1]) ? null : toLanguage[1].toLowerCase();
    if (inscriber.active) inscriber.setLanguage(language, echoFn(ctx));
    else if (last) keep(last.replace(/ in .*$/, '') + (language ? ` in ${language}` : ''));
    else error(ctx, '[Autoinscribe] Not running. Start it like this: /autoinscribe yb 250');
    return true;
  }

  const toAura = /^aura(?:\s+(.+))?$/i.exec(args);
  if (toAura) {
    const auraTarget = auraToWaitFor(ctx, 'Autoinscribe', toAura[1] ?? '');
    if (auraTarget === undefined) return true;
    // (Said first: with the aura there already, it goes on at once)
    const words = targetWords(auraTarget);
    echo(
      ctx,
      words
        ? `[Autoinscribe: waits for ${words} before each scroll]`
        : '[Autoinscribe: does not wait for an aura]'
    );
    inscriber.updateConfig({ auraTarget });
    return true;
  }

  // "yb 250 in spyder", as the game's own inscribe takes it
  const [, what, named] = /^(.*?)(?:\s+in\s+(\S.*))?$/i.exec(args)!;
  const language = named && !noneNamed.test(named) ? named.toLowerCase() : null;
  const written = language ? ` in ${language}` : '';
  const [spellArg, powerWord] = what.split(/\s+/);
  const power = powerOf(powerWord);
  if (power === null) {
    error(ctx, `[Autoinscribe] How much power? Like this: /autoinscribe ${spellArg} 250${written}`);
    return true;
  }
  if (spellArg.toLowerCase() === 'power') {
    if (inscriber.active) {
      inscriber.setPower(power, echoFn(ctx));
    } else if (last) {
      keep(last.replace(/^(\S+) \S+/, (_, spell) => `${spell} ${Math.max(power, 100)}`));
    } else {
      error(ctx, '[Autoinscribe] Not running. Start it like this: /autoinscribe yb 250');
    }
    return true;
  }
  ctx.autoLast.set('autoinscribe', `${spellArg} ${Math.max(power, 100)}${written}`);

  const spellLookup = getSpellByAbbr(spellArg) ?? findSpellFuzzy(spellArg);
  const displaySpell = spellLookup ? spellLookup.name : spellArg;

  inscriber.start(
    spellArg,
    displaySpell,
    Math.max(power, 100),
    async (cmd) => void (await ctx.sendCommand(cmd)),
    echoFn(ctx),
    (key, label) => {
      if (ctx.actionBlockingEnabled()) {
        ctx.actionBlocker.block({ key, label, pattern: /(?!)/ });
      }
    },
    () => ctx.actionBlockingEnabled() && ctx.actionBlocker.blocked,
    language
  );
  return true;
};

const handleAutocast: Handler = async (trimmed, ctx) => {
  if (!/^\/autocast\b/i.test(trimmed)) return false;
  let args = autoArgs(trimmed, '/autocast');
  const caster = ctx.autoCaster;
  const last = ctx.autoLast.get('autocast');
  const showExamples = () =>
    examples(ctx, [
      ['/autocast thh 150', 'Cast thh at 150, over and over'],
      ['/autocast thh 150 bat', 'The same, on the bat'],
      ['/autocast power 200', 'Change the power'],
      ['/autocast steps 10 5', 'Power goes up 10 when it is too hard, down 5 when too easy'],
      ['/autocast batch 4 3 1', 'Judge every 4 casts: 3 good ones is too easy, 1 too hard'],
      ['/autocast item tallow', 'What to carry when power alone is not hard enough'],
      ['/autocast container bin', 'Where that is kept (none: on the ground)'],
      ['/autocast weight 20', 'How much of it you carry now'],
      ['/autocast weight 10 5', 'Take 10 when it is too easy, put back 5 when too hard'],
      ['/autocast off', 'Stop'],
      ['/autocast on', last ? `Start again: ${last}` : 'Start the last one again'],
    ]);

  if (isOff(args)) {
    caster.stop(echoFn(ctx));
    return true;
  }

  // A setting: its name and what it becomes
  const [, name = '', value = ''] = /^(\S+)\s*(.*)$/.exec(args) ?? [];
  const setting = /^clear$/i.test(name) && /^container$/i.test(value) ? 'none' : name.toLowerCase();
  const numbers = value
    .split(/\s+/)
    .map((n) => (/^@?\d+$/.test(n) ? parseInt(n.replace('@', ''), 10) : NaN));
  const wrong = (...rows: [string, string][]) => {
    error(ctx, `[Autocast] That is not how "${name}" goes. Like this:`);
    examples(ctx, rows);
    return true;
  };

  if (setting === 'steps' || (setting === 'power' && numbers.length > 1)) {
    const [up, down] = numbers;
    if (numbers.length !== 2 || !(up >= 1) || !(down >= 1)) {
      return wrong(['/autocast steps 10 5', 'Up 10 when it is too hard, down 5 when too easy']);
    }
    caster.setAdjust(up, down, echoFn(ctx));
    return true;
  }

  if (setting === 'power') {
    const power = numbers[0];
    if (!(power >= 1)) return wrong(['/autocast power 200', 'Change the power']);
    if (caster.active) {
      caster.setPower(power, echoFn(ctx));
    } else if (last) {
      const next = last.replace(/^(\S+) \S+/, (_, spell) => `${spell} ${power}`);
      ctx.autoLast.set('autocast', next);
      echo(ctx, `[Autocast: OFF. "/autocast on" starts ${next}]`);
    } else {
      error(ctx, '[Autocast] Not running. Start it like this: /autocast thh 150');
    }
    return true;
  }

  if (setting === 'weight') {
    const [first, second] = numbers;
    if (numbers.length === 1 && first >= 0) caster.setCarriedWeight(first, echoFn(ctx));
    else if (numbers.length === 2 && first >= 1 && second >= 1)
      caster.setWeightAdjust(first, second, echoFn(ctx));
    else
      return wrong(
        ['/autocast weight 20', 'You carry 20 now'],
        ['/autocast weight 10 5', 'Take 10 when it is too easy, put back 5 when too hard']
      );
    return true;
  }

  if (setting === 'batch') {
    const [size, harder, easier] = numbers;
    if (numbers.length !== 3 || !isValidBatchRule(size, harder, easier)) {
      return wrong(
        ['/autocast batch 4 3 1', 'Every 4 casts: 3 or more good ones make it harder,'],
        ['', '1 or fewer make it easier. The usual rule'],
        ['/autocast batch 1 1 0', 'After every cast']
      );
    }
    caster.setBatch(size, harder, easier, echoFn(ctx));
    return true;
  }

  if (setting === 'item') {
    if (!value) return wrong(['/autocast item tallow', 'What to carry']);
    caster.setWeightItem(value, echoFn(ctx));
    return true;
  }

  if (setting === 'container' || setting === 'none') {
    if (!value) return wrong(['/autocast container bin', 'Where it is kept (none: the ground)']);
    const none = setting === 'none' || /^(none|null|clear|off)$/i.test(value);
    caster.setWeightContainer(none ? null : value, echoFn(ctx));
    return true;
  }

  if (asksHow(args) || (isOn(args) && caster.active)) {
    const s = caster.getState();
    const rule = `  Judging: ${describeBatchRule(s.batchSize, s.harderAt, s.easierAt)}`;
    const powerSteps = `  Power adjust: -${s.adjustDown} when harder / +${s.adjustUp} when easier`;
    const weightSteps = `  Weight adjust: take ${s.weightAdjustUp} when harder, put ${s.weightAdjustDown} when easier`;
    if (!s.active) {
      echo(ctx, '[Autocast: OFF]');
      echo(ctx, rule);
      echo(ctx, powerSteps);
      if (s.weightItem) {
        const loc = s.weightContainer ? ` from ${s.weightContainer}` : '';
        echo(ctx, `  Weight item:  ${s.weightItem}${loc}`);
        echo(ctx, weightSteps);
      } else {
        echo(ctx, '  Weight: not configured');
      }
    } else {
      const argsStr = s.args ? ` ${s.args}` : '';
      echo(ctx, `[Autocast: ${s.spell} @${s.power}${argsStr}]`);
      echo(
        ctx,
        `  Phase: ${s.phase} | Cycles: ${s.cycleCount} | Success: ${s.successCount} | Fail: ${s.failCount}`
      );
      echo(ctx, rule);
      if (s.batchSize > 1) {
        echo(
          ctx,
          `  This batch: ${s.batchCasts} of ${s.batchSize} cast, ${s.batchSuccesses} succeeded`
        );
      }
      echo(ctx, powerSteps);
      if (s.weightMode) {
        echo(ctx, `  WEIGHT MODE: carrying ${s.carriedWeight} ${s.weightItem}`);
      }
      if (s.weightItem) {
        const loc = s.weightContainer ? ` from ${s.weightContainer}` : '';
        echo(ctx, `  Weight item:  ${s.weightItem}${loc}`);
        echo(ctx, weightSteps);
      }
    }
    showExamples();
    return true;
  }

  if (isOn(args)) {
    if (!last) {
      error(ctx, '[Autocast] Nothing to start again yet. Say what to cast, like this:');
      echo(ctx, '  /autocast thh 150');
      return true;
    }
    args = last;
  }

  const [spellArg, powerWord, ...rest] = args.split(/\s+/);
  const powerArg = powerOf(powerWord);
  if (powerArg === null) {
    error(ctx, `[Autocast] How much power? Like this: /autocast ${spellArg} 150`);
    return true;
  }
  const extraArgs = rest.join(' ') || null;
  ctx.autoLast.set('autocast', [spellArg, powerArg, ...rest].join(' '));

  const spellLookup = getSpellByAbbr(spellArg) ?? findSpellFuzzy(spellArg);
  const displaySpell = spellLookup ? spellLookup.name : spellArg;

  const sendViaRef = await ctx.sendCommandViaRef();
  caster.start(
    spellArg,
    powerArg,
    extraArgs,
    async (cmd) => void (await ctx.sendCommand(cmd)),
    (msg) => echo(ctx, msg.replace(spellArg, displaySpell)),
    (key, label) => {
      if (ctx.actionBlockingEnabled()) {
        ctx.actionBlocker.block({ key, label, pattern: /(?!)/ });
      }
    },
    async (cmd) => await sendViaRef(cmd),
    // Something other than autocast's own cast holding the blocker (a spell
    // a trigger cast): the next cast waits for it
    () => {
      const b = ctx.actionBlocker;
      if (!ctx.actionBlockingEnabled() || !b.blocked) return null;
      return b.blockLabel === AUTOCAST_BLOCK_LABEL ? null : (b.blockLabel ?? 'another action');
    }
  );
  return true;
};

const handleAutoconc: Handler = async (trimmed, ctx) => {
  if (!/^\/autoconc\b/i.test(trimmed)) return false;
  const args = trimmed.slice(9).trim();
  const argsLower = args.toLowerCase();
  const conc = ctx.autoConc;

  const start = () =>
    conc.start(
      conc.action!,
      async (cmd) => void (await ctx.sendCommand(cmd)),
      async (action) => await ctx.expandAndExecute(action),
      echoFn(ctx)
    );

  if (isOff(args)) {
    conc.stop(echoFn(ctx));
    return true;
  }

  // (A "help" or "set" in front may be the game's own command here)
  if (!args || argsLower === 'status' || (isOn(args) && conc.active)) {
    const s = conc.getState();
    if (!s.active) {
      echo(ctx, `[Autoconc: OFF${s.action ? ` | Action: ${s.action}` : ''}]`);
    } else {
      echo(ctx, `[Autoconc: ${s.action}, done ${s.cycleCount} times]`);
    }
    examples(ctx, [
      ['/autoconc ambush ! bat;;hide', 'Do that each time your concentration is full'],
      ['/autoconc off', 'Stop'],
      ['/autoconc on', s.action ? `Start again: ${s.action}` : 'Start the last one again'],
    ]);
    return true;
  }

  if (isOn(args)) {
    if (!conc.action && ctx.appSettings.autoConcAction) {
      conc.setAction(ctx.appSettings.autoConcAction);
    }
    if (conc.action) start();
    else
      error(
        ctx,
        '[Autoconc] Nothing to start again yet. Say what to do: /autoconc ambush ! bat;;hide'
      );
    return true;
  }

  conc.setAction(args);
  ctx.appSettings.updateAutoConcAction(args);
  if (conc.active) echo(ctx, `[Autoconc: from now on "${args}"]`);
  else start();
  return true;
};

const handleAutostudy: Handler = async (trimmed, ctx) => {
  if (!/^\/autostudy\b/i.test(trimmed)) return false;
  let args = autoArgs(trimmed, '/autostudy');
  const study = ctx.autoStudy;
  const last = ctx.autoLast.get('autostudy');
  const showExamples = () =>
    examples(ctx, [
      ['/autostudy dpd', 'Study dpd in the book you hold, over and over'],
      ['/autostudy dpd 5', 'The same, waiting 5 seconds between studies'],
      ['/autostudy dpd 0 20', 'Without a wait, and stop after 20 studies'],
      ['/autostudy delay 5', 'Change the wait'],
      ['/autostudy off', 'Stop (the study under way still finishes)'],
      ['/autostudy on', last ? `Start again: ${last}` : 'Start the last one again'],
    ]);
  const usage = () => {
    error(ctx, '[Autostudy] That does not work. Like this:');
    showExamples();
  };

  if (isOff(args)) {
    study.stop(echoFn(ctx));
    return true;
  }

  if (asksHow(args) || (isOn(args) && study.active)) {
    const s = study.getState();
    if (!s.active) {
      echo(ctx, '[Autostudy: OFF]');
    } else {
      const n =
        s.times > 0
          ? `${s.cycleCount} of ${s.times} studies`
          : `${formatStudies(s.cycleCount)} so far`;
      const wait = s.delaySeconds > 0 ? `, ${formatDelay(s.delaySeconds)} between studies` : '';
      echo(ctx, `[Autostudy: ${s.label}, ${n}${wait}]`);
    }
    showExamples();
    return true;
  }

  if (isOn(args)) {
    if (!last) {
      error(ctx, '[Autostudy] Nothing to start again yet. Say what to study: /autostudy dpd');
      return true;
    }
    args = last;
  }

  // "5", "5s", "1.5": seconds
  const parseSeconds = (word: string): number | null => {
    const m = /^(\d+(?:\.\d+)?)s?$/i.exec(word);
    return m ? parseFloat(m[1]) : null;
  };

  /** As it would be typed */
  const studied = (what: string, seconds: number, count: string | undefined) =>
    [what, ...(seconds || count ? [seconds] : []), ...(count ? [count] : [])].join(' ');

  const words = args.split(/\s+/);
  if (words[0].toLowerCase() === 'delay') {
    const seconds = words.length === 2 ? parseSeconds(words[1]) : null;
    if (seconds === null) {
      usage();
    } else if (!study.active && !last) {
      error(ctx, `[Autostudy] Not running. Start it like this: /autostudy dpd ${words[1]}`);
    } else {
      const [, what, , count] = /^(.*?)(?: (\d\S*))?(?: (\d+))?$/.exec(last ?? '')!;
      const next = studied(what, seconds, count);
      if (what) ctx.autoLast.set('autostudy', next);
      if (study.active) study.setDelay(seconds, echoFn(ctx));
      else echo(ctx, `[Autostudy: OFF. "/autostudy on" starts ${next}]`);
    }
    return true;
  }

  // Numbers after the spell: the wait between studies, then how many studies
  const isNumber = (word: string | undefined) => !!word && parseSeconds(word) !== null;
  let numbers = 0;
  while (numbers < 2 && words.length - numbers > 1 && isNumber(words[words.length - 1 - numbers]))
    numbers++;
  const [wait, times] = words.slice(words.length - numbers);
  if (times !== undefined && !/^[1-9]\d*$/.test(times)) {
    usage();
    return true;
  }
  const delaySeconds = wait === undefined ? 0 : parseSeconds(wait)!;
  const studyArgs = words.slice(0, words.length - numbers).join(' ');

  const spellArg = words[0];
  const spellLookup = getSpellByAbbr(spellArg) ?? findSpellFuzzy(spellArg);
  const label = spellLookup ? spellLookup.name : studyArgs;

  ctx.autoLast.set('autostudy', studied(studyArgs, delaySeconds, times));

  // Through the blocker like a typed command: it holds what you type while
  // a study is under way, and the session log records each study
  const sendViaRef = await ctx.sendCommandViaRef();
  study.start(
    studyArgs,
    label,
    delaySeconds,
    async (cmd) => await sendViaRef(cmd),
    echoFn(ctx),
    () => {
      const b = ctx.actionBlocker;
      if (!ctx.actionBlockingEnabled() || !b.blocked) return null;
      return b.blockLabel ?? 'another action';
    },
    Number(times ?? 0)
  );
  return true;
};

const handleAutorefresh: Handler = async (trimmed, ctx) => {
  if (!/^\/autorefresh\b/i.test(trimmed)) return false;
  const args = autoArgs(trimmed, '/autorefresh');
  const argsLower = args.toLowerCase();
  const refresh = ctx.autoRefresh;
  const showExamples = () =>
    examples(ctx, [
      [
        '/autorefresh add jane',
        `Refresh Jane at full concentration (up to ${MAX_REFRESH_TARGETS} people)`,
      ],
      ['/autorefresh add jane 200', 'The same, with a power just for Jane'],
      ['/autorefresh remove jane', 'No longer Jane'],
      ['/autorefresh clear', 'Nobody'],
      ['/autorefresh power 300', 'The power for all others'],
      ['/autorefresh on', 'Start'],
      ['/autorefresh off', 'Stop'],
    ]);

  if (isOff(args)) {
    refresh.stop(echoFn(ctx));
    return true;
  }

  if (isOn(args) && !refresh.getState().active) {
    if (refresh.getState().targets.length === 0) {
      error(ctx, '[Autorefresh] Nobody to refresh yet. Add someone: /autorefresh add jane');
    } else {
      const sendViaRef = await ctx.sendCommandViaRef();
      refresh.start(async (cmd) => await sendViaRef(cmd), echoFn(ctx));
    }
    return true;
  }

  if (asksHow(args) || isOn(args)) {
    const s = refresh.getState();
    const list = s.targets.map((t) => `${t.name} ${t.power ?? s.power}`).join(', ') || 'none';
    echo(ctx, `[Autorefresh: ${s.active ? 'ON' : 'OFF'}]`);
    echo(ctx, `  Targets: ${list}`);
    echo(ctx, `  Power:   ${s.power}`);
    if (s.active) {
      const doing = s.currentTarget ? `casting on ${s.currentTarget}` : 'waiting for full conc';
      echo(ctx, `  Now:     ${doing} | Rounds: ${s.cycleCount}`);
    }
    showExamples();
    return true;
  }

  if (argsLower === 'clear') {
    refresh.clearTargets(echoFn(ctx));
    return true;
  }

  const parts = args.split(/\s+/);
  const verb = parts[0]?.toLowerCase();

  if (verb === 'add' && parts[1]) {
    let power: number | null = null;
    if (parts[2]) {
      power = powerOf(parts[2]);
      if (power === null) {
        error(ctx, `[Autorefresh] The power is a number: /autorefresh add ${parts[1]} 200`);
        return true;
      }
    }
    refresh.addTarget(parts[1], power, echoFn(ctx));
    return true;
  }

  if ((verb === 'remove' || verb === 'rm') && parts[1]) {
    refresh.removeTarget(parts[1], echoFn(ctx));
    return true;
  }

  if (verb === 'power' && parts[1]) {
    const power = powerOf(parts[1]);
    if (power === null) {
      error(ctx, '[Autorefresh] The power is a number: /autorefresh power 300');
    } else {
      refresh.setPower(power, echoFn(ctx));
    }
    return true;
  }

  error(ctx, '[Autorefresh] That does not work. Like this:');
  showExamples();
  return true;
};

/** Words that mean "switch this setting back off" */
const CLEARING_WORDS = ['off', 'none', 'clear', 'any', 'no'];
const isClearingWord = (value: string) => !value || CLEARING_WORDS.includes(value.toLowerCase());

/** Aura levels as a few wrapped lines, for the "not an aura level" error. */
function describeAuraLevels(): string[] {
  const names = AURA_LEVELS.filter((l) => l.key !== 'none').map((l) => l.descriptor);
  const lines: string[] = [];
  for (let i = 0; i < names.length; i += 4) lines.push(names.slice(i, i + 4).join(', '));
  return lines;
}

/**
 * What "aura <value>" of an /auto command names: a level's key, MAX, or null for
 * none. Undefined when it is no aura, which the player has been told.
 */
function auraToWaitFor(ctx: BuiltinContext, tag: string, value: string): string | null | undefined {
  if (value && isClearingWord(value)) return null;
  if (value.toLowerCase() === MAX) {
    if (maxAura.level) return MAX;
    error(ctx, `[${tag}] Say first which aura that is. Like this: /maxaura violet`);
    return undefined;
  }
  const level = findAuraLevel(value);
  if (level && level.key !== 'none') return level.key;
  const which = value ? `"${value}" is not an aura level.` : 'Which aura?';
  error(ctx, `[${tag}] ${which} Pick one of:`);
  for (const line of describeAuraLevels()) echo(ctx, `  ${line}`);
  return undefined;
}

/** Your aura when it is full, for the /auto commands that wait for it */
const handleMaxaura: Handler = async (trimmed, ctx) => {
  const m = /^\/maxaura(?:\s+(.*))?$/i.exec(trimmed);
  if (!m) return false;
  const value = m[1]?.trim() ?? '';
  const waiting = [
    ['/autoinscribe', ctx.autoInscriber],
    ['/autopowercast', ctx.autoPowercast],
    ['/autochannel', ctx.autoChannel],
  ] as const;
  const following = () =>
    waiting.filter(([, engine]) => engine.getState().auraTarget === MAX).map(([name]) => name);
  const showWho = () => {
    const names = following();
    if (names.length) echo(ctx, `  Waiting for it: ${names.join(', ')}`);
  };

  if (asksHow(value)) {
    const level = maxAura.level;
    echo(ctx, `[Max aura: ${level ? level.label.toLowerCase() : 'not set'}]`);
    if (level) showWho();
    examples(ctx, [
      ['/maxaura violet', 'Say which aura you have when it is full'],
      ['/maxaura off', 'Forget it'],
      ['/autoinscribe aura max', 'Wait for it before each scroll'],
      ['/autopowercast aura max', 'Wait for it before each round of channels'],
      ['/autochannel aura max', 'Wait for it before each channel'],
    ]);
    return true;
  }
  if (isClearingWord(value)) {
    const names = following();
    maxAura.set(null);
    for (const [, engine] of waiting)
      if (engine.getState().auraTarget === MAX) engine.updateConfig({ auraTarget: null });
    const rest = names.length ? `, and ${names.join(', ')} no longer waits for an aura` : '';
    echo(ctx, `[Max aura: not set${rest}]`);
    return true;
  }
  const level = findAuraLevel(value);
  if (!level || level.key === 'none') {
    error(ctx, `[Max aura] "${value}" is not an aura level. Pick one of:`);
    for (const line of describeAuraLevels()) echo(ctx, `  ${line}`);
    return true;
  }
  maxAura.set(level);
  // One that waited for this very aura follows it from now on
  for (const [, engine] of waiting)
    if (engine.getState().auraTarget === level.key) engine.updateConfig({ auraTarget: MAX });
  echo(ctx, `[Max aura: ${level.label.toLowerCase()}]`);
  showWho();
  for (const [, engine] of waiting) engine.vitalsChanged();
  return true;
};

const handleAutopowercast: Handler = async (trimmed, ctx) => {
  if (!/^\/autopowercast\b/i.test(trimmed)) return false;
  const args = autoArgs(trimmed, '/autopowercast');
  const pc = ctx.autoPowercast;
  const showExamples = () =>
    examples(ctx, [
      ['/autopowercast item orb', 'The focus to charge and discharge'],
      ['/autopowercast container pack', 'Where it stays between discharges (off: in your hand)'],
      ['/autopowercast channels 5', 'Channels to store before each powercast'],
      ['/autopowercast power 100', 'Power of each channel'],
      ['/autopowercast delay 3', 'Seconds between channels'],
      ['/autopowercast modifier -5', 'Passed on to /powercast'],
      [
        '/autopowercast aura intense violet',
        'Wait for this aura too (max: the one of /maxaura, off: do not)',
      ],
      ['/autopowercast student jane', 'Stop teaching to powercast, then teach again (off: nobody)'],
      ['/autopowercast on', 'Start'],
      ['/autopowercast pause', 'Hold on, keeping what is stored'],
      ['/autopowercast resume', 'Go on, once concentration and aura are back'],
      ['/autopowercast off', 'Stop'],
    ]);

  if (isOff(args)) {
    pc.stop(echoFn(ctx));
    return true;
  }

  if (/^pause$/i.test(args)) {
    pc.pause(echoFn(ctx));
    return true;
  }
  if (/^(resume|continue)$/i.test(args) || (isOn(args) && pc.getState().paused)) {
    pc.resume(echoFn(ctx));
    return true;
  }

  if (isOn(args) && !pc.getState().active) {
    if (ctx.autoChannel.getState().active) {
      error(ctx, '[Autopowercast] Autochannel is using your aura. Stop it first: /autochannel off');
    } else if (!pc.getConfig().item) {
      error(ctx, '[Autopowercast] No focus yet. Say what to charge: /autopowercast item orb');
    } else if (!ctx.skillData().skills['spell casting']?.count) {
      error(
        ctx,
        '[Autopowercast] No spell casting data tracked. Improve spell casting first so DartForge can track it.'
      );
    } else {
      const sendViaRef = await ctx.sendCommandViaRef();
      pc.start(
        async (cmd) => await sendViaRef(cmd),
        async (action) => await ctx.expandAndExecute(action),
        echoFn(ctx),
        () => ctx.vitals()
      );
    }
    return true;
  }

  if (asksHow(args) || isOn(args)) {
    const s = pc.getState();
    const aura = targetWords(s.auraTarget);
    echo(ctx, `[Autopowercast: ${s.active ? 'ON' : 'OFF'}]`);
    echo(ctx, `  Item:      ${s.item || '(not set)'}`);
    echo(ctx, `  Container: ${s.container || '(none, you keep it in hand)'}`);
    echo(ctx, `  Channels:  ${s.channelCount} x ${s.channelPower} power, ${s.delaySec}s apart`);
    echo(ctx, `  Modifier:  /powercast ${formatModifier(s.modifier)}`);
    echo(ctx, `  Waits for: full concentration${aura ? ` and ${aura}` : ''}`);
    echo(ctx, `  Student:   ${s.student || '(none)'}`);
    if (s.active) {
      let doing: string;
      if (s.phase === 'waiting' && s.waitingFor === 'resume') {
        doing = `out of aura, ${s.channelsDone}/${s.channelCount} channels stored`;
      } else if (s.phase === 'waiting') {
        doing = `waiting to ${{ cast: 'powercast', discharge: 'discharge', continue: 'go on' }[s.waitingFor as string] ?? 'channel'}`;
      } else if (s.phase === 'casting') {
        doing = 'powercasting';
      } else {
        doing = `channel ${s.channelsDone}/${s.channelCount}`;
      }
      if (s.paused) doing = `PAUSED, ${doing}`;
      echo(ctx, `  Now:       ${doing} | Powercasts: ${s.cycleCount}`);
    }
    showExamples();
    return true;
  }

  {
    const space = args.indexOf(' ');
    const key = (space === -1 ? args : args.slice(0, space)).toLowerCase();
    const value = space === -1 ? '' : args.slice(space + 1).trim();
    const n = parseInt(value, 10);

    if (key === 'item' && value) {
      pc.updateConfig({ item: value });
      echo(ctx, `[Autopowercast: focus item set to "${value}"]`);
      return true;
    }
    if (key === 'container') {
      if (isClearingWord(value)) {
        pc.updateConfig({ container: '' });
        echo(ctx, '[Autopowercast: container cleared, keep the focus in hand yourself]');
      } else {
        pc.updateConfig({ container: value });
        echo(ctx, `[Autopowercast: focus stays in "${value}", taken out only to discharge]`);
      }
      return true;
    }
    if (key === 'aura') {
      const auraTarget = auraToWaitFor(ctx, 'Autopowercast', value || 'off');
      if (auraTarget === undefined) return true;
      pc.updateConfig({ auraTarget });
      const words = targetWords(auraTarget);
      echo(
        ctx,
        words
          ? `[Autopowercast: waits for ${words} before channelling]`
          : '[Autopowercast: aura check off, only concentration is waited for]'
      );
      return true;
    }
    if (key === 'student') {
      if (isClearingWord(value)) {
        pc.updateConfig({ student: '' });
        echo(ctx, '[Autopowercast: no student, your teaching is left alone]');
      } else {
        pc.updateConfig({ student: value });
        echo(
          ctx,
          `[Autopowercast: stops teaching before each powercast, then teaches ${value} again]`
        );
      }
      return true;
    }
    if (key === 'modifier' && !isNaN(n)) {
      pc.updateConfig({ modifier: n });
      echo(ctx, `[Autopowercast: will /powercast ${formatModifier(n)}]`);
      return true;
    }
    if (key === 'delay' && n >= 0) {
      pc.updateConfig({ delaySec: n });
      echo(ctx, `[Autopowercast: ${n}s between channels]`);
      return true;
    }
    if (key === 'power' && n >= 1) {
      pc.updateConfig({ channelPower: n });
      echo(ctx, `[Autopowercast: channelling ${n} power each time]`);
      return true;
    }
    if (key === 'channels' && n >= 1) {
      pc.updateConfig({ channelCount: n });
      echo(ctx, `[Autopowercast: ${n} channels before each powercast]`);
      return true;
    }
  }

  error(ctx, '[Autopowercast] That does not work. Like this:');
  showExamples();
  return true;
};

const handleAutochannel: Handler = async (trimmed, ctx) => {
  if (!/^\/autochannel\b/i.test(trimmed)) return false;
  const args = autoArgs(trimmed, '/autochannel');
  const ch = ctx.autoChannel;
  const showExamples = () =>
    examples(ctx, [
      ['/autochannel pearl', 'Store aura in it until you stop'],
      ['/autochannel pearl 5', 'Until it holds enough for 5 powercasts'],
      ['/autochannel power 17', 'Percent of your aura with each channel'],
      ['/autochannel delay 30', 'Seconds between channels'],
      [
        '/autochannel aura dim violet',
        'Wait for this aura before each one (max: the one of /maxaura, off: do not)',
      ],
      ['/autochannel casts 5', 'Stop at this many powercasts (off: go on)'],
      ['/autochannel stored 2.5', 'It holds this many scints: correct the count (0: empty)'],
      ['/autochannel on', 'Start again'],
      ['/autochannel off', 'Stop'],
    ]);
  const start = async () => {
    if (ctx.autoPowercast.getState().active) {
      error(
        ctx,
        '[Autochannel] Autopowercast is using your aura. Stop it first: /autopowercast off'
      );
    } else if (!ch.getState().item) {
      error(ctx, '[Autochannel] No focus yet. Say what to fill: /autochannel pearl');
    } else {
      const send = await ctx.sendCommandViaRef();
      ch.start(async (cmd) => await send(cmd), echoFn(ctx));
    }
    return true;
  };
  const holds = () => sayStored(ch.getState().stored, ch.castCost());

  if (isOff(args)) {
    ch.stop(echoFn(ctx));
    return true;
  }
  if (isOn(args) && !ch.getState().active) return start();
  if (asksHow(args) || isOn(args)) {
    const s = ch.getState();
    echo(ctx, `[Autochannel: ${s.active ? 'ON' : 'OFF'}]`);
    echo(ctx, `  Item:      ${s.item || '(not set)'}`);
    echo(ctx, `  Holds:     ${holds()}`);
    echo(ctx, `  Channels:  ${s.power}% of your aura every ${s.delaySec}s`);
    echo(ctx, `  Waits for: ${targetWords(s.auraTarget) ?? 'nothing'}`);
    echo(ctx, `  Stops at:  ${s.goal ? `${s.goal} powercasts` : '(only when you stop it)'}`);
    const pace = channelPace(s, ch.castCost());
    if (pace) echo(ctx, `  Pace:      ${pace}`);
    showExamples();
    return true;
  }

  const setting = /^(item|power|delay|aura|casts|stored)\b\s*(.*)$/i.exec(args);
  if (setting) {
    const key = setting[1].toLowerCase();
    const value = setting[2].trim();
    const n = /^\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
    const done = (patch: Parameters<AutoChannel['updateConfig']>[0], said: () => string) => {
      ch.updateConfig(patch);
      echo(ctx, `[Autochannel: ${said()}]`);
      return true;
    };
    if (key === 'item' && value) return done({ item: value }, () => `fills ${value}, ${holds()}`);
    if (key === 'power' && Number.isInteger(n) && n >= 1 && n <= 100)
      return done({ power: n }, () => `${n}% of your aura with each channel`);
    if (key === 'delay' && n >= 0) return done({ delaySec: n }, () => `${n}s between channels`);
    if (key === 'stored' && n >= 0)
      return done({ stored: n * SCINT }, () => `${ch.getState().item || 'focus'}: ${holds()}`);
    if (key === 'casts' && value && (isClearingWord(value) || n === 0))
      return done({ goal: 0 }, () => 'goes on until you stop it');
    if (key === 'casts' && n > 0) return done({ goal: n }, () => `stops at ${n} powercasts`);
    if (key === 'aura' && value) {
      const auraTarget = auraToWaitFor(ctx, 'Autochannel', value);
      if (auraTarget === undefined) return true;
      const words = targetWords(auraTarget);
      return done({ auraTarget }, () =>
        words ? `waits for ${words} before each channel` : 'does not wait for an aura'
      );
    }
  } else {
    // "pearl", "pearl 5" or just "5"
    const what = /^(\D*?)\s*(\d+)?$/.exec(args);
    if (what && (what[1] || Number(what[2]) > 0)) {
      ch.updateConfig({ ...(what[1] && { item: what[1] }), goal: Number(what[2] ?? 0) });
      return start();
    }
  }

  error(ctx, '[Autochannel] That does not work. Like this:');
  showExamples();
  return true;
};

const VALID_ANNOUNCE_MODES = ['on', 'off', 'brief', 'verbose'] as const;
const isValidAnnounceMode = (s: string): s is AnnounceMode =>
  (VALID_ANNOUNCE_MODES as readonly string[]).includes(s);

const handleAnnounce: Handler = async (trimmed, ctx) => {
  if (!/^\/announce\b/i.test(trimmed)) return false;
  const args = trimmed.slice(9).trim().toLowerCase();

  if (!args || args === 'status') {
    echo(
      ctx,
      `[Announce: ${ctx.appSettings.announceMode} | Pets: ${ctx.appSettings.announcePetMode}]`
    );
    return true;
  }

  if (args.startsWith('pet ')) {
    const petArg = args.slice(4).trim();
    if (isValidAnnounceMode(petArg)) {
      ctx.appSettings.updateAnnouncePetMode(petArg);
      echo(ctx, `[Announce pets: ${petArg}]`);
    } else {
      error(ctx, '[Announce] Usage: /announce pet on|off|brief|verbose');
    }
    return true;
  }

  if (isValidAnnounceMode(args)) {
    ctx.appSettings.updateAnnounceMode(args);
    echo(ctx, `[Announce: ${args}]`);
    return true;
  }

  error(
    ctx,
    '[Announce] Usage: /announce on|off|brief|verbose | /announce pet on|off|brief|verbose | /announce status'
  );
  return true;
};

const handleConvert: Handler = async (trimmed, ctx) => {
  if (!/^\/convert\b/i.test(trimmed)) return false;
  const parsed = parseConvertCommand(trimmed);
  if (typeof parsed === 'string') {
    error(ctx, `[Convert] ${parsed}`);
  } else {
    ctx.writeToTerm(`${formatMultiConversion(parsed)}\r\n`);
  }
  return true;
};

const handleVar: Handler = async (trimmed, ctx) => {
  if (!/^\/var\b/i.test(trimmed)) return false;
  const varInput = trimmed.slice(4).trim();
  if (!varInput) {
    const vars = ctx.mergedVariables().filter((v) => v.enabled);
    if (vars.length === 0) {
      echo(ctx, 'No variables set.');
    } else {
      echo(ctx, '--- Variables ---');
      for (const v of vars) {
        echo(ctx, `  $${v.name} = ${v.value}`);
      }
    }
  } else if (varInput.startsWith('-d ')) {
    const name = varInput.slice(3).trim();
    if (ctx.deleteVariableByName(name)) {
      echo(ctx, `Deleted variable $${name}`);
    } else {
      error(ctx, `[Var] Variable "$${name}" not found.`);
    }
  } else {
    let scope: 'character' | 'global' = 'character';
    let rest = varInput;
    if (rest.startsWith('-g ')) {
      scope = 'global';
      rest = rest.slice(3).trim();
    }
    const spaceIdx = rest.indexOf(' ');
    if (spaceIdx === -1) {
      const query = rest;
      let re: RegExp;
      try {
        re = new RegExp(query, 'i');
      } catch {
        re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      }
      const matches = ctx.mergedVariables().filter((v) => v.enabled && re.test(v.name));
      if (matches.length === 0) {
        echo(ctx, `No variables matching "${query}".`);
      } else {
        echo(ctx, `--- Variables matching "${query}" ---`);
        for (const v of matches) {
          echo(ctx, `  $${v.name} = ${v.value}`);
        }
      }
    } else {
      const name = rest.slice(0, spaceIdx);
      const value = rest.slice(spaceIdx + 1);
      ctx.setVar(name, value, scope);
      echo(ctx, `$${name} = ${value} (${scope})`);
    }
  }
  return true;
};

const handleApt: Handler = async (trimmed, ctx) => {
  if (!/^\/apt\b/i.test(trimmed)) return false;
  const arg = trimmed.slice(4).trim();
  if (!arg) {
    error(ctx, '[Apt] Usage: /apt <abbreviation or name>');
    return true;
  }
  const resolved = findSkill(arg, ctx, 'Apt', 'spell') ?? arg;
  echo(ctx, `[Aptitude: ${resolved}]`);
  await ctx.sendCommand(`show aptitude:${resolved}`);
  return true;
};

/** The skill or spell `arg` means (skillLookup.ts); says so when it could be several */
function findSkill(
  arg: string,
  ctx: BuiltinContext,
  tag: string,
  first: 'skill' | 'spell'
): string | null {
  const { name, several } = lookUpSkill(arg, Object.keys(ctx.skillData().skills), first);
  if (several.length > 0) {
    const more = several.length > 8 ? `, and ${several.length - 8} more` : '';
    echo(ctx, `[${tag}: "${arg}" could be ${several.slice(0, 8).join(', ')}${more}]`);
  }
  return name;
}

const handleSkill: Handler = async (trimmed, ctx) => {
  if (!/^\/skill\b/i.test(trimmed)) return false;
  const { text: arg, order, many } = splitSkillArg(trimmed.slice(6));
  const send = (what: string) =>
    ctx.sendCommand(['show skills', what, order].filter(Boolean).join(' '));
  if (many) {
    await send(arg);
    return true;
  }
  if (!arg) {
    error(ctx, '[Skill] Usage: /skill <abbreviation or name> [<>]');
    return true;
  }
  const found = findSkill(arg, ctx, 'Skill', 'skill');
  const resolved = found ?? arg;
  if (found) {
    const rec = ctx.skillData().skills[resolved];
    if (rec) {
      const tier = getTierForCount(rec.count);
      const toNext = getImprovesToNextTier(rec.count);
      const nextStr = toNext > 0 ? ` | next: ${toNext}` : '';
      echo(ctx, `[Skill: ${resolved} | count: ${rec.count} | level: ${tier.name}${nextStr}]`);
    } else {
      echo(ctx, `[Skill: ${resolved} | no data tracked]`);
    }
  } else {
    echo(ctx, '[Skill: unknown]');
  }
  await send(resolved);
  return true;
};

function fmtDur(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  return `${m}m ${sec}s`;
}

function statusIcon(st: string): string {
  return st === 'running'
    ? '\x1b[32m●\x1b[36m'
    : st === 'paused'
      ? '\x1b[33m❚❚\x1b[36m'
      : '\x1b[90m■\x1b[36m';
}

const handleCounter: Handler = async (trimmed, ctx) => {
  if (!/^\/counter\b/i.test(trimmed)) return false;
  const args = trimmed.slice(8).trim();
  const argsLower = args.toLowerCase();
  const ic = ctx.improveCounters();
  const cv = ctx.counterValue();
  const { counters: all, activeCounterId } = ic.newest();
  const {
    getElapsedMs,
    getPerMinuteRate,
    getPerPeriodRate,
    getPerHourRate,
    getSkillsSorted,
    periodLengthMinutes,
  } = ic;

  // (An archived one would run where nobody sees it)
  const counters = all.filter((c) => !c.archived);

  /** Find the active counter or show an error. */
  const requireActive = (): ImproveCounter | null => {
    const ac = counters.find((c) => c.id === activeCounterId);
    if (!ac) error(ctx, '[Counter] No active counter.');
    return ac ?? null;
  };

  if (argsLower === 'list') {
    if (counters.length === 0) {
      error(ctx, '[Counter] No counters created.');
    } else {
      let out = '\x1b[36m[Counters]\r\n';
      for (const c of counters) {
        const active = c.id === activeCounterId ? ' \x1b[33m*\x1b[36m' : '';
        out += `  ${statusIcon(c.status)} ${c.name}${active}  ${c.status}  ${c.totalImps} imps  ${fmtDur(getElapsedMs(c))}\r\n`;
      }
      ctx.writeToTerm(`${out}\x1b[0m`);
    }
    return true;
  }

  if (argsLower === 'status') {
    const ac = requireActive();
    if (!ac) return true;
    const perMin = getPerMinuteRate(ac).toFixed(2);
    const perHr = getPerHourRate(ac).toFixed(1);
    echo(
      ctx,
      `[${statusIcon(ac.status)} ${ac.name}]  ${ac.status}  ${ac.totalImps} imps  ${fmtDur(getElapsedMs(ac))}  ${perMin}/min  ${perHr}/hr`
    );
    return true;
  }

  if (argsLower === 'info') {
    const ac = requireActive();
    if (!ac) return true;
    const skills = getSkillsSorted(ac);
    const skillStr =
      skills.length > 0 ? skills.map((s) => `${s.skill} (${s.count})`).join(', ') : 'none';
    const perMin = getPerMinuteRate(ac).toFixed(2);
    const perPer = getPerPeriodRate(ac).toFixed(1);
    const perHr = getPerHourRate(ac).toFixed(1);
    let out = `\x1b[36m[Counter "${ac.name}"]\r\n`;
    out += `  Status:   ${ac.status}\r\n`;
    out += `  Imps:     ${ac.totalImps}\r\n`;
    out += `  Elapsed:  ${fmtDur(getElapsedMs(ac))}\r\n`;
    out += `  Rate:     ${perMin}/min  |  ${perPer}/${periodLengthMinutes}m  |  ${perHr}/hr\r\n`;
    out += `  Skills:   ${skillStr}\r\n`;
    if (ac.startedAt) out += `  Started:  ${ac.startedAt}\r\n`;
    ctx.writeToTerm(`${out}\x1b[0m`);
    return true;
  }

  if (argsLower === 'start') {
    const ac = requireActive();
    if (!ac) return true;
    if (ac.status === 'running') {
      echo(ctx, `[Counter "${ac.name}" already running]`);
      return true;
    }
    if (ac.status === 'paused') cv.resumeCounter(ac.id);
    else cv.startCounter(ac.id);
    return true;
  }

  if (argsLower === 'toggle') {
    const ac = requireActive();
    if (!ac) return true;
    if (ac.status === 'running') cv.pauseCounter(ac.id);
    else if (ac.status === 'paused') cv.resumeCounter(ac.id);
    else cv.startCounter(ac.id);
    return true;
  }

  if (argsLower === 'pause') {
    const ac = requireActive();
    if (!ac) return true;
    if (ac.status !== 'running') {
      echo(ctx, `[Counter "${ac.name}" not running]`);
      return true;
    }
    cv.pauseCounter(ac.id);
    return true;
  }

  if (argsLower === 'stop') {
    const ac = requireActive();
    if (!ac) return true;
    if (ac.status === 'stopped') {
      echo(ctx, `[Counter "${ac.name}" already stopped]`);
      return true;
    }
    cv.stopCounter(ac.id);
    return true;
  }

  if (argsLower === 'clear') {
    const ac = requireActive();
    if (!ac) return true;
    cv.clearCounter(ac.id);
    return true;
  }

  if (argsLower.startsWith('switch ')) {
    const name = args.slice(7).trim();
    if (!name) {
      error(ctx, '[Counter] Usage: /counter switch <name>');
      return true;
    }
    const nameLower = name.toLowerCase();
    const match =
      counters.find((c) => c.name.toLowerCase() === nameLower) ??
      counters.find((c) => c.name.toLowerCase().includes(nameLower));
    if (!match) {
      error(ctx, `[Counter] No counter matching "${name}".`);
    } else {
      ic.setActiveCounterId(match.id);
      echo(ctx, `[Counter switched to "${match.name}"]`);
    }
    return true;
  }

  error(
    ctx,
    '[Counter] Usage:\r\n' +
      '  /counter list            List all counters\r\n' +
      '  /counter status          Active counter one-liner\r\n' +
      '  /counter info            Detailed stats for active counter\r\n' +
      '  /counter start           Start/resume active counter\r\n' +
      '  /counter toggle          Toggle start/pause\r\n' +
      '  /counter pause           Pause active counter\r\n' +
      '  /counter stop            Stop active counter\r\n' +
      '  /counter clear           Clear active counter\r\n' +
      '  /counter switch <name>   Switch active counter by name'
  );
  return true;
};

const castCount = (n: number) => `${n.toLocaleString()} cast${n === 1 ? '' : 's'}`;

const handlePowercast: Handler = async (trimmed, ctx) => {
  if (!/^\/powercast\b/i.test(trimmed)) return false;
  const arg = trimmed.slice(10).trim();

  const journal = ctx.powercasts();
  if (/^(?:pause|resume)$/i.test(arg)) {
    const paused = arg.toLowerCase() === 'pause';
    journal.pause(paused);
    echo(
      ctx,
      paused
        ? '[Powercast journal: paused. Your casts are not counted until /powercast resume]'
        : '[Powercast journal: counting your casts]'
    );
    return true;
  }
  if (/^reset$/i.test(arg)) {
    const count = journal.casts.length;
    if (journal.reset()) {
      echo(
        ctx,
        `[Powercast journal: starts over. ${castCount(count)} put away; /powercast reset undo brings them back]`
      );
    } else echo(ctx, '[Powercast journal: nothing in it to reset]');
    return true;
  }
  if (/^(?:reset\s+undo|undo\s+reset)$/i.test(arg)) {
    const count = journal.undoReset();
    echo(
      ctx,
      count > 0
        ? `[Powercast journal: ${castCount(count)} brought back]`
        : '[Powercast journal: no reset to undo]'
    );
    return true;
  }
  const rows = byModifier(journal.casts);
  if (/^(?:stats|log|journal)$/i.test(arg)) {
    if (rows.length === 0) echo(ctx, '[Powercast] No powercasts in the journal yet.');
    else for (const line of [...castTable(rows), sayBest(rows)]) if (line) echo(ctx, line);
    return true;
  }

  // Parse adjustment (default 0)
  let adjustment = 0;
  if (arg) {
    adjustment = parseInt(arg, 10);
    if (isNaN(adjustment)) {
      error(
        ctx,
        '[Powercast] Adjustment must be a number (e.g. /powercast -5, /powercast +3, /powercast 0). /powercast stats shows how each one did, /powercast pause stops counting them, /powercast reset starts over for a new body.'
      );
      return true;
    }
  }

  // Look up spell casting skill count
  const scCount = ctx.skillData().skills['spell casting']?.count ?? 0;
  if (scCount === 0) {
    error(
      ctx,
      '[Powercast] No spell casting data tracked. Improve spell casting first so DartForge can track it.'
    );
    return true;
  }

  const power = (scCount + adjustment) * 100;
  if (power <= 0) {
    error(
      ctx,
      `[Powercast] Computed power ${power} is invalid (spell casting: ${scCount}, adjustment: ${adjustment}).`
    );
    return true;
  }

  const before = rows.find((r) => r.modifier === adjustment);
  const soFar = journal.paused
    ? ', not counted: the journal is paused'
    : before
      ? `, ${before.improved} of ${before.casts} succeeded so far (${percentText(before)})`
      : ', no casts yet';
  echo(
    ctx,
    `[Powercast: spell casting ${scCount}, modifier ${formatModifier(adjustment)} = @${power}${soFar}]`
  );
  await ctx.expandAndExecute(`cast ! lg @${power}`);
  return true;
};

const handleLevels: Handler = async (trimmed, ctx) => {
  if (!/^\/levels\b/i.test(trimmed)) return false;

  const tiers = SKILL_TIERS.filter((t) => t.min > 0);
  const mid = Math.ceil(tiers.length / 2);
  const left = tiers.slice(0, mid);
  const right = tiers.slice(mid);

  // ASCII borders (Unicode box-drawing chars render at wrong widths in xterm.js)
  const W = 32;
  const dash = '-'.repeat(W);
  const empty = ' '.repeat(W);
  const title = 'DartMUD Skill Levels';
  const inner = W * 2 + 1;
  const titleCentered = title.padStart(Math.floor((inner + title.length) / 2)).padEnd(inner);

  const lastLevel = SKILL_TIERS[SKILL_TIERS.length - 1].level;
  const cell = (t: (typeof tiers)[0]) => {
    const name = t.name.padEnd(16);
    const range =
      t.level === lastLevel
        ? `${t.min}+`.padStart(13)
        : `${String(t.min).padStart(5)} - ${String(t.max).padStart(5)}`;
    return ` ${name} ${range} `;
  };

  echo(ctx, `+${dash}+${dash}+`);
  echo(ctx, `|${titleCentered}|`);
  echo(ctx, `+${dash}+${dash}+`);

  for (let i = 0; i < left.length; i++) {
    const lCell = cell(left[i]);
    const rCell = right[i] ? cell(right[i]) : empty;
    echo(ctx, `|${lCell}|${rCell}|`);
  }

  echo(ctx, `+${dash}+${dash}+`);
  return true;
};

/**
 * /door <dir> — pass through a (possibly locked) door: unlock with each
 * keyring slot, open, step through, then close and lock behind. The town
 * auto-walker fires the same sequence when a route crosses a known door.
 * The step through takes the movement mode like a typed move ("lead w"
 * while leading); the unlock/open/close/lock commands are no bare
 * directions and go out as they are.
 */
const handleDoor: Handler = async (trimmed, ctx) => {
  const m = /^\/door(?:\s+(\S+))?\s*$/i.exec(trimmed);
  if (!m) return false;
  if (!m[1]) {
    error(ctx, 'Usage: /door <direction>  (n/s/e/w/u/d, diagonals, in/out)');
    return true;
  }
  // A gate or a trapdoor goes by its own word, as the room's exits have it
  const door = ctx.doorAhead(m[1].toLowerCase());
  const cmds = buildDoorSequence(m[1], ctx.appSettings.doorKeys, door?.noun, door?.farNoun);
  if (!cmds) {
    error(ctx, `/door: unknown direction "${m[1]}"`);
    return true;
  }
  const send = await ctx.sendCommandViaRef();
  const mode = ctx.movementMode();
  for (const cmd of cmds) {
    await send(applyMovementMode(cmd, mode));
  }
  return true;
};

/**
 * /gmcp: what the game has sent on its GMCP side channel (see lib/gmcp.ts). Every message is in the session log either way.
 *   /gmcp            on or off, and every package received this run
 *   /gmcp on|off     show messages on screen as they arrive
 *   /gmcp <package>  the newest message of a package (name or its start)
 *   /gmcp send <msg> send the game a GMCP message ("Core.Ping",
 *                    "Core.Supports.Add [\"Char 1\"]"): to see what it answers
 */
const handleGmcp: Handler = async (trimmed, ctx) => {
  const m = /^\/gmcp(?:\s+(.*))?$/i.exec(trimmed);
  if (!m) return false;
  const arg = (m[1] ?? '').trim();
  const gmcp = ctx.gmcpTransport;
  const send = /^send(?:\s+(.*))?$/i.exec(arg);
  if (send) {
    const message = (send[1] ?? '').trim();
    if (!message) {
      error(ctx, '[GMCP] Usage: /gmcp send <Package.Name> [json], e.g. /gmcp send Core.Ping');
    } else if (!gmcp?.sendGmcp) {
      error(ctx, '[GMCP] Only the desktop app can send GMCP.');
    } else {
      try {
        await gmcp.sendGmcp(message);
        echo(ctx, `[GMCP] Sent: ${message}`);
      } catch (e) {
        error(ctx, `[GMCP] Not sent: ${e}`);
      }
    }
    return true;
  }
  if (/^(on|off)$/i.test(arg)) {
    const on = arg.toLowerCase() === 'on';
    setGmcpShown(on);
    echo(
      ctx,
      on
        ? '[GMCP] Showing GMCP messages as they arrive. /gmcp off to stop.'
        : '[GMCP] Not showing GMCP messages. They still go in the session log.'
    );
    return true;
  }
  if (arg) {
    const found = findGmcp(arg);
    if (found.length === 0) {
      error(ctx, `[GMCP] Nothing received for "${arg}" yet. /gmcp lists what has come in.`);
      return true;
    }
    for (const [pkg, s] of found) {
      echo(ctx, `[GMCP] ${pkg}, ${s.count} received, newest at ${s.at.toLocaleTimeString()}:`);
      ctx.writeToTerm(formatGmcpLine({ package: pkg, data: s.last }));
    }
    return true;
  }
  const seen = gmcpSeen();
  const agreed = (await gmcp?.gmcpStatus?.().catch(() => false)) ?? false;
  echo(
    ctx,
    agreed
      ? '[GMCP] This connection: on (the server agreed to GMCP)'
      : '[GMCP] This connection: off (not connected, or the server said no)'
  );
  echo(ctx, `[GMCP] Showing on screen: ${isGmcpShown() ? 'on' : 'off'} (/gmcp on|off)`);
  if (seen.length === 0) {
    echo(ctx, '[GMCP] Nothing received yet.');
    return true;
  }
  echo(ctx, `[GMCP] Received this run (/gmcp <name> shows the newest):`);
  for (const [pkg, s] of seen) {
    echo(ctx, `  ${pkg}  x${s.count}`);
  }
  return true;
};

const ALLOC_USAGE = [
  '[Alloc] /alloc                      show what is set on each limb and the active profile',
  '[Alloc] /alloc <limb> <slot> <n>    set slots on one limb, e.g. /alloc ll d 78 s 95 a 100',
  '[Alloc]    limb: its name or initials (ll, ur, llh); slots: b d s a p c; +n or -n moves a slot',
  '[Alloc]    the active profile is updated too, so it stays in step with the game',
  '[Alloc] /alloc apply <profile>      apply a saved profile and make it the active one',
  '[Alloc] /alloc save [profile]       copy what is set now into the active (or named) profile',
  '[Alloc] /alloc undo                 put back what was set before the last change',
];

/** A profile by name: exact (any case) first, then a single name starting with it. */
function findAllocProfile(profiles: AllocProfile[], typed: string): number {
  const t = typed.trim().toLowerCase();
  const exact = profiles.findIndex((p) => p.name.toLowerCase() === t);
  if (exact >= 0) return exact;
  const starts = profiles
    .map((p, i) => (p.name.toLowerCase().startsWith(t) ? i : -1))
    .filter((i) => i >= 0);
  return starts.length === 1 ? starts[0] : -1;
}

function allocLimbs(data: AllocData): string[] {
  return data.detectedLimbs.length > 0 ? data.detectedLimbs : Object.keys(data.liveAllocations);
}

function showAlloc(ctx: BuiltinContext, data: AllocData): void {
  const limbs = allocLimbs(data);
  const active = data.profiles.find((p) => p.isActive) ?? null;
  let profileNote = 'no active profile';
  if (active) {
    const differs = limbs.filter((l) => {
      const live = data.liveAllocations[l];
      const saved = active.limbs[l];
      return !live || !saved || !sameLimbAlloc(live, saved);
    });
    profileNote =
      differs.length === 0
        ? `active profile ${active.name}, in step`
        : `active profile ${active.name}, differs on ${differs.join(', ')}`;
  }
  if (limbs.length === 0) {
    echo(ctx, `[Alloc] No limbs seen yet (${profileNote}). Try "show combat allocation:all"`);
    return;
  }
  echo(ctx, `[Alloc] Set now (${profileNote}):`);
  const width = Math.max(...limbs.map((l) => l.length));
  for (const limb of limbs) {
    const live = data.liveAllocations[limb];
    echo(ctx, `  ${limb.padEnd(width)}  ${live ? formatLimbAlloc(live) : 'not seen yet'}`);
  }
}

const handleAlloc: Handler = async (trimmed, ctx) => {
  if (!/^\/alloc\b/i.test(trimmed)) return false;
  const arg = trimmed.slice('/alloc'.length).trim();
  const target = ctx.alloc();
  const data = target.getData();

  if (!arg) {
    showAlloc(ctx, data);
    return true;
  }
  if (/^(help|\?)$/i.test(arg)) {
    for (const line of ALLOC_USAGE) echo(ctx, line);
    return true;
  }

  if (/^undo$/i.test(arg)) {
    try {
      if (await target.putBack()) echo(ctx, '[Alloc] Put back what was set before the last change');
      else error(ctx, '[Alloc] Nothing to put back');
    } catch (e) {
      error(ctx, `[Alloc] Could not send: ${e instanceof Error ? e.message : String(e)}`);
    }
    return true;
  }

  const apply = /^apply\s+(.+)$/i.exec(arg);
  if (apply) {
    const idx = findAllocProfile(data.profiles, apply[1]);
    if (idx < 0) {
      const names = data.profiles.map((p) => p.name).join(', ') || 'none saved';
      error(ctx, `[Alloc] No profile called "${apply[1].trim()}". Profiles: ${names}`);
      return true;
    }
    const profile = data.profiles[idx];
    try {
      await target.applyAll(profile.id);
    } catch (e) {
      error(ctx, `[Alloc] Could not send: ${e instanceof Error ? e.message : String(e)}`);
      return true;
    }
    echo(ctx, `[Alloc] Applied ${profile.name}. It is now the active profile`);
    return true;
  }

  const save = /^save(?:\s+(.+))?$/i.exec(arg);
  if (save) {
    let profile: AllocProfile | null;
    if (save[1]) {
      const idx = findAllocProfile(data.profiles, save[1]);
      profile = idx >= 0 ? data.profiles[idx] : null;
      if (!profile) {
        error(ctx, `[Alloc] No profile called "${save[1].trim()}"`);
        return true;
      }
    } else {
      profile = data.profiles.find((p) => p.isActive) ?? null;
      if (!profile) {
        error(ctx, '[Alloc] No active profile. Name one: /alloc save <profile>');
        return true;
      }
    }
    target.updateProfileFromLive(profile.id);
    echo(ctx, `[Alloc] Saved what is set now into ${profile.name}`);
    return true;
  }

  const parsed = parseAllocArgs(arg, allocLimbs(data));
  if (!parsed.ok) {
    error(ctx, `[Alloc] ${parsed.error}`);
    return true;
  }
  const base = data.liveAllocations[parsed.limb] ?? { ...EMPTY_LIMB };
  if (parsed.updates.length === 0) {
    echo(ctx, `[Alloc] ${parsed.limb}: ${formatLimbAlloc(base)}`);
    return true;
  }
  const change = applyAllocChange(base, parsed.updates);
  if (!change.ok) {
    error(ctx, `[Alloc] ${parsed.limb}: ${change.error}. Nothing was sent`);
    return true;
  }
  let profileName: string | null;
  try {
    profileName = await target.setLimbAllocation(parsed.limb, change.alloc);
  } catch (e) {
    error(ctx, `[Alloc] Could not send: ${e instanceof Error ? e.message : String(e)}`);
    return true;
  }
  const where = profileName ? `saved to ${profileName}` : 'no active profile, so only the game';
  echo(ctx, `[Alloc] ${parsed.limb}: ${formatLimbAlloc(change.alloc)}, ${where}`);
  return true;
};

/** Ordered list of built-in command handlers. Returns true if command was handled. */
const BUILTIN_HANDLERS: Handler[] = [
  handleDoor,
  handleBlock,
  handleUnblock,
  handleMovemode,
  handleMaxaura,
  handleAutoinscribe,
  handleAutocast,
  handleAutoconc,
  handleAutostudy,
  handleAutorefresh,
  handleAutopowercast,
  handleAutochannel,
  handleAnnounce,
  handleConvert,
  handleVar,
  handleApt,
  handleSkill,
  handleCounter,
  handlePowercast,
  handleLevels,
  handleGmcp,
  handleAlloc,
];

/**
 * Try to dispatch a built-in slash command.
 * Returns true if the command was handled, false if it should fall through to alias expansion.
 */
export async function dispatchBuiltinCommand(
  trimmed: string,
  ctx: BuiltinContext
): Promise<boolean> {
  if (!trimmed.startsWith('/')) return false;
  for (const handler of BUILTIN_HANDLERS) {
    if (await handler(trimmed, ctx)) return true;
  }
  return false;
}
