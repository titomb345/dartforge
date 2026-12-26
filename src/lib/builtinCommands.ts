import type { ActionBlocker } from './actionBlocker';
import { buildDoorSequence, type DoorAhead } from './doorSequence';
import { applyMovementMode, type MovementMode } from './movementMode';
import type { AutoInscriber } from './autoInscriber';
import {
  AUTOCAST_BLOCK_LABEL,
  describeBatchRule,
  isValidBatchRule,
  type AutoCaster,
} from './autoCaster';
import type { AutoConc } from './autoConc';
import { formatDelay, type AutoStudy } from './autoStudy';
import { MAX_REFRESH_TARGETS, type AutoRefresh } from './autoRefresh';
import { auraPhrase, formatModifier, type AutoPowercast, type Vitals } from './autoPowercast';
import { AURA_LEVELS, findAuraLevel } from './auraPatterns';
import { parseConvertCommand, formatMultiConversion } from './currency';
import { lookUpSkill } from './skillLookup';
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
  cycleMovementMode: () => void;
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

const handleMovemode: Handler = async (trimmed, ctx) => {
  if (!/^\/movemode\b/i.test(trimmed)) return false;
  ctx.cycleMovementMode();
  return true;
};

const handleAutoinscribe: Handler = async (trimmed, ctx) => {
  if (!/^\/autoinscribe\b/i.test(trimmed)) return false;
  const args = trimmed.slice(14).trim();
  const argsLower = args.toLowerCase();
  const inscriber = ctx.autoInscriber;

  if (argsLower === 'off' || argsLower === 'stop') {
    inscriber.stop(echoFn(ctx));
    return true;
  }

  if (argsLower.startsWith('power ')) {
    const p = parseInt(argsLower.slice(6).trim().replace(/^@/, ''), 10);
    if (isNaN(p) || p < 1) {
      error(ctx, '[Autoinscribe] Usage: /autoinscribe power @<number>');
    } else {
      inscriber.setPower(p, echoFn(ctx));
    }
    return true;
  }

  if (argsLower === 'status') {
    const s = inscriber.getState();
    if (!s.active) {
      echo(ctx, '[Autoinscribe: OFF]');
    } else {
      echo(ctx, `[Autoinscribe: ${s.spell} @${s.power}]`);
      echo(ctx, `  Phase: ${s.phase} | Cycles: ${s.cycleCount}`);
    }
    return true;
  }

  const parts = args.split(/\s+/);
  if (parts.length < 2) {
    error(
      ctx,
      '[Autoinscribe] Usage:\r\n' +
        '  /autoinscribe <spell> @<power>  Start inscribe loop\r\n' +
        '  /autoinscribe off               Stop inscribing\r\n' +
        '  /autoinscribe status             Show current state\r\n' +
        '  /autoinscribe power @<n>         Adjust power mid-loop'
    );
    return true;
  }

  const spellArg = parts[0];
  const powerRaw = parts[1].replace(/^@/, '');
  const powerArg = parseInt(powerRaw, 10);
  if (isNaN(powerArg) || powerArg < 1) {
    error(ctx, '[Autoinscribe] Power must be a positive number (e.g. @200).');
    return true;
  }

  const spellLookup = getSpellByAbbr(spellArg) ?? findSpellFuzzy(spellArg);
  const displaySpell = spellLookup ? spellLookup.name : spellArg;

  inscriber.start(
    spellArg,
    powerArg,
    async (cmd) => void (await ctx.sendCommand(cmd)),
    (msg) => echo(ctx, msg.replace(spellArg, displaySpell)),
    (key, label) => {
      if (ctx.actionBlockingEnabled()) {
        ctx.actionBlocker.block({ key, label, pattern: /(?!)/ });
      }
    }
  );
  return true;
};

