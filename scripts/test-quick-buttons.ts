/**
 * Toggle buttons with any number of steps: the rules in lib/quickButtons, and
 * the real bar and editor clicked through in a linkedom page.
 */
import { parseHTML } from 'linkedom';
import { MODE_WORDS, movementModeNamed, type MovementMode } from '../src/lib/movementMode';
import type { QuickButton, QuickButtonToggle } from '../src/types';
import {
  currentStep,
  droppedToggles,
  goesToGame,
  nextStep,
  quickButtonFace,
  sharedName,
  stepSaidBy,
  stepThatDoes,
  stepThatRuns,
  stepThatSwitches,
  toggleFromSteps,
  toggleSteps,
  variableFor,
} from '../src/lib/quickButtons';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
Object.assign(window, { innerWidth: 1200, innerHeight: 800 });
Object.assign(window.HTMLElement.prototype, {
  select() {},
  getBoundingClientRect: () => ({
    left: 0,
    top: 700,
    right: 50,
    bottom: 720,
    width: 50,
    height: 20,
  }),
});
const g = globalThis as unknown as Record<string, unknown>;
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(g, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  ResizeObserver: Observer,
  MutationObserver: Observer,
  IS_REACT_ACT_ENVIRONMENT: true,
});
(window.document as unknown as Record<string, unknown>).oninput = null;
const React = await import('react');
g.React = React;
const { act, createElement } = React;
const { createRoot } = await import('react-dom/client');
const { QuickButtonBar } = await import('../src/components/QuickButtonBar');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// --- the rules --------------------------------------------------------------

/** As saved by versions that only knew on and off */
const who: QuickButtonToggle = {
  variable: 'whoDescMode',
  offLabel: 'Who: hidden',
  offColor: '#6272a4',
  offBody: 'set who to off',
  offBodyMode: 'commands',
  onLabel: 'Who: visible',
  onColor: '#50fa7b',
  onBody: 'set who to on',
  onBodyMode: 'commands',
};
same([nextStep(who, ''), nextStep(who, '0'), nextStep(who, '1')], [1, 1, 0], 'on and off as ever');
same([currentStep(who, 'yes'), currentStep(who, '7')], [1, 1], 'any other value still means on');
same(toggleFromSteps('whoDescMode', toggleSteps(who)), who, 'two steps are saved as before');

const three = toggleFromSteps('whoDescMode', [
  { ...toggleSteps(who)[0], when: "You are unlisted in the 'who' list." },
  { ...toggleSteps(who)[1], when: "You are listed in the 'who' list." },
  {
    label: 'Who: desc',
    color: '#bd93f9',
    body: 'set who to desc',
    bodyMode: 'commands',
    when: "You show up on the 'who' list as",
  },
]);
same(
  ['', '0', '1', '2', '3'].map((v) => nextStep(three, v)),
  [1, 1, 2, 0, 2],
  'round all three'
);
same([three.offLabel, three.onLabel], ['Who: hidden', 'Who: visible'], 'the first two stay put');
same(toggleSteps(JSON.parse(JSON.stringify(three))), toggleSteps(three), 'kept by a save');
same(
  [
    "who                  You are unlisted in the 'who' list.",
    "who                  You are listed in the 'who' list.",
    "who                  You show up on the 'who' list as a peerless duelist",
    'You are in perfect health.',
  ].map((l) => stepSaidBy(three, l)),
  [0, 1, 2, null],
  "the game's own replies"
);
same(stepSaidBy(who, 'anything'), null, 'no text, nothing to follow');

const state = toggleFromSteps(
  'whoState',
  ['Vibrant', 'Receptive', 'Engaged', 'Distant'].map((s) => ({
    label: `State: ${s}`,
    color: '#50fa7b',
    body: `set state to ${s.toLowerCase()}`,
    bodyMode: 'commands' as const,
    when: `Tester the * ${s}`,
  }))
);
same(
  [
    '  [RoE] Tester the spyder                        Engaged',
    'Tester the spyder distant',
    '  [RoE] Tester the spyder         Vibrant     [HG] Eldomar the human     Receptive',
    '  [HG] Eldomar the human          Receptive   [RoE] Tester the spyder    Vibrant',
    '  [HG] Eldomar the human                         Receptive',
  ].map((l) => stepSaidBy(state, l)),
  [2, 3, 0, 0, null],
  'only the own line of a who list, in one column or two'
);
same(
  stepSaidBy(
    toggleFromSteps('x', [{ ...toggleSteps(who)[0], when: 'a (b) [c]' }, toggleSteps(who)[1]]),
    'a (b)  [c]'
  ),
  0,
  'taken literally'
);

// --- the bar and the editor -------------------------------------------------

