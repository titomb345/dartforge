/**
 * The Allocations panel, clicked through: the real AllocPanel on the real
 * useAllocations, rendered by React into linkedom, with a fake game that
 * records what it is sent.
 *
 * What must hold: nothing reaches the game until it is set; a change shows
 * beside what the game holds and is gone once sent, undone or reported back;
 * a setup is ticked only while every limb really holds its numbers.
 */
import { parseHTML } from 'linkedom';
import { barParts, countChanges, pointsLeft, setupInUse } from '../src/lib/allocBoard';
import {
  applyAllocUpdates,
  applyMagicAllocUpdates,
  buildAllocCommand,
  buildMagicAllocCommand,
  parseAllocCommand,
  parseMagicAllocCommand,
} from '../src/lib/allocPatterns';
import type { AllocState } from '../src/hooks/useAllocations';
import type { AllocProfile, LimbAllocation } from '../src/types/alloc';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
Object.assign(window, { innerWidth: 1200, innerHeight: 800 });
Object.assign(window.HTMLElement.prototype, {
  select() {},
  scrollIntoView() {},
  getBoundingClientRect: () => ({ left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }),
});
const g = globalThis as unknown as Record<string, unknown>;
Object.assign(g, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  IS_REACT_ACT_ENVIRONMENT: true,
});
(window.document as unknown as Record<string, unknown>).oninput = null;
const React = await import('react');
g.React = React;
const { act, createElement, StrictMode } = React;
const { createRoot } = await import('react-dom/client');
const { useAllocations } = await import('../src/hooks/useAllocations');
const { AllocProvider } = await import('../src/contexts/AllocContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { AllocPanel } = await import('../src/components/AllocPanel');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const limb = (v: Partial<LimbAllocation>): LimbAllocation => ({
  bonus: 0,
  daring: 0,
  speed: 0,
  aiming: 0,
  parry: 0,
  control: 0,
  ...v,
});
const L = 'left hand';
const R = 'right hand';
const kill = { [L]: limb({ bonus: 150, speed: 150 }), [R]: limb({ parry: 220, control: 80 }) };
const sodas = { [L]: limb({ speed: 128, aiming: 132 }), [R]: limb({ bonus: 137, speed: 128 }) };

// --- the drawing rules ------------------------------------------------------

const slots = ['bonus', 'daring', 'speed', 'aiming', 'parry', 'control'];
same(
  barParts(slots, limb({ speed: 10, parry: 5 }), limb({ speed: 10, bonus: 7 })),
  [
    { slot: 'speed', value: 10, was: null },
    { slot: 'parry', value: 5, was: 0 },
  ],
  'a bar shows what is set and what changed, not a slot just emptied'
);
same(pointsLeft(slots, kill[L], 300), 0, 'a full limb has nothing left');
same(pointsLeft(slots, undefined, 300), 300, 'an unknown limb is empty');
same(countChanges(slots, [L, R], sodas, { [L]: kill[L] }), 3, 'changes count by slot');
{
  const s = (id: string, rows: Record<string, LimbAllocation>, isActive = false) => ({
    id,
    name: id,
    isActive,
    rows: rows as never,
  });
  const use = (live: object, list: ReturnType<typeof s>[]) =>
    setupInUse(slots, [L, R], live as never, list)?.id ?? null;
  same(use(sodas, [s('kill', kill, true), s('sodas', sodas)]), 'sodas', 'by numbers, not the flag');
  same(
    use({ ...sodas, [R]: kill[R] }, [s('sodas', sodas, true)]),
    null,
    'one limb off: not in use'
  );
  same(use(kill, [s('a', kill), s('b', kill, true)]), 'b', 'of two equal ones, the last applied');
}

// --- commands: only slots with points, and what the client reads in them -----

