/**
 * The Body panel: where hits land (lib/bodyFight), every race's drawing
 * (lib/bodyShapes), what is in the hands (lib/heldItems), and the real panel
 * in a linkedom page.
 */
import { mock } from 'node:test';
import { parseHTML } from 'linkedom';
import { BodyFight, parseFoes, parseHit, QUIET_MS } from '../src/lib/bodyFight';
import { drawBody } from '../src/lib/bodyShapes';
import { itemKind, itemLabel } from '../src/lib/heldItems';
import { DEFAULT_THEME } from '../src/lib/defaultTheme';
import { canonItem, LoadoutTracker } from '../src/lib/loadout';
import { itemColor } from '../src/lib/itemColors';
import { readable } from '../src/lib/readable';
import { parseBody } from '../src/lib/gmcpBody';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const HANDS4 = ['upper left hand', 'upper right hand', 'lower left hand', 'lower right hand'];
const LEGS4 = ['left foreleg', 'right foreleg', 'left hind leg', 'right hind leg'];
const SPYDER = ['body', 'head', ...HANDS4, ...LEGS4];
const TWO = ['body', 'head', 'left hand', 'right hand', 'left leg', 'right leg'];

// --- hits -------------------------------------------------------------------
const hit = (line: string, parts = SPYDER) => {
  const h = parseHit(line, parts);
  return h && `${h.word} ${h.part}`;
};
same(
  [
    hit('Skeleton gouged your upper right hand terribly with its cutlass!'),
    hit('> Skeleton wildly nicked your left foreleg barely with its bite!'),
    hit('Skeleton froze your lower right hand solid with its ice knife!'),
    hit('Huma slashed right through your upper left hand with her scimitar!'),
    hit('Seimei charred your lower right hand to a crisp with a yellow fire bolt!'),
    hit('The water tapped your body!'),
    hit('Golem tapped your tail with its left fist!', [...TWO, 'tail']),
    hit('A large, red pitfiend severely burned your upper left hand with its flaming'),
  ],
  [
    'gouged upper right hand',
    'nicked left foreleg',
    'froze lower right hand',
    'slashed upper left hand',
    'charred lower right hand',
    'tapped body',
    'tapped tail',
    'burned upper left hand',
  ],
  'hits from the logs'
);
same(
  [
    hit('The tunnel snakes up and down, watch your head!'),
    hit('Gazing into the orb causes a sharp pain in your head making you cry out!'),
    hit('My gesture and a mythril longsword appears in your upper left hand!'),
    hit('Jane lays her hands on your body and it feels a lot better.  Tester is now in'),
    hit("Ned says in common, 'It hit your head!'"),
    hit('The rain soaked your body.'),
    hit('You missed your head!'),
    hit('Rabbit hit your handbag!', ['hand']),
  ],
  Array(8).fill(null),
  'and what is none'
);

same(
  parseFoes(
    '{ "opponents": [ { "condition": "not too bad", "name": "a rat" }, { "condition": "bad off", "name": "a large, red pitfiend (attacking you)" } ], "in_combat": 1 }'
  ),
  [
    { name: 'a large, red pitfiend', condition: 'bad off' },
    { name: 'a rat', condition: 'not too bad' },
  ],
  'who attacks comes first'
);
const bodyData = (names: string[], form: string, how: Record<string, object> = {}) =>
  JSON.stringify({
    parts: names.map((name) => ({
      name,
      status: 'ok',
      condition: 'in perfect health',
      ...how[name],
    })),
    form,
    overall: { condition: 'in perfect health' },
  });
mock.timers.enable({ apis: ['setTimeout'] });
{
  const fight = new BodyFight();
  const bite = 'Skeleton nicked your head barely with its bite!';
  fight.feedLine(bite);
  same(fight.get().hits, {}, 'nothing while the body is not known');
  fight.feedGmcp('Char.Body', bodyData(SPYDER, 'spyder'));
  fight.feedLine(bite);
  fight.feedLine(bite);
  same(fight.get().hits.head?.count, 2, 'hits are counted');
  mock.timers.tick(QUIET_MS - 1);
  fight.feedLine(bite);
  mock.timers.tick(QUIET_MS - 1);
  same(fight.get().hits.head?.count, 3, 'as long as the fight goes on');
  mock.timers.tick(1);
  same(fight.get().hits, {}, 'and start again after a quiet minute');
  fight.feedGmcp('Char.Status', '{ "posture": "supine", "in_combat": 0 }');
  same(fight.get().posture, 'supine', "knocked down, in the game's word");
  fight.feedGmcp('Char.Status', '{ "posture": "standing", "in_combat": 0 }');
  same(fight.get().posture, null, 'and up again');
}
mock.timers.reset();