let buttons: QuickButton[] = [
  {
    id: 'w',
    label: 'Who: hidden',
    color: '#6272a4',
    body: '',
    bodyMode: 'commands',
    enabled: true,
    toggle: who,
  },
];
let vars: Record<string, string> = { whoDescMode: '1' };
const fired: unknown[] = [];
const host = window.document.createElement('div') as unknown as HTMLElement;
window.document.body.appendChild(host as never);
const root = createRoot(host);
const render = () =>
  act(async () =>
    root.render(
      createElement(QuickButtonBar, {
        buttons,
        onFire: (...a: unknown[]) => void fired.push((a[2] as QuickButton).id, a[3] ?? 'next'),
        onAdd: () => {},
        onUpdate: (id: string, data: Partial<QuickButton>) => {
          buttons = buttons.map((b) => (b.id === id ? { ...b, ...data } : b));
        },
        onDelete: () => {},
        onReorder: () => {},
        getVariable: (n: string) => vars[n] ?? '',
        onSetVariable: (n: string, v: string) => void (vars[n] = v),
      })
    )
  );
const all = (sel: string) => [...window.document.querySelectorAll(sel)] as HTMLElement[];
const fire = (el: HTMLElement | undefined, type: string, what: string) => {
  if (!el) throw new Error(`not there: ${what}`);
  return act(
    async () =>
      void el.dispatchEvent(new window.Event(type, { bubbles: true, cancelable: true }) as never)
  );
};
const click = (name: string, nth = 0) =>
  fire(
    all('button').filter((b) => b.textContent!.trim() === name || b.getAttribute('title') === name)[
      nth
    ],
    'click',
    name
  );
const type = (el: HTMLElement | undefined, value: string) => {
  if (!el) throw new Error(`nowhere to type ${value}`);
  const props = Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as {
    onChange: (e: unknown) => void;
  };
  return act(async () => props.onChange({ target: { value } }));
};
const pill = () => all('[data-qb-id="w"]')[0];
const saved = () => toggleSteps(buttons[0].toggle!).map((s) => s.label);

await render();
same(pill().textContent, 'Whovisible', 'shows the current step');
await fire(pill(), 'click', 'pill');
same(fired.splice(0), ['w', 'next'], 'a click goes on');

await fire(pill(), 'contextmenu', 'pill');
same(all('[title^="Go straight to"]').length, 0, 'two steps: no list to jump in');
await click('Edit');
await click('Add step');
await click('Save');
same(saved().length, 2, 'a step without a label is not saved');
const last = all('[data-step="2"]')[0];
await type(last.querySelector('input[aria-label="Label of step 3"]') as HTMLElement, 'Who: desc');
await type(last.querySelector('textarea') as HTMLElement, 'set who to desc');
await type(
  last.querySelector('input[aria-label="Text that means step 3"]') as HTMLElement,
  ' as * '
);
await click('Save');
await render();
same(saved(), ['Who: hidden', 'Who: visible', 'Who: desc'], 'a third step');
same(
  [toggleSteps(buttons[0].toggle!)[2].body, toggleSteps(buttons[0].toggle!)[2].when],
  ['set who to desc', 'as *'],
  'with what was typed in it'
);

vars = { whoDescMode: '2' };
await render();
same(pill().textContent, 'Whodesc', 'on the third');
await fire(pill(), 'contextmenu', 'pill');
await click('Go straight to Who: hidden');
same(fired.splice(0), ['w', 0], 'straight to a step from the menu');

await fire(pill(), 'contextmenu', 'pill');
await click('Edit');
same(
  all('[aria-pressed][title^="Step "]').map((b) => b.textContent),
  ['Whohidden', 'Whovisible', 'Whodesc'],
  'every step as it stands on the bar'
);
same(all('[data-step]').length, 1, 'one step open at a time');
await fire(all('[title="Step 3 of 3"]')[0], 'click', 'the third step');
await click('Step left');
await click('Save');
same(saved(), ['Who: hidden', 'Who: desc', 'Who: visible'], 'moved');
same(vars.whoDescMode, '1', 'and the step it was on is still the one it is on');

await render();
await fire(pill(), 'contextmenu', 'pill');
await click('Edit');
vars.whoDescMode = '2';
await click('Save');
same(vars.whoDescMode, '2', 'moved on while its editor was open: it stays there');
vars.whoDescMode = '1';
await render();

await fire(pill(), 'contextmenu', 'pill');
await click('Edit');
await click('Button');
await type(all('input[placeholder="e.g. Heal"]')[0], 'Plain');
await click('Save');
await render();
same([pill().textContent, buttons[0].toggle], ['Plain', undefined], 'back to a plain button');
same(quickButtonFace(buttons[0], () => '').step, null, 'which has no steps');

await fire(pill(), 'contextmenu', 'pill');
await click('Edit');
await click('Toggle');
same(
  (all('[aria-label="Label of step 1"]')[0] as HTMLInputElement).value,
  'Plain',
  'turned into a toggle: the first step is what the button was'
);
await fire(window.document.body as never, 'mousedown', 'beside it');
same(all('[data-step]').length, 1, 'a click beside it does not throw the change away');
await click('Step 2 of 2');
await type(all('[aria-label="Label of step 2"]')[0], 'Other');
await click('Save');
same(buttons[0].toggle?.variable, 'plain_step', 'no variable needed');