same(
  buildAllocCommand(L, limb({})),
  'set combat allocation = left hand,n,300',
  'an empty limb is all null'
);
same(
  buildMagicAllocCommand({ air: 0, fire: 100, water: 0, earth: 0 }),
  'set magic allocation = f,100,n',
  'magic leaves zeros out too'
);
{
  const after = (cmd: string, from: LimbAllocation) => {
    const c = parseAllocCommand(`set combat allocation = left hand,${cmd}`);
    return c && applyAllocUpdates(from, c.updates, c.reset);
  };
  for (const to of [kill[L], kill[R], sodas[L], limb({}), limb({ speed: 300 })]) {
    const cmd = buildAllocCommand(L, to).split('left hand,')[1];
    same(after(cmd, limb({ daring: 100, parry: 150, control: 50 })), to, `read back: ${cmd}`);
  }
  same(after('b,-5', kill[L]), limb({ bonus: 145, speed: 150 }), 'a step leaves the rest alone');
  same(
    after('b,100', kill[L]),
    limb({ bonus: 100, speed: 150 }),
    'and so does a set without n,300'
  );
  same(after('b,-5,n,300', kill[L]), limb({ bonus: 145 }), 'a step, with the rest emptied');
  // "You can only allocate a total of 300 points." (Dec 4 2026)
  const full300 = limb({ speed: 1, parry: 151, control: 144 });
  same(after('b,299,s,1', full300), full300, 'over 300: the game refuses it, nothing changes');
  const full = { air: 25, fire: 25, water: 25, earth: 25 };
  for (const to of [
    { ...full },
    { air: 0, fire: 60, water: 0, earth: 0 },
    { air: 0, fire: 0, water: 0, earth: 0 },
  ]) {
    const c = parseMagicAllocCommand(buildMagicAllocCommand(to))!;
    same(applyMagicAllocUpdates(full, c.updates, c.reset), to, `magic ${JSON.stringify(to)}`);
  }
}

// --- the panel --------------------------------------------------------------

