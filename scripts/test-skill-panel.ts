/**
 * The Skills panel: what typed letters mean (skillLookup.ts), what each view
 * lists and in which order (skillBoard.ts), and the panel itself.
 */
import { parseHTML } from 'linkedom';
import type { CharacterSkillFile, SkillRecord } from '../src/types/skills';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
Object.assign(window, { innerWidth: 1000, innerHeight: 700 });
const saved = new Map<string, string>();
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, v),
  },
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
window.Element.prototype.getBoundingClientRect = () =>
  ({ left: 0, top: 0, right: 0, bottom: 0, x: 0, y: 0, width: 200, height: 100 }) as DOMRect;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { lookUpSkill } = await import('../src/lib/skillLookup');
const { dispatchBuiltinCommand } = await import('../src/lib/builtinCommands');
const { expandInput } = await import('../src/lib/aliasEngine');
const { expandSkillFunctions } = await import('../src/lib/variableEngine');
const { findSkills, skillGroups, skillSections, typedCount } =
  await import('../src/lib/skillBoard');
const { SkillPanel } = await import('../src/components/SkillPanel');
const { SkillTrackerProvider } = await import('../src/contexts/SkillTrackerContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');

// --- what typed letters mean -------------------------------------------------
const owned = ['language#magic', 'language#orcish', 'music#lute', "lirrin's glow"];
const means = (text: string, first?: 'skill' | 'spell') => lookUpSkill(text, owned, first).name;
for (const [text, name] of [
  ['2hs', 'two-handed sword'],
  ['2hh', 'two-handed hafted'],
  ['multi', 'multiple attacks'],
  ['split', 'split defense'],
  ['Theory', 'magic theory'],
  ['two handed sword', 'two-handed sword'],
  ['lirrins glow', "lirrin's_glow"],
  ['lg', "lirrin's_glow"],
  ['language magic', 'language#magic'],
  ['orcish', 'language#orcish'],
  ['sword', 'sword'],
] as const)
  same(means(text), name, `"${text}"`);
same([means('s'), means('t')], ['attack speed', 'tell'], 'one letter: only an abbreviation');
same(means('magic'), null, 'a group is left to the game');
same(means('fighter'), null, 'and so is a word no skill has');
const two = lookUpSkill('two', owned);
same(two, { name: null, several: ['two-handed hafted', 'two-handed sword'] }, 'several fit');

// --- /skill, and an alias "ss" that shows a skill among its neighbours --------
const dpd = "delior's_pocket_dimension";
const ss = {
  ...{ id: 'ss', pattern: 'ss', matchMode: 'prefix', body: '/skill $* <>', bodyMode: 'text' },
  ...{ enabled: true, group: '', createdAt: '', updatedAt: '' },
} as Parameters<typeof expandInput>[1][number];
const goesOut = async (typed: string) => {
  const sent: string[] = [];
  const ctx = {
    writeToTerm: () => {},
    skillData: () => ({ skills: Object.fromEntries(owned.map((s) => [s, { count: 1 }])) }),
    sendCommand: async (cmd: string) => void sent.push(cmd),
  } as unknown as Parameters<typeof dispatchBuiltinCommand>[1];
  for (const c of expandInput(typed, [ss], { separator: ';;' }).commands)
    if (c.type === 'send') await dispatchBuiltinCommand(c.text, ctx);
  return sent.join('|');
};
for (const [typed, sent] of [
  ['ss dpd', `show skills ${dpd} <>`],
  ['ss mt', 'show skills magic theory <>'],
  ['ss magic theory', 'show skills magic theory <>'],
  ['ss orcish', 'show skills language#orcish <>'],
  ['ss craft', 'show skills craft >'],
  ['ss *heal*', 'show skills *heal* >'],
  ['/skill dpd', `show skills ${dpd}`],
  ['/skill fighter <', 'show skills fighter <'],
] as const)
  same(await goesOut(typed), sent, typed);
const fullName = (n: string) => lookUpSkill(n, owned).name ?? '';
same(
  expandSkillFunctions('study $skillName(dpd) $skillName(no such thing)', () => 0, fullName),
  `study ${dpd} no such thing`,
  '$skillName'
);

// --- what the views list -----------------------------------------------------
const NOW = new Date(2026, 11, 25, 12).getTime();
const rec = (skill: string, count: number, daysAgo = 90): SkillRecord => ({
  skill,
  count,
  lastImproveAt: new Date(NOW - daysAgo * 86_400_000).toISOString(),
});
const list = (...records: SkillRecord[]) => Object.fromEntries(records.map((r) => [r.skill, r]));
const data = {
  skills: list(
    rec('sword', 9000),
    rec('two-handed sword', 200, 0),
    rec('dodge', 300, 1),
    rec('spell casting', 90, 5),
    rec("lirrin's_glow", 12, 29),
    rec('language#magic', 40),
    rec('language#orcish', 100),
    rec('mining', 0, 0)
  ),
  pets: { bort: list(rec('training', 174), rec('dodge', 3)) },
} as unknown as CharacterSkillFile;
const listed = (...args: Parameters<typeof skillSections>) =>
  skillSections(...args).map((s) => `${s.label}: ${s.rows.map((r) => r.name).join(', ')}`);

