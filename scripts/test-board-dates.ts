/**
 * The real dates on bulletin boards (lib/dartDate.ts, lib/boardDatePatterns.ts),
 * with lines of the game and the anchor of its own calendar help.
 */
import {
  convertDartmudDate,
  formatDate,
  queryDate,
  queryMonthName,
  queryYear,
  Reckoning,
} from '../src/lib/dartDate';
import { transformBoardDateLine } from '../src/lib/boardDatePatterns';

let failed = 0;
const is = (what: string, got: unknown, want: unknown) => {
  if (got === want) return;
  failed++;
  console.log(`FAIL ${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
};
const shown = (line: string) => transformBoardDateLine(line, line);

// "Saprise 444 is Yayoi 2276 AR" (help adachian calendar)
is(
  'Yayoi begins with Saprise',
  convertDartmudDate('Yay  1, 2276'),
  convertDartmudDate('Sap  1, 444')
);
is('Kisaragi is Wintersebb', convertDartmudDate('Kis  3, 2275'), convertDartmudDate('Web  3, 444'));
is('Satsuki is Greentide', convertDartmudDate('Sat  5, 2276'), convertDartmudDate('Grt  5, 444'));
is('Mutsuki is Wolfmoon', convertDartmudDate('Mut  5, 2275'), convertDartmudDate('Wlf  5, 444'));

// There and back again, for every day of seven years, in every calendar
const REAL = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
for (const r of [Reckoning.Common, Reckoning.Thorpian, Reckoning.Adachian]) {
  let wrong = '';
  for (let s = 1_640_995_200; s < 1_861_920_000; s += 14_400) {
    const game = `${queryMonthName(s, r, true)} ${queryDate(s, r)}, ${queryYear(s, r)}`;
    const d = new Date(s * 1000);
    const real = `${REAL[d.getMonth()]} ${String(d.getDate()).padStart(2, '0')}, ${d.getFullYear()}`;
    if (convertDartmudDate(game) !== real)
      wrong ||= `${game}: ${convertDartmudDate(game)}, not ${real}`;
  }
  is(`there and back (${formatDate(1_798_261_909, r)})`, wrong, '');
}

// Real dates stay as they are, October too; Octarine is still converted
is('October', shown(' 498 [Oct 15, 2026] October Reboot (Sindri)'), null);
is('August', shown(' 497 [Aug 15, 2026] August Reboot (Sindri)'), null);
is('Octarine', /2026|2027/.test(shown('   7 [Oct  2, 1749] Test') ?? ''), true);

// Every way a line can begin
const bry = convertDartmudDate('Bry  7, 589');
is('a note', shown('  29 [Bry  7, 589] One more (Lixen)'), `  29 [${bry}] One more (Lixen)`);
is('not read yet', shown(' *155 [Bry  7, 589] Test (Mazorn)'), ` *155 [${bry}] Test (Mazorn)`);
is('behind a prompt', shown('>    1 [Bry  7, 589] Lixen'), `>    1 [${bry}] Lixen`);
is('the arena', shown('[Bry  7, 589] Jnari challenged Dragon'), `[${bry}] Jnari challenged Dragon`);
is(
  'colors stay',
  transformBoardDateLine(
    '  29 [Bry  7, 589] One',
    '\x1b[1;32m  29\x1b[0m [\x1b[33mBry  7, 589\x1b[0m] One'
  ),
  `\x1b[1;32m  29\x1b[0m [${bry}] One`
);
is('no date', shown(' [RoE] Mazorn the spyder'), null);
is("somebody's words", shown("Kail says, '[Bry  7, 589] was the day'"), null);

if (failed > 0) process.exit(1);
console.log('board dates: all passed');
