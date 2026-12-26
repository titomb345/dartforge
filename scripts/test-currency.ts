/**
 * The Currency panel: typed coins (lib/currency.ts), what the tellers say of
 * the player's money (lib/bank.ts), how it is kept (useBank) and shown.
 */
import { parseHTML } from 'linkedom';
import type { DataStore } from '../src/contexts/DataStoreContext';
import {
  bankName,
  learnBalance,
  numberFromWords,
  saidWhen,
  TellerReader,
  type Bank,
  type TellerWords,
} from '../src/lib/bank';
import {
  convertFromBase,
  findSystem,
  parseCoins,
  parseConvertCommand,
  toBase,
  unknownCoins,
} from '../src/lib/currency';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// --- typed coins -----------------------------------------------------------------
const worth = (text: string) => {
  const coins = parseCoins(text);
  return typeof coins === 'string'
    ? null
    : coins.reduce((sum, c) => sum + toBase(c.amount, c.denom), 0);
};
same(
  ['3ri5dn', '3 rials, 5 dinars', '1,000 gold suns', '2500 suns', '1.5 Su', '12500ri'].map(worth),
  [20000, 20000, 1_500_000, 3_750_000, 2250, 62_500_000],
  'numbers with and without commas'
);
same(
  ['2 pence', '2 pennies', '2 silver pennies', '3 oboli', '3 obols', '2 hyakumon', '4 jumon'].map(
    worth
  ),
  [200, 200, 200, 300, 300, 200, 40],
  "the game's words and the usual ones"
);
same(
  ['4 gr', '2 pe', '1,5 suns', '-5 suns', '1su,2g'].map(worth),
  [2000, 200, null, null, 2500],
  'the start of a word is enough, and no number is guessed'
);
same(
  convertFromBase(worth('0.29 dirhams')!, findSystem('tirachian')!)[0].totalBase,
  worth('29 fulus'),
  'parts of a coin'
);
same([worth('3 foo'), worth(''), worth('rials')], [null, null, null], 'no coins');
same(
  ['3 rials 5 foo', '3 rials and 5dn', '3 rials 5 di', ''].map(unknownCoins),
  ['5 foo', '', '5 di', ''],
  'what was not understood'
);
const command = parseConvertCommand('/convert 2500 suns to tirachian'.replace('/', '#'));
same(typeof command === 'string' ? command : command.totalBase, 3_750_000, '/convert');
same(
  convertFromBase(2, findSystem('ferdarchian')!)[0].coins.map((c) => [c.count, c.denom.plural]),
  [[2, 'copper minims']],
  'small change'
);

// --- a teller's words ----------------------------------------------------------------
same(
  [
    'thirty-three thousand eight hundred eighty-nine',
    'one million two hundred thousand five',
    'seven thousand eight hundred one',
    'twelve',
    'some',
  ].map((t) => numberFromWords(t.split(' '))),
  [33889, 1200005, 7801, 12, null],
  'numbers in words'
);
const hear = (text: string): TellerWords | null => {
  const reader = new TellerReader();
  let said: TellerWords | null = null;
  for (const line of text.split('\n')) said = reader.feed(line) ?? said;
  return said;
};
const heard = (text: string) => {
  const said = hear(text);
  return said && [said.teller, said.balance && [said.balance.system.id, said.balance.base]];
};
// (Lines from the session logs)
const ERIS = `Gordon says in common, 'You have thirty-three thousand eight hundred eighty-nine
gold suns, two groats, four silver pence, one silver farthing, four bits, and
two minims deposited here, Mazorn.'`;
const SORIKTOS = `Malik says in common, 'You have seven thousand eight hundred sixty-four gold
rials, one dinar, six dirhams, three qirats, and five fulus deposited here,
Mazorn.'`;
const NOTHING = "Gordon says in common, 'You have nothing deposited here, Mazorn.'";
same(heard(ERIS), ['Gordon', ['ferdarchian', 50_834_947]], 'the bank in Eris');
same(heard(`> ${SORIKTOS}`), ['Malik', ['tirachian', 39_321_635]], 'the bank in Soriktos');
same(
  heard("Malik says in common, 'You have five silver qirats deposited here, Mazorn.'"),
  ['Malik', ['tirachian', 50]],
  'one kind of coin'
);
same(
  [
    "Gordon says in common, 'You have twelve gold suns and two groats deposited here, Mazorn.'",
    "Gordon says in common, 'You have one hundred and two suns and one groat deposited here, Mazorn.'",
  ].map(heard),
  [
    ['Gordon', ['ferdarchian', 12 * 1500 + 2 * 500]],
    ['Gordon', ['ferdarchian', 102 * 1500 + 500]],
  ],
  'two kinds of coin come without a comma'
);
same(heard(NOTHING), ['Gordon', null], 'nothing');
same(hear(SORIKTOS)!.to, 'Mazorn', 'whose it is');
same(heard("Bob says in common, 'You have two bits deposited here.'"), null, 'no teller speaks so');
same(
  [
    "Malik says in common, 'You don't have enough deposited here to cover that and\nthe transaction charge.'",
    "Bob says in common, 'You have three rials deposited here and there.'",
    "Gordon says in common, 'You have two suns, many groats deposited here, Mazorn.'",
    "Gordon says in common, 'You have two suns, one\nThe door opens.\ngroat deposited here, Mazorn.'",
  ].map(heard),
  [null, null, null, null],
  'other words, and words it cannot read whole'
);
const reader = new TellerReader();
"Gordon says in common, 'You have two\n1\n2\n3\n4\n5".split('\n').forEach((l) => reader.feed(l));
same(
  ERIS.split('\n').map((l) => !!reader.feed(l)),
  [false, false, true],
  'after an unfinished one'
);