// --- drawings ---------------------------------------------------------------
const HORSE = ['body', 'head', 'left hand', 'right hand', ...LEGS4, 'tail'];
const RACES: Record<string, string[]> = {
  spyder: SPYDER,
  centaur: HORSE,
  bear: HORSE.filter((p) => !p.endsWith('hand')),
  'a thing with wings': [...TWO, 'left wing', 'right wing'],
  'four arms, two legs': ['body', 'head', ...HANDS4, 'left leg', 'right leg'],
};
for (const form of 'human braman elf rowan troll gnome ogre orc dwarf sasquatch halfling'.split(
  ' '
))
  RACES[form] = TWO;
for (const form of ['mohnkee', 'kitsune', 'catfolk']) RACES[form] = [...TWO, 'tail'];
for (const [form, parts] of Object.entries(RACES)) {
  const art = drawBody(parts, form);
  const paths = [
    ...Object.values(art.shapes).flatMap((s) => [s.d, s.under ?? '', s.over ?? '', s.pale ?? '']),
    art.marks,
  ];
  same(
    [Object.keys(art.shapes).sort(), art.rest],
    [[...parts].sort(), []],
    `${form}: every part has its place`
  );
  same(/NaN|undefined|Infinity/.test(paths.join()), false, `${form}: whole paths`);
  const spots = Object.values(art.shapes).map((s) => s.d);
  same(new Set(spots).size, spots.length, `${form}: no two parts are the same drawing`);
  same(
    Object.keys(art.hands).sort(),
    parts.filter((p) => p.endsWith('hand')).sort(),
    `${form}: every hand can hold`
  );
}
same(drawBody([...TWO, 'left antenna'], 'human').rest, ['left antenna'], 'an unknown part is kept');
const heads = Object.entries(RACES).map(([form, parts]) => {
  const { d, under, over } = drawBody(parts, form).shapes.head;
  return JSON.stringify([d, under, over]);
});
same(
  new Set(heads).size,
  heads.length - 3,
  "a head for every race (three here have another race's)"
);

// --- things in hands --------------------------------------------------------
const thing = (name: string) => `${itemKind(name)}: ${itemLabel(name)}`;
same(
  [
    thing('an eye-piercing blade-embossed purple sandworm leather heater shield'),
    thing('a mythril longsword'),
    thing('a dragon bone tonfa'),
    thing('a blade of shimmering amber light'),
    thing("a spellbook of [magic] Delior's_pocket_dimension"),
    thing('two handfuls of bananas'),
    thing('a large black steel great chain'),
    thing('a hamster (held)'),
    thing('a bundle of 17 scrolls of [magic] Heal_other'),
    thing('a pair of green silk trousers'),
    thing('a strange humming widget'),
  ],
  [
    'shield: heater shield',
    'sword: longsword',
    'tonfa: tonfa',
    'sword: blade',
    'book: spellbook',
    'fruit: bananas',
    'chain: great chain',
    'animal: hamster',
    'scroll: 17 scrolls',
    'bundle: trousers',
    'bundle: widget',
  ],
  'names and kinds'
);
same(
  [
    itemColor('a purple steel shield', {}, DEFAULT_THEME),
    itemColor('a steel shield', {}, DEFAULT_THEME),
    itemColor('a constructor widget', {}, DEFAULT_THEME),
  ],
  ['#aa66dd', '#a4afba', null],
  'a dye before the metal'
);

// --- the panel --------------------------------------------------------------
const { window } = parseHTML('<!doctype html><html><body></body></html>');
Object.defineProperties(window.HTMLElement.prototype, {
  clientWidth: { get: () => 300 },
  clientHeight: { get: () => 250 },
});
const colorOf = (name: string) => itemColor(name, {}, DEFAULT_THEME);
same(
  colorOf('a silver-trimmed red silk sash with iron and gold medals'),
  colorOf('a red sash'),
  'a trim is not the color of the thing'
);
same(
  colorOf('a dragon metal and purple diamond bracelet'),
  colorOf('a purple bracelet'),
  'a dyed gem has the color of its dye'
);
same(
  colorOf('a leather scabbard with a red sword in it'),
  colorOf('a leather boot'),
  'what is in it does not count'
);
same(colorOf("a crooked wizard's hat"), null, 'no color where the words say none');