const handleAutocast: Handler = async (trimmed, ctx) => {
  if (!/^\/autocast\b/i.test(trimmed)) return false;
  const args = trimmed.slice(9).trim();
  const argsLower = args.toLowerCase();
  const caster = ctx.autoCaster;

  if (argsLower === 'off' || argsLower === 'stop') {
    caster.stop(echoFn(ctx));
    return true;
  }

  if (argsLower.startsWith('adjust ')) {
    const adjustRest = argsLower.slice(7).trim();

    if (adjustRest.startsWith('power ')) {
      const adjustParts = adjustRest.slice(6).trim().replace(/^@/, '').split(/\s+/);
      if (adjustParts.length === 1) {
        const p = parseInt(adjustParts[0], 10);
        if (isNaN(p) || p < 1) {
          error(
            ctx,
            '[Autocast] Usage: /autocast adjust power @<n> | /autocast adjust power <up> <down>'
          );
        } else {
          caster.setPower(p, echoFn(ctx));
        }
      } else {
        const up = parseInt(adjustParts[0], 10);
        const down = parseInt(adjustParts[1], 10);
        if (isNaN(up) || isNaN(down) || up < 1 || down < 1) {
          error(
            ctx,
            '[Autocast] Usage: /autocast adjust power @<n> | /autocast adjust power <up> <down>'
          );
        } else {
          caster.setAdjust(up, down, echoFn(ctx));
        }
      }
      return true;
    }

    if (adjustRest.startsWith('weight ')) {
      const adjustParts = adjustRest.slice(7).trim().split(/\s+/);
      if (adjustParts.length === 1) {
        const w = parseInt(adjustParts[0], 10);
        if (isNaN(w) || w < 0) {
          error(
            ctx,
            '[Autocast] Usage: /autocast adjust weight <n> | /autocast adjust weight <up> <down>'
          );
        } else {
          caster.setCarriedWeight(w, echoFn(ctx));
        }
      } else {
        const up = parseInt(adjustParts[0], 10);
        const down = parseInt(adjustParts[1], 10);
        if (isNaN(up) || isNaN(down) || up < 1 || down < 1) {
          error(
            ctx,
            '[Autocast] Usage: /autocast adjust weight <n> | /autocast adjust weight <up> <down>'
          );
        } else {
          caster.setWeightAdjust(up, down, echoFn(ctx));
        }
      }
      return true;
    }

    if (adjustRest.startsWith('batch ')) {
      const [size, harder, easier] = adjustRest
        .slice(6)
        .trim()
        .split(/\s+/)
        .map((n) => (/^\d+$/.test(n) ? parseInt(n, 10) : NaN));
      if (!isValidBatchRule(size, harder, easier)) {
        error(
          ctx,
          '[Autocast] Usage: /autocast adjust batch <casts> <harder> <easier>\r\n' +
            '  Every <casts> casts, <harder> or more successes make it harder,\r\n' +
            '  <easier> or fewer make it easier, anything else holds.\r\n' +
            '  <harder> must be at most <casts> and above <easier>.\r\n' +
            '  Default: 4 3 1. Every cast like before: 1 1 0.'
        );
      } else {
        caster.setBatch(size, harder, easier, echoFn(ctx));
      }
      return true;
    }

    error(
      ctx,
      '[Autocast] Usage:\r\n  /autocast adjust power @<n>\r\n  /autocast adjust power <up> <down>\r\n  /autocast adjust weight <n>\r\n  /autocast adjust weight <up> <down>\r\n  /autocast adjust batch <casts> <harder> <easier>'
    );
    return true;
  }

  if (argsLower.startsWith('set ')) {
    const setRest = args.slice(4).trim();
    const setRestLower = setRest.toLowerCase();

    if (setRestLower.startsWith('item ')) {
      const itemName = setRest.slice(5).trim();
      if (!itemName) {
        error(ctx, '[Autocast] Usage: /autocast set item <item>');
      } else {
        caster.setWeightItem(itemName, echoFn(ctx));
      }
      return true;
    }

    if (setRestLower.startsWith('container ')) {
      const containerName = setRest.slice(10).trim();
      if (!containerName) {
        error(
          ctx,
          '[Autocast] Usage: /autocast set container <name> | /autocast clear container\r\n  Use "none" or "clear" to remove the container.'
        );
      } else {
        const val = /^(none|null|clear)$/i.test(containerName) ? null : containerName;
        caster.setWeightContainer(val, echoFn(ctx));
      }
      return true;
    }

    error(
      ctx,
      '[Autocast] Usage:\r\n  /autocast set item <item>\r\n  /autocast set container <name>'
    );
    return true;
  }

  if (argsLower === 'clear container') {
    caster.setWeightContainer(null, echoFn(ctx));
    return true;
  }

  if (argsLower === 'status') {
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
    return true;
  }

  const parts = args.split(/\s+/);
  if (parts.length < 2) {
    error(
      ctx,
      '[Autocast] Usage:\r\n' +
        '  /autocast <spell> @<power> [args]   Start casting\r\n' +
        '  /autocast off                       Stop casting\r\n' +
        '  /autocast status                    Show current state\r\n' +
        '  /autocast adjust power @<n>         Set power directly\r\n' +
        '  /autocast adjust power <up> <down>  Set power adjust steps\r\n' +
        '  /autocast adjust weight <n>         Set carried weight\r\n' +
        '  /autocast adjust weight <up> <down> Set weight adjust steps\r\n' +
        '  /autocast adjust batch <casts> <harder> <easier>  Set how casts are judged\r\n' +
        '  /autocast set item <item>        Set weight item\r\n' +
        '  /autocast set container <name>      Set weight container\r\n' +
        '  /autocast clear container            Clear container (ground)'
    );
    return true;
  }

  const spellArg = parts[0];
  const powerRaw = parts[1].replace(/^@/, '');
  const powerArg = parseInt(powerRaw, 10);
  if (isNaN(powerArg) || powerArg < 1) {
    error(ctx, '[Autocast] Power must be a positive number (e.g. @200).');
    return true;
  }

  const extraArgs = parts.slice(2).join(' ') || null;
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

  if (argsLower === 'off' || argsLower === 'stop') {
    conc.stop(echoFn(ctx));
    return true;
  }

  if (argsLower === 'status') {
    const s = conc.getState();
    if (!s.active) {
      echo(ctx, `[Autoconc: OFF${s.action ? ` | Action: ${s.action}` : ''}]`);
    } else {
      echo(ctx, `[Autoconc: ${s.action}]`);
      echo(ctx, `  Phase: ${s.phase} | Cycles: ${s.cycleCount}`);
    }
    return true;
  }

  if (argsLower === 'on' || argsLower === 'start') {
    const saved = conc.action || ctx.appSettings.autoConcAction;
    if (!saved) {
      error(ctx, '[Autoconc] No action set. Use /autoconc <action> to set one first.');
    } else {
      conc.start(
        saved,
        async (cmd) => void (await ctx.sendCommand(cmd)),
        async (action) => await ctx.expandAndExecute(action),
        echoFn(ctx)
      );
    }
    return true;
  }

  if (!args) {
    error(
      ctx,
      '[Autoconc] Usage:\r\n' +
        '  /autoconc <action>    Set action (does not start)\r\n' +
        '  /autoconc on          Start with saved action\r\n' +
        '  /autoconc off         Stop the loop\r\n' +
        '  /autoconc status      Show current state'
    );
    return true;
  }

  conc.setAction(args);
  ctx.appSettings.updateAutoConcAction(args);
  const verb = conc.active ? 'updated' : 'set';
  echo(ctx, `[Autoconc: action ${verb} to "${args}"]`);
  return true;
};

