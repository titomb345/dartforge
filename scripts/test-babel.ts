/**
 * Babel: who answers it and what comes of it (lib/babel.ts), when it stops
 * (useBabel), and its panel.
 */
import { parseHTML } from 'linkedom';
import { BabelRun, knownLanguages, UNANSWERED_LINES } from '../src/lib/babel';
import { matchChatLine } from '../src/lib/chatPatterns';
import { shortTime } from '../src/lib/panelUtils';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const skill = (count: number) => ({ count, skill: '', lastImproveAt: '' });
const SKILLS = {
  'language#kreen': skill(1),
  'language#undercommon': skill(43),
  'language#dark_tongue': skill(100),
  'language#adachian': skill(99),
  climbing: skill(200),
};
const known = knownLanguages(SKILLS);
same(
  [known.learning.map((l) => l.name), known.fluent.map((l) => l.name)],
  [['adachian', 'undercommon', 'kreen'], ['dark tongue']],
  'what is left to learn, most known first'
);

// --- a run (lines as the game says them, Dec 6 2026) ---------------------------
const run = new BabelRun();
const line = (text: string, at: number) => run.hear(matchChatLine(text, 'Mazorn')!, at);
const OWN = "You say in adachian, 'Life is like a box of chocolates.'";
const HANYO = "Hanyo says in adachian, 'Made them uncomfortable.'";
line(OWN, 0);
same(run.get().language, null, 'not running: nothing is kept');
run.start('adachian', 0);
line(HANYO, 500);
same(run.get().answer, null, 'talk before the first line is no answer');
line(OWN, 1000);
line(HANYO, 1000);
line("Hanyo says in adachian, 'Still, I like to think.'", 1100);
same(run.get().answer, { who: 'Hanyo', at: 1000 }, 'Hanyo answers, once for several lines');
same(run.get().unanswered, null, 'and no line is left without one');
line(OWN, 31000);
line("Kliesta says in common, 'hi'", 31000);
same(run.get().unanswered, { since: 31000, lines: 1 }, 'another language is no answer');
line(HANYO, 45000);
same(run.get().answer?.at, 1000, 'nor is what comes much later');
run.improved('language#adachian', 45000);
run.improved('climbing', 46000);
same([run.get().improves, run.get().improvedAt], [1, 45000], 'improvements in the language count');
run.start('dark_tongue', 50000);
line("You say in dark_tongue, 'hello'", 51000);
same([run.get().improves, run.get().unanswered?.lines], [0, 1], 'another language starts anew');
run.stop();
same(run.get().language, null, 'stopped');