// As the game draws them: two items from a "view me", the rest made up
const tracker = new LoadoutTracker();
const E = '\x1b[';
const feed = (raw: string) => tracker.onLine(raw.replace(/\x1b\[[\d;]*m/g, ''), 5000, raw);
tracker.onCommand('view me', 5000);
feed(`${E}0;37mHe is wearing a ${E}0m${E}38;5;9mred silk`);
feed(`sash${E}0m with silver medals, and a pair of boots.`);
feed('He is in perfect health.  He has:');
feed('body  (in perfect health):');
feed(`        - a suit of ${E}38;5;214mamber Starplate armor${E}0m (worn)`);
feed('        - an iron key (worn)');
feed(`      - a ${E}0m${E}38;5;195mglowstone${E}0m (worn)`);
feed('upper left hand  (in perfect health):');
feed(
  `      - a dragon metal and ${E}0m${E}38;5;5mpurple diamond${E}0m charm bracelet (worn) with a ${E}0m${E}38;5;13mtourmaline${E}0m and ${E}0m${E}38;5;59mblackened bronze${E}0m tongs charm`
);
feed(`        - a ${E}0;35mpurple${E}0m heater shield`);
tracker.flush(5000);
const { paint } = LoadoutTracker.deserialize(JSON.parse(JSON.stringify(tracker.serialize()))).state;
const drawn = (name: string) =>
  paint[canonItem(name)].map((p) => (p.color ? `${p.text}=${p.color}` : p.text)).join('|');
same(
  drawn('a suit of amber Starplate armor'),
  'suit of |amber Starplate armor=#ffaf00',
  "the game's own color"
);
same(
  drawn('red silk sash with silver medals'),
  'red silk sash=brightRed| with silver medals',
  'over the end of a line, and plain where the game draws it plain'
);
same(drawn('a glowstone'), 'glowstone=#d7ffff', 'a glowstone');
same(
  drawn(
    'a dragon metal and purple diamond charm bracelet with a tourmaline and blackened bronze tongs charm'
  ),
  'dragon metal and |purple diamond=magenta| charm bracelet with a |tourmaline=brightMagenta| and |blackened bronze=#5f5f5f| tongs charm',
  'jewelry, each gem and metal in its color'
);
same(drawn('an iron key'), 'iron key', 'what it draws plain stays plain');
same(
  itemColor('a purple heater shield', paint, DEFAULT_THEME),
  DEFAULT_THEME.magenta,
  'and the shield in the drawing takes it'
);
tracker.onCommand('equip held', 6000);
feed(`upper left hand: a ${E}38;5;14mblue${E}0m orb`);
tracker.flush(6000);
same(
  itemColor('a blue orb', tracker.state.paint, DEFAULT_THEME),
  DEFAULT_THEME.brightCyan,
  'also from equip held'
);

class Observer {
  observe() {}
  disconnect() {}
}
const kept = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  },
});
Object.assign(globalThis, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  ResizeObserver: Observer,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const React = await import('react');
(globalThis as unknown as Record<string, unknown>).React = React;
const { act, createElement } = React;
const { createRoot } = await import('react-dom/client');
const { BodyPanel } = await import('../src/components/BodyPanel');
const { LoadoutProvider } = await import('../src/contexts/LoadoutContext');
const { BodyFightSource } = await import('../src/contexts/BodyFightContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');

const fight = new BodyFight();
const host = window.document.createElement('div') as unknown as HTMLElement;
const root = createRoot(host);
const el = createElement as unknown as (
  c: unknown,
  p: object,
  ...kids: React.ReactNode[]
) => React.ReactElement;
let drawnFor = 0;
const Counted = () => {
  drawnFor++;
  return null;
};
const show = (body: string | null, held: string[] = []) => {
  if (body) fight.feedGmcp('Char.Body', body);
  const limbs = [
    {
      limb: 'upper right hand',
      health: null,
      held: held.map((name) => ({ name, summoned: false })),
      worn: ['a suit of amber Starmail'],
    },
  ];
  const loadout = {
    state: {
      limbs,
      wornLoose: ["a crooked wizard's hat"],
      heldSyncAt: 0,
      paint: {},
      fullSyncAt: 0,
    },
    body: body && parseBody(body),
    healthColors: { 'in perfect health': 'green', 'bad off': '#123456' },
  };
  return act(async () =>
    root.render(
      el(
        AppSettingsProvider,
        { value: { panelFontSize: 11 } },
        el(
          PanelProvider,
          { layout: { left: [], right: [] }, activePanel: 'body' },
          el(
            LoadoutProvider,
            { value: loadout },
            el(BodyFightSource, { fight }, el(Counted, {}), el(BodyPanel, {}))
          )
        )
      )
    )
  );
};
const text = () => host.textContent!.replace(/\s+/g, ' ');
const partOf = (name: string) => host.querySelector(`[data-part="${name}"]`)!;

await show(null);
same(text().includes('Nothing yet.'), true, 'before the game told');
await show(bodyData(SPYDER, 'spyder'), ['a mythril longsword']);
same(host.querySelectorAll('[data-part]').length, 10, 'ten parts');
same(
  [text().includes('in perfect health'), text().includes('longsword')],
  [true, true],
  'well and armed'
);
same(!!host.querySelector('[data-item="sword"]'), true, 'with the sword drawn');
same(
  partOf('upper right hand').querySelector('title')!.textContent,
  'upper right hand: in perfect health\nHolding: a mythril longsword\nWearing: a suit of amber Starmail',
  'what hovering says'
);
const before = drawnFor;
await act(async () => {
  fight.feedLine('Skeleton gouged your head terribly with its cutlass!');
  fight.feedLine('Skeleton tapped your head with its bite!');
  fight.feedGmcp(
    'Char.Combat',
    '{ "opponents": [ { "condition": "not in good shape", "name": "Skeleton (attacking you)" }, { "condition": "bad off", "name": "a rat (attacking you)" } ], "in_combat": 1 }'
  );
});
same(!!partOf('head').querySelector('.body-hit'), true, 'the part that was hit flashes');
same([text().includes('tapped'), text().includes('×2')], [true, true], 'the word and the count');
same(text().includes('Skeletonand 1 morenot in good shape'), true, 'who is fought');
const foe = [...host.querySelectorAll('div[title]')].find((d) => d.textContent!.includes('more'))!;
const clickFoe = () =>
  act(async () => void foe.dispatchEvent(new window.Event('click', { bubbles: true }) as never));
await clickFoe();
same(text().includes('a ratbad off'), true, 'a click shows them all');
await clickFoe();
same(text().includes('a ratbad off'), false, 'and another only the first');
same(drawnFor, before, 'and nothing but the panel renders for it');
await show(
  bodyData(SPYDER, 'spyder', {
    head: { condition: 'bad off' },
    'upper right hand': { status: 'destroyed', condition: 'destroyed' },
  }),
  ['a mythril longsword']
);
same(host.innerHTML.includes('#123456'), true, "a hurt part has the game's color for its health");
same(!!host.querySelector('[data-item]'), false, 'a hand that is gone holds nothing');
await show(
  bodyData([...TWO, 'left antenna'], 'moth', { 'left antenna': { condition: 'bad off' } })
);
same(text().includes('left antenna bad off'), true, 'a part without a place is listed');

const open = (name: string) =>
  act(async () => {
    const tab = [...host.querySelectorAll('button')].find((b) => b.textContent === name)!;
    tab.dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event);
  });