const handleAutostudy: Handler = async (trimmed, ctx) => {
  if (!/^\/autostudy\b/i.test(trimmed)) return false;
  const args = trimmed.slice('/autostudy'.length).trim();
  const argsLower = args.toLowerCase();
  const study = ctx.autoStudy;

  if (argsLower === 'off' || argsLower === 'stop') {
    study.stop(echoFn(ctx));
    return true;
  }

  if (argsLower === 'status') {
    const s = study.getState();
    if (!s.active) {
      echo(ctx, '[Autostudy: OFF]');
    } else {
      const n = s.cycleCount;
      const wait = s.delaySeconds > 0 ? `, ${formatDelay(s.delaySeconds)} between studies` : '';
      echo(ctx, `[Autostudy: ${s.label}, ${n} ${n === 1 ? 'study' : 'studies'} so far${wait}]`);
    }
    return true;
  }

  const usage = () =>
    error(
      ctx,
      '[Autostudy] Usage:\r\n' +
        '  /autostudy <spell>             Study the spell in your book over and over\r\n' +
        '  /autostudy <spell> <seconds>   Same, waiting that long between studies\r\n' +
        '  /autostudy delay <seconds>     Change the wait while it runs (0 for none)\r\n' +
        '  /autostudy off                 Stop (the study under way still finishes)\r\n' +
        '  /autostudy status              Show current state'
    );

  if (!args) {
    usage();
    return true;
  }

  // "5", "5s", "1.5": seconds
  const parseSeconds = (word: string): number | null => {
    const m = /^(\d+(?:\.\d+)?)s?$/i.exec(word);
    return m ? parseFloat(m[1]) : null;
  };

  const words = args.split(/\s+/);
  if (words[0].toLowerCase() === 'delay') {
    const seconds = words.length === 2 ? parseSeconds(words[1]) : null;
    if (seconds === null) {
      usage();
    } else if (!study.active) {
      error(ctx, '[Autostudy] Not running. Start it with /autostudy <spell> <seconds>.');
    } else {
      study.setDelay(seconds, echoFn(ctx));
    }
    return true;
  }

  // A number after the spell is the wait between studies
  const trailing = words.length > 1 ? parseSeconds(words[words.length - 1]) : null;
  const delaySeconds = trailing ?? 0;
  const studyArgs = trailing === null ? args : words.slice(0, -1).join(' ');

  const spellArg = words[0];
  const spellLookup = getSpellByAbbr(spellArg) ?? findSpellFuzzy(spellArg);
  const label = spellLookup ? spellLookup.name : studyArgs;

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
    }
  );
  return true;
};