// --- the panel -----------------------------------------------------------------
const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
Object.assign(window, { innerWidth: 1000, innerHeight: 700 });
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { act, createElement: h, useState } = await import('react');
const { createRoot } = await import('react-dom/client');
const { useBabel } = await import('../src/hooks/useBabel');
const { BabelSource } = await import('../src/contexts/BabelContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { SkillTrackerProvider } = await import('../src/contexts/SkillTrackerContext');
const { BabelPanel } = await import('../src/components/BabelPanel');
const { DEFAULT_BABEL_PHRASES } = await import('../src/lib/babelPhrases');

const echoes: string[] = [];
let live!: BabelRun;
let settings!: Record<string, unknown>;
function Host({ skills, who = 'Mazorn' }: { skills: typeof SKILLS; who?: string }) {
  const [enabled, setEnabled] = useState(false);
  const [language, setLanguage] = useState('');
  const [one, setOne] = useState('');
  const [phrases, setPhrases] = useState<string[]>([]);
  settings = { enabled, language, one, phrases };
  live = useBabel({
    enabled,
    language,
    character: who,
    count: skills[`language#${language}` as 'climbing']?.count,
    stopAtFluent: true,
    stop: () => setEnabled(false),
    echo: (t) => echoes.push(t),
  });
  const app = {
    panelFontSize: 11,
    babelEnabled: enabled,
    babelIntervalSeconds: 30,
    babelLine: one,
    babelPhrases: phrases,
    babelStopAtFluent: true,
    updateBabelEnabled: setEnabled,
    updateBabelLanguage: setLanguage,
    updateBabelLine: setOne,
    updateBabelPhrases: setPhrases,
  };
  return h(
    AppSettingsProvider,
    { value: app as never },
    h(
      PanelProvider,
      { layout: { left: [], right: [] }, activePanel: null, togglePanel() {} } as never,
      h(
        SkillTrackerProvider,
        { value: { skillData: { skills, pets: {} } } as never },
        h(BabelSource, { run: live, nextAt: null, children: h(BabelPanel, {}) })
      )
    )
  );
}
const host = window.document.getElementById('root')!;
const root = createRoot(host);
const show = (skills: typeof SKILLS, who?: string) =>
  act(async () => root.render(h(Host, { skills, who })));
const text = () => (host.textContent ?? '').replace(/\s+/g, ' ');
const button = (match: (b: Element) => boolean) => [...host.querySelectorAll('button')].find(match);
const click = (b: Element | undefined) =>
  act(async () => void b!.dispatchEvent(new window.Event('click', { bubbles: true }) as never));
const named = (label: string) => (b: Element) => b.textContent!.trim().startsWith(label);

await show(SKILLS);
same(text().includes('Fluent (1)dark tongue'), true, 'the fluent ones apart');
await click(button(named('adachian')));
same([settings.enabled, settings.language], [true, 'adachian'], 'a click on one starts it');
same(
  ['99 of 100', 'No improvement yet in 0s', 'No answer yet', 'Goes on when you are'].filter(
    (t) => !text().includes(t)
  ),
  [],
  'the run on top'
);
const hear = (t: string, at?: number) =>
  act(async () => live.hear(matchChatLine(t, 'Mazorn')!, at));
await hear(OWN);
await hear(HANYO);
same(text().includes('Hanyo answers0s ago'), true, 'who answers');
for (let i = 0; i < UNANSWERED_LINES; i++) await hear(OWN, Date.now() - 180_000 + i * 30_000);
same(text().includes('Nobody has answered for 3m'), true, 'or that nobody does');
await show({ ...SKILLS, 'language#adachian': skill(100) });
same(
  [settings.enabled, echoes],
  [false, ['Babel stopped: your adachian is fluent (100).']],
  'fluent: it stops and says so'
);
await click(button(named('dark tongue')));
same([settings.enabled, echoes.length], [true, 1], 'a fluent one is spoken for others: no stop');

// Its lines
await click(button(named('Lines')));
const second = DEFAULT_BABEL_PHRASES[1];
await click(button(named('Only one')));
same(settings.one, DEFAULT_BABEL_PHRASES[0], 'only one: the first, until another is picked');
await click(button(named(second)));
same(settings.one, second, 'picked');
const type = async (value: string) => {
  const input = host.querySelector('input[type=text]') as HTMLInputElement;
  const props = Object.entries(input).find(([k]) => k.startsWith('__reactProps'))![1] as {
    onChange: (e: unknown) => void;
  };
  await act(async () => props.onChange({ target: { value } }));
  const after = Object.entries(input).find(([k]) => k.startsWith('__reactProps'))![1] as {
    onBlur: () => void;
  };
  await act(async () => after.onBlur());
};
await click(button(named('+ Add')));
await type('Life is like a box of chocolates.');
same(
  [settings.one, (settings.phrases as string[]).length],
  ['Life is like a box of chocolates.', DEFAULT_BABEL_PHRASES.length + 1],
  'a new line is kept, and is the one said'
);
await click([...host.querySelectorAll('button')].filter(named('Edit')).pop());
await type('Tell me of your life.');
same(settings.one, 'Tell me of your life.', 'edited: still the one said');
await click(button(named('Any of them')));
same(settings.one, '', 'any of them');

await show(SKILLS, 'Trilok');
same(settings.enabled, false, 'it does not go on as another character');
await show(SKILLS);

same([4000, 70_000, 9_240_000].map(shortTime), ['4s', '1m', '2h 34m'], 'times');

if (failures) {
  console.error(`${failures} of ${checks} checks failed`);
  process.exit(1);
}
console.log(`All ${checks} Babel checks passed`);
process.exit(0);
