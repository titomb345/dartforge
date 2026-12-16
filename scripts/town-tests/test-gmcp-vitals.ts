/**
 * The game's GMCP Char.Vitals read into the status bar's readings
 * (src/lib/gmcpVitals.ts): the messages below are as the beta server sent them on
 * Dec 4 2026, and every reading must land on the level the game's own text
 * for it gives.
 *
 *   npx tsx scripts/town-tests/test-gmcp-vitals.ts
 */
import { parseGmcpVitals } from '../../src/lib/gmcpVitals';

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

check(
  'unknown wording is left out',
  parseGmcpVitals('{ "health": "glowing" }')?.health === undefined
);
check('not JSON', parseGmcpVitals('hp 10') === null);

if (failures === 0) console.log("PASS — GMCP vitals (Char.Vitals into status bar levels)");
else process.exit(1);