async function open(strict: boolean, extra: Record<string, unknown> = {}) {
  const profiles: AllocProfile[] = [
    { id: 'k', name: 'Kill', isActive: false, limbs: structuredClone(kill) },
    { id: 's', name: 'SODAs', isActive: true, limbs: structuredClone(sodas) },
  ];
  const saved: Record<string, unknown> = {
    profiles,
    currentProfileIndex: 1,
    detectedLimbs: [L, R],
    liveAllocations: structuredClone(sodas),
    magicProfiles: [
      { id: 'f', name: 'Fire', isActive: false, alloc: { air: 0, fire: 100, water: 0, earth: 0 } },
    ],
    magicLiveAllocation: { air: 25, fire: 25, water: 25, earth: 25 },
    ...extra,
  };
  const store = {
    ready: true,
    get: async (_: string, k: string) => saved[k] ?? null,
    set: async (_: string, k: string, v: unknown) => void (saved[k] = v),
    save: async () => {},
  } as never;
  const sent: string[] = [];
  const game = { how: 'sent' as 'sent' | 'queued' | 'failed', wait: 0 };
  const ref = {
    current: async (cmd: string) => {
      if (game.wait) await new Promise((r) => setTimeout(r, game.wait));
      if (game.how !== 'failed') sent.push(cmd);
      return game.how;
    },
  };
  const said: string[] = [];
  let state!: AllocState;
  const settings = {
    panelFontSize: 11,
    allocFontSize: null,
    updateAllocFontSize: () => {},
  } as never;
  const App = () => {
    state = useAllocations(ref, store, 'tester', (text) => void said.push(text));
    return createElement(AppSettingsProvider, {
      value: settings,
      children: createElement(AllocProvider, {
        value: state,
        children: createElement(PanelProvider, {
          layout: { left: [], right: ['alloc'] },
          activePanel: null,
          togglePanel: () => {},
          closePanel: () => {},
          pinPanel: () => {},
          children: createElement(AllocPanel, { mode: 'pinned' }),
        }),
      }),
    });
  };
  const host = window.document.createElement('div') as unknown as HTMLElement;
  window.document.body.appendChild(host as never);
  const root = createRoot(host);
  await act(async () => {
    root.render(strict ? createElement(StrictMode, null, createElement(App)) : createElement(App));
  });

  const all = (sel: string) => [...window.document.querySelectorAll(sel)] as HTMLElement[];
  const fire = async (el: HTMLElement | undefined, what: string, shiftKey = false) => {
    if (!el) throw new Error(`nothing to click: ${what}`);
    const e = new window.Event('click', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'shiftKey', { value: shiftKey });
    await act(async () => void el.dispatchEvent(e as never));
  };
  return {
    sent,
    said,
    link: game,
    saved,
    state: () => state,
    has: (text: string) => all('button').some((b) => b.textContent === text),
    text: () => host.textContent ?? '',
    /** By what the button says, or its tooltip */
    click: (name: string, shift = false) =>
      fire(
        all('button').find((b) => b.textContent === name || b.getAttribute('title') === name),
        name,
        shift
      ),
    setup: async (id: string) => {
      await fire(all('[data-picker]')[0], 'picker');
      await fire(all(`[data-setup="${id}"]`)[0], id);
    },
    /** Straight from the list, without a look */
    use: async (id: string) => {
      await fire(all('[data-picker]')[0], 'picker');
      await fire(all(`[data-use="${id}"]`)[0], id);
    },
    row: (name: string) => fire(all(`[data-row="${name}"]`)[0], name),
    step: async (name: string, times = 1, shift = false) => {
      for (let i = 0; i < times; i++) await fire(all(`[aria-label="${name}"]`)[0], name, shift);
    },
    /** Opens the field of a number and leaves it */
    touch: async (slot: string, meanwhile: () => Promise<void>) => {
      const box = all('[title^="Click to type a number"]').find((b) =>
        b.textContent!.startsWith(slot)
      );
      await fire(box, slot);
      await meanwhile();
      const input = all(`input[aria-label="${slot}"]`)[0];
      const props = Object.entries(input).find(([k]) => k.startsWith('__reactProps'))![1];
      await act(async () => (props as { onBlur: () => void }).onBlur());
    },
    type: async (slot: string, value: string) => {
      const box = all('[title^="Click to type a number"]').find((b) =>
        b.textContent!.startsWith(slot)
      );
      await fire(box, slot);
      const input = all(`input[aria-label="${slot}"]`)[0] as HTMLInputElement;
      const props = Object.entries(input).find(([k]) => k.startsWith('__reactProps'))![1] as {
        onChange: (e: unknown) => void;
      };
      await act(async () => props.onChange({ target: { value } }));
      const after = Object.entries(input).find(([k]) => k.startsWith('__reactProps'))![1] as {
        onBlur: () => void;
      };
      await act(async () => after.onBlur());
    },
    bar: (name: string) =>
      all(`[data-row="${name}"] [data-slot]`)
        .map((p) => p.getAttribute('title'))
        .join(', '),
    /** The profiles with a check mark in the list */
    ticked: async () => {
      await fire(all('[data-picker]')[0], 'picker');
      const names = all('[data-setup]')
        .filter((b) => b.querySelector('svg'))
        .map((b) => b.textContent);
      await fire(all('.fixed.inset-0')[0], 'beside the list');
      return names;
    },
    game: (limbs: [string, LimbAllocation][]) =>
      act(async () =>
        state.handleAllocParse({ limbs: limbs.map(([l, alloc]) => ({ limb: l, alloc, null: 0 })) })
      ),
    close: () =>
      act(async () => {
        root.unmount();
        host.remove();
      }),
  };
}

/** The limb opened before is gone from the page */
const slid = () => act(async () => void (await new Promise((r) => setTimeout(r, 250))));

const CMD = {
  sodasR139: 'set combat allocation = right hand,b,139,s,128,n,300',
  killL: 'set combat allocation = left hand,b,150,s,150,n,300',
  killR: 'set combat allocation = right hand,p,220,c,80,n,300',
};