await show(bodyData(SPYDER, 'spyder', { head: { status: 'disabled' } }), ['a mythril longsword']);
await open('List');
same(host.querySelector('svg[role="img"]'), null, 'the list has no drawing');
same(
  ['overall', 'head ×2disabled', 'left forelegin perfect health', 'a mythril longsword'].filter(
    (w) => !text().includes(w)
  ),
  [],
  'every part with its health, and what a hand holds'
);
await open('Worn');
same(text().includes("a suit of amber Starmaila crooked wizard's hat"), true, 'what is worn');
same(localStorage.getItem('bodyTab'), 'worn', 'the tab is remembered');
await open('Body');
same(
  [!!partOf('head').querySelector('.body-hit'), text().includes('×2')],
  [false, true],
  'back on the drawing: an old hit does not flash again, the count stays'
);
await show(bodyData(SPYDER, 'spyder', { 'left foreleg': { condition: 'melting' } }));
same(
  partOf('left foreleg').innerHTML.includes('#6b7280'),
  true,
  'health in words not known is neither well nor hurt'
);
same(
  [readable('#8b0000') !== '#8b0000', readable('#50fa7b'), readable('gold')],
  [true, '#50fa7b', 'gold'],
  'a color too dark to read gets lighter, the others stay'
);
same(
  ['#8b0000', '#008000', '#000000', '#0000ff', '#00ff00'].map((c) => [
    readable(c),
    readable(c, '#341919'),
  ]),
  [
    ['#f90000', '#ff4040'],
    ['#009300', '#00a000'],
    ['#808080', '#8c8c8c'],
    ['#6666ff', '#8080ff'],
    ['#00ff00', '#00ff00'],
  ],
  'how much brighter, on a panel and on the red of a vital in danger'
);

const { clearTops } = await import('../src/components/BodyFigure');
const box = (left: number, right: number, top: number, lines = 1) => ({ left, right, top, lines });
same(
  clearTops([box(0, 50, 20), box(10, 60, 22), box(0, 60, 25, 2)], 10),
  [20, 30, 40],
  'the words of two hands on one side are both to be read'
);
same(
  clearTops([box(0, 50, 20), box(60, 90, 22), box(0, 50, 31), box(0, 50, 20, 0)], 10),
  [20, 22, 31, 20],
  'words with room for all stay where they are'
);

console.log(`${checks - failures}/${checks} body panel checks passed`);
process.exit(failures ? 1 : 0);