same(variableFor('AFK mode: off'), 'afk_mode_step', 'a variable from the name');
same(variableFor('+++'), 'button_step', 'or from nothing');
same(sharedName(toggleSteps(who)), 'Who', 'the name all steps share');
same(
  sharedName([...toggleSteps(who), { ...toggleSteps(who)[0], label: 'Off' }]),
  null,
  'if all do'
);
same(
  ['/block', 'look', '/echo a\n n', ' '].map(goesToGame),
  [false, true, true, false],
  'what goes to the game'
);
const announce = toggleFromSteps('a', [
  { label: 'Announce: off', color: '#fff', body: '/announce off', bodyMode: 'commands' },
  { label: 'Announce: on', color: '#fff', body: ' /Announce  on\n', bodyMode: 'commands' },
  { label: 'Announce: quiet', color: '#fff', body: '/announce brief', bodyMode: 'commands' },
]);
same(
  [
    stepThatDoes(announce, '/announce off', '1'),
    stepThatDoes(announce, '/announce on', ''),
    stepThatDoes(announce, '/announce on', '1'),
    stepThatDoes(announce, '/announce verbose', '1'),
    stepThatDoes(who, '/announce off', '1'),
  ],
  [0, 1, null, null, null],
  'a toggle follows its command when something else gave it'
);
const move = toggleFromSteps('m', [
  { label: 'Move: walk', color: '#fff', body: '/movemode walk', bodyMode: 'commands' },
  { label: 'Move: lead', color: '#fff', body: '/movemode lead', bodyMode: 'commands' },
  { label: 'Move: row', color: '#fff', body: '/movemode rowing', bodyMode: 'commands' },
]);
const follows = (mode: MovementMode, value: string) =>
  MODE_WORDS[mode]
    .map((w) => stepThatDoes(move, `/movemode ${w}`, value))
    .filter((s) => s !== null);
same(
  [
    follows('leading', '0'),
    follows('rowing', '1'),
    follows('normal', '2'),
    follows('leading', '1'),
    follows('sneaking', '1'),
  ],
  [[1], [2], [0], [], []],
  'a toggle follows the movement mode, whichever of its words it has'
);
same(
  ['lead', ' Leading ', 'WALK', 'off', 'normal', 'row', 'sneak', 'fly', ''].map(movementModeNamed),
  ['leading', 'leading', 'normal', 'normal', 'normal', 'rowing', 'sneaking', null, null],
  'what the modes are called'
);
const pearl = toggleFromSteps('p', [
  { label: 'Pearl: off', color: '#fff', body: "disableTimer('Fill pearl');", bodyMode: 'script' },
  { label: 'Pearl: on', color: '#fff', body: 'enableTimer( "fill pearl" )', bodyMode: 'script' },
]);
same(
  [
    stepThatSwitches(pearl, 'Fill pearl', true, '0'),
    stepThatSwitches(pearl, 'Fill pearl', false, '1'),
    stepThatSwitches(pearl, 'Fill pearl', true, '1'),
    stepThatSwitches(pearl, 'Another', true, '0'),
    stepThatSwitches(announce, 'Fill pearl', true, '0'),
  ],
  [1, 0, null, null, null],
  'and its timer, when that was switched elsewhere'
);
const fill = toggleFromSteps('f', [
  { label: 'Fill: off', color: '#fff', body: '/autochannel off', bodyMode: 'commands' },
  {
    label: 'Fill: on',
    color: '#fff',
    body: '/autochannel power 33\n/autochannel delay 60\n/autochannel pearl',
    bodyMode: 'commands',
  },
]);
same(
  [
    stepThatRuns(fill, '/autochannel', true, '0'),
    stepThatRuns(fill, '/autochannel', false, '1'),
    stepThatRuns(fill, '/autochannel', true, '1'),
    stepThatRuns(fill, '/autochannel', false, ''),
    stepThatRuns(fill, '/autocast', true, '0'),
    stepThatRuns(announce, '/autochannel', false, '1'),
  ],
  [1, 0, null, null, null, null],
  'a toggle follows an /auto command that something else started, or that ended'
);
const held = (from: string, to: string, ...commands: string[]) => ({
  variable: 'x',
  from,
  to,
  commands,
});
const two = [held('0', '1', 'on'), held('1', '0', 'off')];
same(
  droppedToggles(two, ['on', 'off']).back,
  [two[1], two[0]],
  'dropped: the last one goes back first'
);
same(
  droppedToggles(two, ['off']),
  { back: [two[1]], left: [two[0]] },
  'one dropped, one still waits'
);
same(droppedToggles(two, ['look']), { back: [], left: two }, 'not theirs');

console.log(`${checks - failures}/${checks} quick button checks passed`);
process.exit(failures ? 1 : 0);