same(
  listed(data, 'combat', 'count', NOW),
  ['Weapons: sword, two-handed sword', 'Combat: dodge'],
  'combat in its parts, most improves first'
);
same(
  listed(data, 'combat', 'count', NOW, false),
  ['Combat: sword, dodge, two-handed sword'],
  'combat in one list'
);
same(
  listed(data, 'magic', 'name', NOW),
  ['Magic: magic language, spell casting', "Spells: lirrin's_glow"],
  'magic holds the spells'
);
same(
  listed(data, 'lately', 'name', NOW),
  [
    'Today: two-handed sword',
    'Yesterday: dodge',
    'Last 7 days: spell casting',
    "Last 30 days: lirrin's_glow",
  ],
  'lately, by day; one never improved is not in it'
);
same(listed(data, 'pets', 'count', NOW), ['Bort: training, dodge'], 'pets');
same(
  listed(data, 'all', 'count', NOW).some((s) => s.startsWith('Bort')),
  false,
  "a pet's skills are not among your own"
);
same(skillGroups(data).get('magic'), 3, 'how many magic holds');
const find = (text: string) =>
  findSkills(data, text, 'count').map((r) => (r.pet ? `${r.pet}/` : '') + r.name);
same(find('2hs'), ['two-handed sword'], 'found by its abbreviation');
same(find('sword'), ['sword', 'two-handed sword'], 'the one meant comes first');
same(find('dodge'), ['dodge', 'bort/dodge'], 'pets come after');
same(find('bort'), ['bort/training', 'bort/dodge'], "a pet's name finds what it has");
same([find('two handed'), find('lirrins')].flat(), ['two-handed sword', "lirrin's_glow"], 'marks');
same(find('2h'), ['two-handed sword'], 'the start of an abbreviation');
same(find('zzz'), [], 'nothing');
const next = skillSections(data, 'all', 'next', NOW);
same(
  [next.length, next[0].label, next[0].rows[0].name],
  [1, '', 'mining'],
  'the closest to a rank come in one list, without headings'
);
same(
  ['8,500', '8 500', '12', '+3', '-1', '-99999', '1,5', '12.5', '1e5', 'x', '', '9999999'].map(
    (t) => typedCount(t, 8487)
  ),
  [8500, 8500, 12, 8490, 8486, 0, null, null, null, null, null, null],
  'what a typed count means'
);

// --- the panel ----------------------------------------------------------------
const calls: unknown[][] = [];
const any = <T>(known: object) =>
  new Proxy(known, { get: (o, k) => (k in o ? o[k as never] : () => undefined) }) as T;
const root = createRoot(window.document.getElementById('root')!);
const tracker = any<Parameters<typeof SkillTrackerProvider>[0]['value']>({
  activeCharacter: 'tester',
  skillData: data,
  updateSkillCount: (...args: unknown[]) => calls.push(args),
});
await act(async () =>
  root.render(
    h(AppSettingsProvider, {
      value: any<Parameters<typeof AppSettingsProvider>[0]['value']>({ panelFontSize: 11 }),
      children: h(SkillTrackerProvider, {
        value: tracker,
        children: h(PanelProvider, {
          layout: { left: [], right: [] },
          activePanel: null,
          togglePanel() {},
          closePanel() {},
          pinPanel() {},
          children: h(SkillPanel),
        } as unknown as Parameters<typeof PanelProvider>[0]),
      }),
    })
  )
);
const buttons = () => [...window.document.querySelectorAll('button')];
const click = (match: (b: Element) => boolean) =>
  act(async () => {
    const el = buttons().find(match);
    if (!el) throw new Error('no such button');
    el.dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event);
  });
const text = (t: string) => (b: Element) => b.textContent!.trim() === t;
const rows = () =>
  buttons()
    .filter((b) => b.className.includes('py-[2.5px]'))
    .map((b) => b.getAttribute('title'));

same(rows(), ['sword', 'two-handed sword', 'dodge'], 'opens on combat');
await click(text('Magic'));
same(rows(), ['spell casting', 'magic language', "lirrin's_glow"], 'Magic shows the spells');
await click((b) => b.getAttribute('title') === 'The other groups');
same(
  buttons().some((b) => b.textContent === 'Thief0'),
  false,
  'More leaves out empty groups'
);
await click((b) => b.textContent!.startsWith('Pets'));
same(rows(), ['training', 'dodge'], 'a group from More');
same(saved.get('skillView'), 'pets', 'the view is remembered');

// (The old panel changed the character's own skill)
await click((b) => b.getAttribute('title') === 'dodge');
const input = window.document.querySelector('[data-popover-menu] input') as HTMLInputElement;
const props = Object.keys(input).find((k) => k.startsWith('__reactProps'))!;
const reactProps = (el: Element) =>
  (el as unknown as Record<string, Record<string, (e: unknown) => void>>)[props];
await act(async () => reactProps(input).onChange({ target: { value: '8' } }));
await act(async () => reactProps(input.closest('form')!).onSubmit({ preventDefault() {} }));
same(calls, [['dodge', 8, 'bort']], "correcting a pet's count names the pet");

await act(async () => root.unmount());
console.log(`${checks} checks, ${failures} failed`);
if (failures > 0) process.exit(1);
