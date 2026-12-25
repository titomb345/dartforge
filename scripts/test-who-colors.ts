/** The who list's colors: guild flags as the game draws them, and names for chat */
import { parseHTML } from 'linkedom';
import { DEFAULT_THEME } from '../src/lib/defaultTheme';
import {
  learnWhoColors,
  looksAlike,
  readableColor,
  titleParts,
  whoChatName,
} from '../src/lib/nameColors';
import { buildWhoSnapshot } from '../src/lib/whoPatterns';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}
const snapshot = (raw: string[]) =>
  buildWhoSnapshot(
    // As the output filter hands them over: without the spaces around them
    raw.map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim()),
    raw
  );

// Lines the game sent on Dec 24 2026; the last flag is made up
const E = '\x1b[';
const on = `              ${E}38;5;10mVibrant${E}0m`;
const { players } = snapshot([
  `  ${E}37m${E}1m${E}7m[HG]${E}0m ${E}0m${E}38;5;13mKyfiri the human${E}0m${on}`,
  `  ${E}0m${E}38;5;5m[${E}0m${E}0m${E}38;5;11mBH${E}0m${E}0m${E}38;5;5m]${E}0m ${E}0m${E}38;5;11mMaster Rukthar the spyder${E}0m${on}`,
  ` ${E}37m${E}1m${E}41m[RoE]${E}0m ${E}0m${E}38;5;8mMazorn the spyder${E}0m${on}`,
  `  ${E}37m${E}1m${E}7m[HG]${E}0m ${E}0m${E}38;5;1mTrampin the ogre${E}0m${on}`,
  `  [BH] Mistress Destiny the gnome${on}`,
  `  ${E}48;5;22;38;2;255;128;0m[BH]${E}0m Relic the ogre${on}`,
]);
same(
  players.map((p) => p.flag?.map((f) => [f.text, f.color, f.bg]) ?? null),
  [
    [['[HG]', 'background', 'white']],
    [
      ['[', 'magenta', null],
      ['BH', 'brightYellow', null],
      [']', 'magenta', null],
    ],
    [['[RoE]', 'brightWhite', 'red']],
    [['[HG]', 'background', 'white']],
    null,
    [['[BH]', '#ff8000', '#005f00']],
  ],
  'flags as drawn: two of one guild can differ, one without colors has none'
);
const two = snapshot([
  ` ${E}31m[BH]${E}0m Ann the ogre   Vibrant   ${E}32m[BH]${E}0m Bo the elf   Dim`,
]).players;
same(
  two.map((p) => p.flag?.[0].color),
  ['red', 'green'],
  'two on a line'
);

// (As in the game on Dec 25 2026)
const [soul, plain] = snapshot([
  `       ${E}38;5;5ma black ${E}38;5;13msoul${E}0m${on}`,
  `       a voice in the dark${on}`,
]).players;
same(
  [titleParts(soul, DEFAULT_THEME), titleParts(plain, DEFAULT_THEME)],
  [
    [
      { text: 'a black ', color: DEFAULT_THEME.magenta, bg: null },
      { text: 'soul', color: DEFAULT_THEME.brightMagenta, bg: null },
    ],
    [{ text: 'a voice in the dark', color: null, bg: null }],
  ],
  'a title keeps its colors'
);

same(
  ['Master Rukthar the spyder', 'Relic the ogre', "Cap'n the human", 'A shadow of doom'].map(
    whoChatName
  ),
  ['rukthar', 'relic', "cap'n", null],
  'the name chat uses'
);
const known = learnWhoColors({ sora: 'cyan', destiny: 'red' }, players);
same(
  known,
  { sora: 'cyan', kyfiri: 'brightMagenta', rukthar: 'brightYellow', trampin: 'red' },
  'colors kept for those away, dropped for those without, no grays'
);
same(learnWhoColors(known, players) === known, true, 'nothing new, nothing saved');
same(
  [readableColor('#ff00ff'), readableColor('#8b0000'), readableColor('#008000')],
  ['#ff00ff', '#f90000', readableColor('#008000')],
  'dark red is made red'
);
const green = readableColor('#008000');
same(
  [green.slice(1, 3), green.slice(5), green > '#008000'],
  ['00', '00', true],
  'a green stays green'
);
same([looksAlike('#ff0000', '#ff8f8f'), looksAlike('#f3e07a', '#ffe066')], [false, true], 'alike');

// Saved: a who list that comes in before the file is read, a color picked and undone
const { window } = parseHTML('<!doctype html><html><body><div id="r"></div></body></html>');
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(window.document, { oninput: null });
const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { useNameColors } = await import('../src/hooks/useNameColors');
const file: Record<string, unknown> = { picked: { neo: '#6cb6ff' }, who: { sora: 'cyan' } };
const store = {
  ready: true,
  get: async (_: string, k: string) => file[k] ?? null,
  set: async (_: string, k: string, v: unknown) => void (file[k] = v),
};
let names!: ReturnType<typeof useNameColors>;
const App = () => {
  names = useNameColors(store as never);
  return null;
};
await act(async () => {
  createRoot(window.document.getElementById('r') as unknown as HTMLElement).render(
    createElement(App)
  );
  await Promise.resolve();
});
await act(async () => names.learnWho(players));
await act(async () => names.pick('Neo', null));
await act(async () => names.pick('Sora', '#ffb86c'));
same(
  file,
  {
    picked: { sora: '#ffb86c' },
    who: { sora: 'cyan', kyfiri: 'brightMagenta', rukthar: 'brightYellow', trampin: 'red' },
  },
  'what is saved'
);

console.log(`${checks - failures}/${checks} who color checks passed`);
process.exit(failures ? 1 : 0);