// --- which bank ------------------------------------------------------------------------
const IN_ERIS = 'Bank of Eris: The bank at Eris';
const IN_SORIKTOS = 'Bank: The bank at Soriktos';
const eris = hear(ERIS)!;
const soriktos = hear(SORIKTOS)!;
const nothing = hear(NOTHING)!;
const list = (banks: readonly Bank[]) => banks.map((b) => [bankName(b), b.teller, b.at]);
const two = learnBalance(learnBalance([], eris, IN_ERIS, 1), soriktos, IN_SORIKTOS, 2);
same(
  list(two),
  [
    ['Bank at Eris', 'Gordon', 1],
    ['Bank at Soriktos', 'Malik', 2],
  ],
  'two banks'
);
const snyde = { ...eris, teller: 'Snyde' };
same(list(learnBalance(two, snyde, IN_ERIS, 3))[0], ['Bank at Eris', 'Snyde', 3], 'a new teller');
same(learnBalance(two, snyde, null, 3).length, 2, 'also while the room is not named');
same(learnBalance(two, eris, 'Bank: The bank at Gilmore', 3).length, 3, 'a bank of its own');
const unnamed = learnBalance([], eris, null, 1);
same(list(unnamed), [["Gordon's bank", 'Gordon', 1]], 'no room yet');
same(list(learnBalance(unnamed, eris, IN_ERIS, 2)), [['Bank at Eris', 'Gordon', 2]], 'then named');

const none = learnBalance(two, nothing, IN_ERIS, 9);
same([none[0].base, none[0].at, none[0].nothingAt], [50_834_947, 1, 9], '"nothing" is only noted');
same('nothingAt' in learnBalance(none, eris, IN_ERIS, 10)[0], false, 'and gone at the next one');
same(learnBalance([], nothing, IN_ERIS, 1).length, 0, 'nothing, where nothing was known');

const at = (d: number, h = 20) => new Date(2026, 11, d, h, 17).getTime();
same(
  [at(25), at(24), at(23), at(19, 23), at(18), new Date(2025, 5, 3).getTime()].map((t) =>
    saidWhen(t, at(25, 21), true).replace(/\s/g, ' ')
  ),
  ['today 8:17 PM', 'yesterday 8:17 PM', 'Wed 8:17 PM', 'Sat 11:17 PM', 'Dec 18', 'Jun 3, 2025'],
  'when it was said'
);

// --- kept and shown -----------------------------------------------------------------------
const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
const saved = new Map<string, string>();
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, v),
  },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { useBank } = await import('../src/hooks/useBank');
const { BankProvider } = await import('../src/contexts/BankContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { CurrencyPanel } = await import('../src/components/CurrencyPanel');

const files = new Map<string, unknown>();
const store = {
  ready: true,
  get: async (f: string, k: string) => files.get(`${f}/${k}`) ?? null,
  set: async (f: string, k: string, v: unknown) => void files.set(`${f}/${k}`, v),
} as unknown as DataStore;

let bank!: ReturnType<typeof useBank>;
function Host({ who }: { who: string }) {
  bank = useBank(store, who);
  return h(
    AppSettingsProvider,
    { value: { panelFontSize: 11, timestampFormat: '12h' } as never },
    h(
      PanelProvider,
      { layout: { left: [], right: [] }, activePanel: null, togglePanel() {} } as never,
      h(BankProvider, { value: bank.banks }, h(CurrencyPanel, {}))
    )
  );
}
const host = window.document.getElementById('root')!;
const root = createRoot(host);
const play = (who: string) =>
  act(async () => {
    root.render(h(Host, { who }));
    await new Promise((r) => setTimeout(r, 10));
  });
const say = (text: string) => act(async () => text.split('\n').forEach((l) => bank.feedLine(l)));
const room = (name: string) => bank.feedRoom(JSON.stringify({ name, area: 'nonhex', num: 'a' }));
const text = () => (host.textContent ?? '').replace(/\s+/g, ' ');
const tab = (name: string) =>
  act(async () =>
    [...host.querySelectorAll('button')]
      .find((b) => b.textContent === name)!
      .dispatchEvent(new window.Event('click', { bubbles: true }))
  );

await play('Mazorn');
same(text().includes('1 sun= 3 groats= 15 pence'), true, 'nothing typed: what coins are worth');
await tab('Bank');
same(text().includes('Ask a teller'), true, 'no bank yet');
room(`${IN_ERIS} < e >`);
await say(ERIS);
same(text().includes('together'), false, 'one bank has no total');
room('Market: a market < w >');
await say(SORIKTOS);
same(
  ['Bank at Eris', '33,889 suns', '4 pence', "Malik's bank", '7,864 rials', '5 fulus'].filter(
    (t) => !text().includes(t)
  ),
  [],
  'both banks'
);
same(text().includes('Both together60,104 suns, or 18,031 rials'), true, 'and their worth');
await say(NOTHING);
same(
  [text().includes('33,889 suns'), text().includes('Gordon said "nothing" today')],
  [true, true],
  'the balance stays'
);
same([...files.keys()], ['bank-mazorn.json/banks'], 'kept under the character');
await play('Trilok');
same(text().includes('Ask a teller'), true, 'another character has their own');
await play('Mazorn');
same(text().includes('7,864 rials'), true, 'and back');

if (failures) {
  console.error(`${failures} of ${checks} checks failed`);
  process.exit(1);
}
console.log(`All ${checks} currency checks passed`);
process.exit(0);
