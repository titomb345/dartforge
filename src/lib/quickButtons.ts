import type { QuickButton, QuickButtonStep, QuickButtonToggle } from '../types';

/**
 * A toggle button goes round its steps, two or more, and keeps the number of
 * the one it is on in a variable: 0, 1, 2... The first two are stored as "off"
 * and "on", as they were when there were only two, so older versions still
 * read the button (as an on/off one).
 */
export function toggleSteps(t: QuickButtonToggle): QuickButtonStep[] {
  return [
    {
      label: t.offLabel,
      color: t.offColor,
      body: t.offBody,
      bodyMode: t.offBodyMode,
      when: t.offWhen,
    },
    {
      label: t.onLabel,
      color: t.onColor,
      body: t.onBody,
      bodyMode: t.onBodyMode,
      when: t.onWhen,
    },
    ...(t.moreSteps ?? []),
  ];
}

export function toggleFromSteps(
  variable: string,
  [off, on, ...more]: QuickButtonStep[]
): QuickButtonToggle {
  return {
    variable,
    offLabel: off.label,
    offColor: off.color,
    offBody: off.body,
    offBodyMode: off.bodyMode,
    onLabel: on.label,
    onColor: on.color,
    onBody: on.body,
    onBodyMode: on.bodyMode,
    ...(off.when && { offWhen: off.when }),
    ...(on.when && { onWhen: on.when }),
    ...(more.length > 0 && { moreSteps: more }),
  };
}

/**
 * The step a variable's value stands for. Unset is the first one; anything a
 * script put there that is no step's number counts as "on", the second.
 */
export function currentStep(t: QuickButtonToggle, value: string): number {
  if (!value) return 0;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n < toggleSteps(t).length ? n : 1;
}

export function nextStep(t: QuickButtonToggle, value: string): number {
  return (currentStep(t, value) + 1) % toggleSteps(t).length;
}

const matchers = new WeakMap<QuickButtonToggle, (RegExp | null)[]>();

/** Any run of spaces will do for a space: the game lines its lists up with them */
function whenPattern(when: string | undefined): RegExp | null {
  const text = when?.trim();
  if (!text) return null;
  const escaped = text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(escaped.replace(/\*/g, '\\S+').replace(/\s+/g, '\\s+'), 'i');
}

/** The step a line from the game says the toggle is on; null when it says nothing */
export function stepSaidBy(t: QuickButtonToggle, line: string): number | null {
  let patterns = matchers.get(t);
  if (!patterns) matchers.set(t, (patterns = toggleSteps(t).map((s) => whenPattern(s.when))));
  const step = patterns.findIndex((p) => p?.test(line));
  return step < 0 ? null : step;
}

/**
 * The step whose commands are just this one ("/announce off"), done without
 * the button; null when none is, or the toggle is on such a step already.
 */
export function stepThatDoes(t: QuickButtonToggle, command: string, value: string): number | null {
  const steps = toggleSteps(t);
  const does = (s: QuickButtonStep) =>
    s.bodyMode === 'commands' &&
    s.body.trim().replace(/\s+/g, ' ').toLowerCase() === command.toLowerCase();
  if (does(steps[currentStep(t, value)])) return null;
  const step = steps.findIndex(does);
  return step < 0 ? null : step;
}

/**
 * The step whose script turns this timer on (or off), once something else did:
 * the timer's own × or the Timers panel. Null when none does, or the toggle is
 * on such a step already.
 */
