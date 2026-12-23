/**
 * The game's GMCP Char.Vitals read into the status bar's readings
 * (src/lib/gmcpVitals.ts): the messages below are as the beta server sent them on
 * Dec 4 2026, and every reading must land on the level the game's own text
 * for it gives.
 *
 *   npx tsx scripts/town-tests/test-gmcp-vitals.ts
 */
import { parseGmcpVitals } from '../../src/lib/gmcpVitals';
import { matchHealthLine } from '../../src/lib/healthPatterns';
import { OutputFilter } from '../../src/lib/outputFilter';
import { stripAnsi } from '../../src/lib/ansiUtils';

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  if (!ok) {
    failures++;
    console.log(`FAIL ${label}${detail ? `: ${detail}` : ''}`);
  }
}

const login =
  '{ "aura": "Your aura appears to be violet.", "concentration": "You\'re bright-eyed and bushy-tailed.", "encumbrance": "You find it easy to move.", "thirst": "well slaked", "hunger": "not hungry", "movement": "Ready for anything!", "health": "fairly healthy" }';
const v = parseGmcpVitals(login);
check('login message reads', v !== null);
check('health', v?.health?.level.key === 'fairly', JSON.stringify(v?.health));
check('concentration', v?.concentration?.level.key === 'bebt', JSON.stringify(v?.concentration));
check('aura', v?.aura?.level.key === 'violet', JSON.stringify(v?.aura));
check('hunger', v?.hunger?.key === 'not-hungry', JSON.stringify(v?.hunger));
check('thirst', v?.thirst?.key === 'well-slaked', JSON.stringify(v?.thirst));
check('movement', v?.movement?.level.key === 'anything', JSON.stringify(v?.movement));
check('encumbrance', v?.encumbrance?.level.key === 'easy', JSON.stringify(v?.encumbrance));

const changed = parseGmcpVitals(
  '{ "concentration": "You\'re distracted and off balance.", "health": "in perfect health" }'
);
check('a changed reading', changed?.concentration?.level.key === 'daob');
check('in perfect health', changed?.health?.level.key === 'perfect');
check('readings not sent stay unset', changed?.aura === undefined);

// Health: every wording in the logs, best to worst, and the game's color
const WORDS = [
  ...['in perfect health', 'very healthy', 'healthy', 'fairly healthy', 'not too bad'],
  ...['not feeling well', 'not in good shape', 'bad off', 'very bad off', 'terribly injured'],
  ...['near death', 'almost dead', 'very near death'],
];
let worse = -1;
for (const words of WORDS) {
  const level = parseGmcpVitals(JSON.stringify({ health: words }))?.health?.level;
  check(`health "${words}": the game's words`, level?.label === words && !level.mudColor);
  check(`health "${words}": in order`, (level?.severity ?? -1) > worse);
  worse = level?.severity ?? worse;
  const now = matchHealthLine(`You are now ${words}.`);
  check(`health "${words}": from text too`, now?.level.key === level?.key);
}
check(
  'health: unknown words are shown as they came',
  parseGmcpVitals('{ "health": "glowing" }')?.health?.level.label === 'glowing'
);
const heal = 'You are surrounded in a tranquil mist and your wounds close.  You are now bad off.';
check("health: at the end of a heal's line", matchHealthLine(heal)?.level.key === 'bad-off');
check(
  "health: not someone else's words",
  matchHealthLine("Kate says in common, 'Good.  You are now healthy.'") === null
);
const shown: string[] = [];
const filter = new OutputFilter({ onHealth: (m) => shown.push(m.level.key) });
const out = filter.filter(`${heal}\r\n`);
check('health: a heal line reaches the readout', shown.join() === 'bad-off', shown.join());
filter.filter('Kate heals you.  You are now healthy.\r\n');
check("health: someone else's heal", shown.at(-1) === 'healthy', shown.join());
check('health: and still shows', out.includes('tranquil mist'));
const drawn = (raw: string) => matchHealthLine(stripAnsi(raw), raw)?.level;
check(
  "health: the game's color",
  drawn('You are \x1b[1;33mnot too bad\x1b[0m.')?.mudColor === 'brightYellow'
);
check(
  'health: a 256-color one',
  drawn('\x1b[38;5;208mYou are now not feeling well.\x1b[0m')?.mudColor === '#ff8700'
);
check('health: drawn plain, shown plain', drawn('You are healthy.')?.mudColor === 'foreground');
const two = drawn('You are \x1b[32mvery \x1b[1;32mhealthy\x1b[0m.');
check(
  'health: words in two colors',
  two?.mudColors?.map((s) => s.text + s.color).join() === 'very green,healthybrightGreen',
  JSON.stringify(two)
);
check('not JSON', parseGmcpVitals('hp 10') === null);

if (failures === 0) console.log('PASS — GMCP vitals (Char.Vitals into status bar levels)');
else process.exit(1);