const handleAutorefresh: Handler = async (trimmed, ctx) => {
  if (!/^\/autorefresh\b/i.test(trimmed)) return false;
  const args = trimmed.slice(12).trim();
  const argsLower = args.toLowerCase();
  const refresh = ctx.autoRefresh;
  const parsePower = (raw: string) => parseInt(raw.replace(/^@/, ''), 10);

  if (argsLower === 'off' || argsLower === 'stop') {
    refresh.stop(echoFn(ctx));
    return true;
  }

  if (argsLower === 'on' || argsLower === 'start') {
    if (refresh.getState().targets.length === 0) {
      error(ctx, '[Autorefresh] No targets. Use /autorefresh add <name> first.');
    } else {
      const sendViaRef = await ctx.sendCommandViaRef();
      refresh.start(async (cmd) => await sendViaRef(cmd), echoFn(ctx));
    }
    return true;
  }

  if (argsLower === 'status') {
    const s = refresh.getState();
    const list = s.targets.map((t) => `${t.name} @${t.power ?? s.power}`).join(', ') || 'none';
    echo(ctx, `[Autorefresh: ${s.active ? 'ON' : 'OFF'}]`);
    echo(ctx, `  Targets: ${list}`);
    echo(ctx, `  Power:   @${s.power}`);
    if (s.active) {
      const doing = s.currentTarget ? `casting on ${s.currentTarget}` : 'waiting for full conc';
      echo(ctx, `  Now:     ${doing} | Rounds: ${s.cycleCount}`);
    }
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
      power = parsePower(parts[2]);
      if (isNaN(power) || power < 1) {
        error(ctx, '[Autorefresh] Usage: /autorefresh add <name> [@power]');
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
    const power = parsePower(parts[1]);
    if (isNaN(power) || power < 1) {
      error(ctx, '[Autorefresh] Power must be a positive number (e.g. @200).');
    } else {
      refresh.setPower(power, echoFn(ctx));
    }
    return true;
  }

  error(
    ctx,
    '[Autorefresh] Usage:\r\n' +
      `  /autorefresh add <name> [@power]  Add a target (max ${MAX_REFRESH_TARGETS}); power overrides the shared one\r\n` +
      '  /autorefresh remove <name>        Remove a target\r\n' +
      '  /autorefresh clear                Remove all targets\r\n' +
      '  /autorefresh power @<n>           Set the shared power\r\n' +
      '  /autorefresh on                   Start the loop\r\n' +
      '  /autorefresh off                  Stop the loop\r\n' +
      '  /autorefresh status               Show current state'
  );
  return true;
};

/** Words that mean "switch this setting back off" in /autopowercast set. */
const CLEARING_WORDS = ['off', 'none', 'clear', 'any', 'no'];
const isClearingWord = (value: string) => !value || CLEARING_WORDS.includes(value.toLowerCase());

/** Aura levels as a few wrapped lines, for the "not an aura level" error. */
function describeAuraLevels(): string[] {
  const names = AURA_LEVELS.filter((l) => l.key !== 'none').map((l) => l.descriptor);
  const lines: string[] = [];
  for (let i = 0; i < names.length; i += 4) lines.push(names.slice(i, i + 4).join(', '));
  return lines;
}

const handleAutopowercast: Handler = async (trimmed, ctx) => {
  if (!/^\/autopowercast\b/i.test(trimmed)) return false;
  const args = trimmed.slice(14).trim();
  const argsLower = args.toLowerCase();
  const pc = ctx.autoPowercast;

  if (argsLower === 'off' || argsLower === 'stop') {
    pc.stop(echoFn(ctx));
    return true;
  }

  if (argsLower === 'on' || argsLower === 'start') {
    if (!pc.getConfig().item) {
      error(ctx, '[Autopowercast] No focus item. Use /autopowercast set item <item> first.');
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

  if (argsLower === 'status') {
    const s = pc.getState();
    const auraLevel = pc.auraLevel;
    echo(ctx, `[Autopowercast: ${s.active ? 'ON' : 'OFF'}]`);
    echo(ctx, `  Item:      ${s.item || '(not set)'}`);
    echo(ctx, `  Container: ${s.container || '(none, you keep it in hand)'}`);
    echo(ctx, `  Channels:  ${s.channelCount} x ${s.channelPower} power, ${s.delaySec}s apart`);
    echo(ctx, `  Modifier:  /powercast ${formatModifier(s.modifier)}`);
    echo(
      ctx,
      `  Waits for: full concentration${auraLevel ? ` and ${auraPhrase(auraLevel.label)}` : ''}`
    );
    if (s.active) {
      let doing: string;
      if (s.phase === 'waiting' && s.waitingFor === 'resume') {
        doing = `out of aura, ${s.channelsDone}/${s.channelCount} channels stored`;
      } else if (s.phase === 'waiting') {
        doing = `waiting to ${s.waitingFor === 'cast' ? 'powercast' : 'channel'}`;
      } else if (s.phase === 'casting') {
        doing = 'powercasting';
      } else {
        doing = `channel ${s.channelsDone}/${s.channelCount}`;
      }
      echo(ctx, `  Now:       ${doing} | Powercasts: ${s.cycleCount}`);
    }
    return true;
  }

  if (argsLower.startsWith('set ')) {
    const rest = args.slice(4).trim();
    const space = rest.indexOf(' ');
    const key = (space === -1 ? rest : rest.slice(0, space)).toLowerCase();
    const value = space === -1 ? '' : rest.slice(space + 1).trim();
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
      if (isClearingWord(value)) {
        pc.updateConfig({ auraTarget: null });
        echo(ctx, '[Autopowercast: aura check off, only concentration is waited for]');
        return true;
      }
      const level = findAuraLevel(value);
      if (!level || level.key === 'none') {
        error(ctx, `[Autopowercast] "${value}" is not an aura level. Pick one of:`);
        for (const line of describeAuraLevels()) echo(ctx, `  ${line}`);
        return true;
      }
      pc.updateConfig({ auraTarget: level.key });
      echo(ctx, `[Autopowercast: waits for ${auraPhrase(level.label)} before channelling]`);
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

  error(
    ctx,
    '[Autopowercast] Usage:\r\n' +
      '  /autopowercast set item <item>       Focus item to charge and discharge\r\n' +
      '  /autopowercast set container <name>  Where the focus lives between discharges\r\n' +
      '  /autopowercast set channels <n>      Channels to store before casting\r\n' +
      '  /autopowercast set power <n>         Power per channel\r\n' +
      '  /autopowercast set delay <sec>       Seconds between channels\r\n' +
      '  /autopowercast set modifier <n>      Adjustment passed to /powercast (e.g. -5)\r\n' +
      '  /autopowercast set aura <level>      Wait for this aura too, e.g. intense violet\r\n' +
      '  /autopowercast on                    Start the loop\r\n' +
      '  /autopowercast off                   Stop the loop\r\n' +
      '  /autopowercast status                Show current state\r\n' +
      '  Use "off" as the value for container or aura to switch either back off'
  );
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
  const arg = trimmed.slice(6).trim();
  if (!arg) {
    error(ctx, '[Skill] Usage: /skill <abbreviation or name>');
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
  await ctx.sendCommand(`show skills ${resolved}`);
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

const handlePowercast: Handler = async (trimmed, ctx) => {
  if (!/^\/powercast\b/i.test(trimmed)) return false;
  const arg = trimmed.slice(10).trim();

  // Parse adjustment (default 0)
  let adjustment = 0;
  if (arg) {
    adjustment = parseInt(arg, 10);
    if (isNaN(adjustment)) {
      error(
        ctx,
        '[Powercast] Adjustment must be a number (e.g. /powercast -5, /powercast +3, /powercast 0).'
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

  echo(ctx, `[Powercast: spell casting ${scCount} + ${adjustment} = @${power}]`);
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
  handleAutoinscribe,
  handleAutocast,
  handleAutoconc,
  handleAutostudy,
  handleAutorefresh,
  handleAutopowercast,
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