for (const strict of [false, true]) {
  // A change waits, shows old and new, and is undone
  let p = await open(strict);
  same(p.bar(L), 'Speed 128, Aim 132', 'live numbers, zeros left out');
  same(await p.ticked(), ['SODAs'], 'the setup in use is ticked');
  same(p.has('Set all'), false, 'no bottom line without changes');
  await p.row(R);
  await p.step('Bonus up', 2);
  same(p.bar(R), 'Bonus 137 → 139, Speed 128', 'old and new');
  same(p.text().includes('1 changed'), true, 'the change is counted');
  same(p.sent, [], 'nothing sent by changing a number');
  same(p.state().data.liveAllocations[R].bonus, 137, 'live still says what the game holds');
  same(await p.ticked(), ['SODAs'], 'the game still holds SODAs');
  await p.click('Undo');
  same([p.bar(R), p.has('Set all')], ['Bonus 137, Speed 128', false], 'undone');

  // Back to the old number is no change; Shift is 5; the limb's 300 hold
  await p.step('Bonus up', 1, true);
  same(p.bar(R), 'Bonus 137 → 142, Speed 128', 'Shift steps by 5');
  await p.type('Bonus', '137');
  same(p.has('Set all'), false, 'typed back to what it was: no change');
  await p.type('Bonus', '999');
  same(p.bar(R), 'Bonus 137 → 300, Speed 128', 'kept as typed');
  same(p.text().includes('128 too many'), true, 'and it says that it does not fit');
  await p.click('Set all');
  same(p.sent, [], 'which is not sent');
  await p.type('Bonus', '+5');
  await p.type('Bonus', '137');
  await p.type('Bonus', '+5');
  same(p.bar(R), 'Bonus 137 → 142, Speed 128', '"+5" adds');
  await p.type('Bonus', '139');

  // Sending
  await p.click('Set all');
  same(p.sent, [CMD.sodasR139], 'only the changed limb is sent');
  same([p.bar(R), p.has('Set all')], ['Bonus 139, Speed 128', false], 'sent: no longer a change');
  same(await p.ticked(), [], 'SODAs no longer matches');
  same(p.state().data.profiles[1].limbs[R].bonus, 137, 'the setup keeps its numbers');
  await p.close();

  // Send + save
  p = await open(strict);
  await p.row(R);
  await p.step('Bonus up', 2);
  await p.click('Set + save');
  same(p.sent, [CMD.sodasR139], 'sent once');
  same(p.state().data.profiles[1].limbs[R].bonus, 139, 'and saved in the setup in use');
  same(await p.ticked(), ['SODAs'], 'which is still in use');
  same((p.saved.profiles as AllocProfile[])[1].limbs[R].bonus, 139, 'and on disk');
  await p.close();

  // Looking at a setup sends nothing; Use sends all of it
  p = await open(strict);
  await p.setup('k');
  same([p.bar(L), p.sent], ['Bonus 150, Speed 150', []], 'a look at Kill');
  await p.click('Set all');
  same(p.sent, [CMD.killL, CMD.killR], 'every limb is sent');
  same([await p.ticked(), p.state().view], [['Kill'], 'live'], 'in use, and back on Live');
  await p.close();

  // The same straight from the list
  p = await open(strict);
  await p.use('k');
  same(p.sent, [CMD.killL, CMD.killR], 'set from the list');
  same([await p.ticked(), p.state().view], [['Kill'], 'live'], 'in use, never left Live');
  await p.close();

  // One limb of a setup
  p = await open(strict);
  await p.setup('k');
  await p.row(R);
  await p.click('Set limb');
  same([p.sent, await p.ticked()], [[CMD.killR], []], 'one limb: no setup matches as a whole');
  await p.close();

  // A setup loaded into Live, changed, is saved where it came from
  p = await open(strict);
  await p.setup('k');
  await p.click('To Live');
  same([p.state().view, p.sent], ['live', []], 'loaded, not sent');
  await p.row(L);
  await p.step('Bonus down', 1);
  await p.click('Set + save');
  same(
    p.state().data.profiles.map((x) => x.limbs[L].bonus),
    [149, 0],
    'Kill, not SODAs'
  );
  same(await p.ticked(), ['Kill'], 'and Kill is in use');
  await p.close();

  // All limbs at once; one of them sent alone; numbers from the game
  p = await open(strict);
  await p.row(L);
  await p.click('All limbs');
  await p.step('Speed down', 1);
  same([p.bar(L), p.bar(R)], ['Speed 128 → 127, Aim 132', 'Bonus 137, Speed 128 → 127'], 'both');
  same(p.has('Set limb'), false, 'all limbs are changed, so all are set');
  await p.click('All limbs');
  await p.click('Set limb');
  same(p.sent, ['set combat allocation = left hand,s,127,a,132,n,300'], 'just one');
  same(p.bar(R), 'Bonus 137, Speed 128 → 127', 'the other one still waits');
  await p.game([[R, limb({ bonus: 100, speed: 127 })]]);
  same(p.bar(R), 'Bonus 100 → 137, Speed 127', 'the game moved: the change is against it');
  await p.game([[R, limb({ bonus: 137, speed: 127 })]]);
  same(p.has('Set all'), false, 'the game holds it already: nothing left to send');
  await p.close();

  // Editing a setup changes the setup alone
  p = await open(strict);
  await p.setup('s');
  await p.row(R);
  await p.step('Bonus up', 1);
  same(p.state().data.profiles[1].limbs[R].bonus, 138, 'the setup changed');
  same([p.sent, await p.ticked()], [[], []], 'nothing sent, and it no longer matches');
  await p.click('Copy');
  same(
    p.state().data.profiles.map((x) => x.name),
    ['Kill', 'SODAs', 'SODAs (copy)'],
    'copied'
  );
  await p.click('Live');
  await p.click('Save, add a profile, text size');
  await p.click('Save Live as a new profile');
  same(p.state().data.profiles[3].limbs, sodas, 'live saved as a new one');
  same(await p.ticked(), ['Profile 4'], 'which is what is in use');
  await p.close();

  // Clear: a waiting change on Live, and on a profile a change with a way back
  p = await open(strict);
  await p.row(L);
  await p.click('Clear');
  same([p.bar(L), p.sent], ['', []], 'cleared, nothing sent');
  same(p.bar(R), 'Bonus 137, Speed 128', 'the other limb is left alone');
  await p.type('Parry', '280');
  await p.click('Set limb'); // there with one changed limb too
  same(p.sent, ['set combat allocation = left hand,p,280,n,300'], 'the old slots are emptied');
  await p.setup('k');
  await p.click('All limbs');
  await p.click('Clear');
  same([p.bar(L), p.bar(R)], ['', ''], 'a whole profile cleared');
  await p.click('Undo');
  same(p.state().data.profiles[0].limbs, kill, 'and put back');
  same(p.has('Undo'), false, 'nothing more to put back');
  await p.click('All limbs');
  await p.click('Clear');
  await p.row(R);
  await slid();
  await p.click('Clear');
  await p.click('Undo');
  await p.row(L);
  await slid();
  await p.click('Undo');
  same(p.state().data.profiles[0].limbs, kill, 'two cleared one by one, both put back');
  await p.setup('s');
  same(p.has('Undo'), false, "another profile has nothing of Kill's to put back");
  same(p.bar(L), 'Speed 128, Aim 132', 'nor lost anything');

  // Opened and shut again, the numbers are gone from the page
  await p.row(L);
  await slid();
  same(p.has('Clear'), false, 'shut');
  await p.close();

  // The profile loaded into Live is remembered over the Magic tab, and only as
  // long as there are changes
  p = await open(strict);
  await p.setup('k');
  await p.click('To Live');
  await p.click('Magic');
  await p.click('Combat');
  await p.click('Set + save');
  same(
    p.state().data.profiles.map((x) => x.limbs),
    [kill, sodas],
    'Kill is saved as Kill, after a look at Magic'
  );
  await p.setup('k');
  await p.click('To Live'); // no change: they are set
  await p.use('s');
  await p.row(R);
  await p.step('Bonus up');
  await p.click('Set + save');
  same(p.state().data.profiles[0].limbs, kill, 'Kill is not what SODAs was changed from');
  same(p.state().data.profiles[1].limbs[R].bonus, 138, 'SODAs is');
  await p.close();

  // Loaded and set as it is: applied, so /alloc writes to it
  p = await open(strict);
  await p.setup('k');
  await p.click('To Live');
  await p.click('Set all');
  let into: string | null = null;
  await act(async () => {
    into = await p.state().setLimbAllocation(L, limb({ bonus: 140, speed: 150 }));
  });
  same(into, 'Kill', '/alloc saves into the one set last');
  await p.close();

  // Changed since: it keeps its name, and can be saved there
  p = await open(strict);
  await p.row(R);
  await p.step('Bonus up', 2);
  await p.click('Set limb');
  same(p.text().includes('SODAs, changed'), true, 'the profile being tuned stays named');
  await p.click('Save');
  same(p.state().data.profiles[1].limbs[R].bonus, 137, 'one click overwrites nothing');
  await act(async () => void (await new Promise((r) => setTimeout(r, 520))));
  await p.click('Sure?');
  same(p.state().data.profiles[1].limbs[R].bonus, 139, 'the second does');
  same(await p.ticked(), ['SODAs'], 'and it is in use again');
  await p.close();

  // Kill set by an alias is the one changed next, not the one applied before it
  p = await open(strict);
  await act(async () => p.state().followCommand(CMD.killL));
  await act(async () => p.state().followCommand(CMD.killR));
  await p.row(R);
  await p.step('Parry down');
  await p.click('Set limb');
  same(p.text().includes('Kill, changed'), true, 'Kill is what was changed');
  await p.close();

  // Not connected, or waiting for an action to end: not set
  p = await open(strict);
  await p.row(R);
  await p.step('Bonus up', 2);
  p.link.how = 'failed';
  await p.click('Set + save');
  same(
    [p.bar(R), p.state().data.profiles[1].limbs[R].bonus, p.said.length],
    ['Bonus 137 → 139, Speed 128', 137, 1],
    'not sent: still a change, nothing saved, and it says so'
  );
  await p.setup('k');
  await p.click('Set all');
  same(p.state().data.liveAllocations, sodas, 'nor a whole profile');
  await p.click('Live');
  p.link.how = 'queued';
  await p.click('Set all');
  same(p.bar(R), 'Bonus 137 → 139, Speed 128', 'waiting: still a change');
  await act(async () => p.state().followCommand(p.sent[0]));
  same([p.bar(R), p.has('Set all')], ['Bonus 139, Speed 128', false], 'gone out: set');
  await p.use('k');
  same(p.bar(R), 'Parry 0 → 220, Control 0 → 80', 'a profile that waits shows as changes');
  await p.close();

  // Applying and then changing one limb in the same line, over a slow link
  p = await open(strict);
  p.link.wait = 3;
  await act(async () => {
    const a = p.state();
    await a.applyAll('k');
    same(a.getData().liveAllocations, kill, 'the numbers are known at once');
    into = await a.setLimbAllocation(L, limb({ bonus: 140, speed: 150 }));
  });
  same(
    [into, p.sent.slice(0, 2)],
    ['Kill', [CMD.killL, CMD.killR]],
    'one after the other, into Kill'
  );
  await p.close();

  // A typed number is for every limb, also when this one has it already; a
  // field only looked into changes nothing
  p = await open(strict);
  await p.row(L);
  await p.click('All limbs');
  await p.type('Aim', '132');
  same(p.state().draft[R]?.aiming, 132, 'the other limb takes the number too');
  await p.click('Undo all');
  await p.touch('Speed', () => p.game([[L, limb({ speed: 60, aiming: 132 })]]));
  same(p.bar(L), 'Speed 60, Aim 132', 'the game moved it: no change of ours');
  await p.close();

  // Limbs: one the character lacks is none, one not seen now stays in the profile
  p = await open(strict);
  await act(async () => p.state().followCommand('set combat allocation = tail,b,100'));
  same(p.state().data.detectedLimbs, [L, R], 'no such limb: the game refuses it');
  await act(async () => p.state().followCommand('set combat allocation = left hand,b,5'));
  same(p.state().data.liveAllocations[L].bonus, 5, 'one it has is followed');
  const held = structuredClone(p.state().data.liveAllocations);
  await act(async () => p.state().followCommand('set combat allocation = left hand,b,50'));
  await act(async () => p.state().followCommand('set combat allocation = right hand,b,60'));
  await act(async () => p.state().setRefused());
  await act(async () => p.state().setRefused());
  same(p.state().data.liveAllocations, held, 'refused ("You are TOO MAD!"): as it was');
  await p.game([
    [L, kill[L]],
    ['tail', limb({ parry: 9 })],
  ]);
  await act(async () => p.state().updateProfileFromLive('s'));
  same(p.state().data.profiles[1].limbs[R], sodas[R], 'saving keeps the limb not seen now');
  await p.close();

  // Put back what was set before the last change, however it was set
  p = await open(strict);
  const goOut = async (cmds: string[]) => {
    for (const cmd of cmds) await act(async () => p.state().followCommand(cmd));
  };
  const back = 'Put back what was set before the last change';
  const button = () => document.querySelector<HTMLElement>(`[aria-label="${back}"]`);
  same(!!button(), false, 'nothing was set yet: nothing to put back');
  await goOut([CMD.killL, CMD.killR]);
  same(p.state().data.liveAllocations, kill, 'Kill is set');
  const clock = Date.now;
  Date.now = () => clock() + 60_000;
  p.sent.length = 0;
  await act(async () => button()!.click());
  same(
    [p.state().data.liveAllocations, p.sent.length],
    [sodas, 2],
    'one click puts every limb back'
  );
  await p.close();
  p = await open(strict);
  await goOut([CMD.killR]);
  await goOut(['set combat allocation = right hand,p,220,c,80,n,300']);
  Date.now = () => clock() + 120_000;
  await goOut(['set combat allocation = right hand,p,220,c,80,n,300']);
  await act(async () => void (await p.state().putBack()));
  same(p.state().data.liveAllocations, sodas, 'the same numbers sent again are no change');
  p.link.how = 'queued';
  await goOut([CMD.killL]);
  await act(async () => void (await p.state().putBack()));
  same(p.state().draft[L], sodas[L], 'while it waits it shows as a change');
  Date.now = clock;
  await p.close();

  // Names of new profiles
  p = await open(strict);
  await act(async () => p.state().createProfile());
  await act(async () => p.state().createProfile());
  await act(async () => p.state().deleteProfile('k'));
  await act(async () => p.state().createProfile());
  const names = p.state().data.profiles.map((x) => x.name);
  same(new Set(names).size, names.length, `no two alike: ${names.join(', ')}`);
  await p.close();

  // Magic
  p = await open(strict, { panelTab: 'magic' });
  same(p.bar('elemental'), 'Air 25, Fire 25, Water 25, Earth 25', 'magic');
  await p.step('Air down', 1, true);
  await p.click('Set');
  same(p.sent.length, 1, 'magic sent once');
  same(
    p.state().magicData.liveAllocation,
    { air: 20, fire: 25, water: 25, earth: 25 },
    'magic set'
  );
  await p.setup('f');
  await p.click('Set');
  same([p.sent.length, await p.ticked()], [2, ['Fire']], 'magic setup used');
  await p.close();
}

console.log(`${checks - failures}/${checks} allocation panel checks passed`);
process.exit(failures ? 1 : 0);