export function stepThatSwitches(
  t: QuickButtonToggle,
  timer: string,
  on: boolean,
  value: string
): number | null {
  const calls = (s: QuickButtonStep) =>
    s.bodyMode === 'script'
      ? [...s.body.matchAll(/\b(enable|start|disable|stop)Timer\(\s*(['"`])(.*?)\2\s*\)/g)]
          .filter((m) => m[3].trim().toLowerCase() === timer.trim().toLowerCase())
          .map((m) => m[1] === 'enable' || m[1] === 'start')
      : [];
  const does = (s: QuickButtonStep) => calls(s).pop() === on;
  const steps = toggleSteps(t);
  if (does(steps[currentStep(t, value)])) return null;
  const step = steps.findIndex(does);
  return step < 0 ? null : step;
}

/**
 * The step that starts (or stops) an /auto command, once something else did, or
 * it ended by itself. What a step does is what its last line with that command
 * says; settings and pauses are neither. Null when none does, or the toggle is
 * on such a step already.
 */
export function stepThatRuns(
  t: QuickButtonToggle,
  command: string,
  on: boolean,
  value: string
): number | null {
  const does = (s: QuickButtonStep) => {
    if (s.bodyMode !== 'commands') return false;
    const said = s.body
      .split('\n')
      .map((line) => line.trim().toLowerCase().split(/\s+/))
      .filter(
        ([first, next]) =>
          first === command && next && (first === '/autoconc' || !NOT_A_START.has(next))
      )
      .pop();
    return said !== undefined && (said[1] !== 'off' && said[1] !== 'stop') === on;
  };
  const steps = toggleSteps(t);
  if (does(steps[currentStep(t, value)])) return null;
  const step = steps.findIndex(does);
  return step < 0 ? null : step;
}

/** Words after an /auto command that neither start nor stop it (after /autoconc comes any command) */
const NOT_A_START = new Set(
  (
    'status help ? pause resume set adjust item power delay aura casts stored channels ' +
    'modifier steps container student weight add remove clear'
  ).split(' ')
);

/** "Announce: off" as its name and what it is set to; null without the two */
export function splitLabel(label: string): [name: string, value: string] | null {
  const m = /^\s*(\S[^:]*?)\s*:\s*(\S.*)$/.exec(label);
  return m && [m[1], m[2]];
}

/** The name all steps share ("State: vibrant", "State: distant"), if they do */
export function sharedName(steps: readonly QuickButtonStep[]): string | null {
  const names = steps.map((s) => splitLabel(s.label)?.[0]);
  return names[0] && names.every((n) => n === names[0]) ? names[0] : null;
}

/** The variable of a toggle whose maker did not care to name one: "AFK: off" is afk_step */
export function variableFor(label: string): string {
  const name = (splitLabel(label)?.[0] ?? label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return `${name || 'button'}_step`;
}

/** The label and color a button shows now, and the step it is on (null: no toggle) */
export function quickButtonFace(
  btn: QuickButton,
  getVariable: (name: string) => string
): { label: string; color: string; step: number | null } {
  if (!btn.toggle) return { label: btn.label, color: btn.color, step: null };
  const step = currentStep(btn.toggle, getVariable(btn.toggle.variable));
  const { label, color } = toggleSteps(btn.toggle)[step];
  return { label, color, step };
}

/** Does any line of this go to the game? ("/block" and the like stay here) */
export const goesToGame = (body: string): boolean =>
  body.split('\n').some((line) => line.trim() !== '' && !line.trim().startsWith('/'));

/** A toggle that went to its next step while its commands wait to go out */
export interface HeldToggle {
  variable: string;
  /** The steps, as the variable holds them */
  from: string;
  to: string;
  commands: readonly string[];
}

/**
 * Which held toggles lose a command when these are dropped, last one first: a
 * toggle clicked twice goes back twice.
 */
export function droppedToggles(
  held: readonly HeldToggle[],
  dropped: readonly string[]
): { back: HeldToggle[]; left: HeldToggle[] } {
  const back: HeldToggle[] = [];
  const left: HeldToggle[] = [];
  const gone = [...dropped];
  for (const t of [...held].reverse()) {
    const lost = t.commands.filter((c) => {
      const at = gone.lastIndexOf(c);
      if (at < 0) return false;
      gone.splice(at, 1);
      return true;
    });
    if (lost.length > 0) back.push(t);
    else left.unshift(t);
  }
  return { back, left };
}
