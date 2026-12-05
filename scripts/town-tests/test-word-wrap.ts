/**
 * Word wrap for the game screen (src/lib/wordWrap.ts): long lines break
 * between words at the wrap column, colors take no width, and the state
 * carries across the chunks text arrives in.
 *
 *   npx tsx scripts/town-tests/test-word-wrap.ts
 */
import { newWrapState, wrapChunk } from '../../src/lib/wordWrap';

let failures = 0;
function check(label: string, got: string, want: string) {
  if (got !== want) {
    failures++;
    console.log(`FAIL ${label}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`);
  }
}
const wrap = (text: string, width: number) => wrapChunk(text, width, newWrapState());

check('short line untouched', wrap('You are hungry.\r\n', 20), 'You are hungry.\r\n');
check('off leaves everything', wrap('a'.repeat(50) + ' b', 0), 'a'.repeat(50) + ' b');
check(
  'breaks between words',
  wrap('Enter your Character Name or Email Address', 20),
  // The space that lands on the column ends the line instead of starting the next
  'Enter your Character\r\nName or Email \r\nAddress'
);
check('a space at the column ends the line', wrap('aaaa bbbb cccc', 9), 'aaaa bbbb\r\ncccc');
check(
  'colors take no width',
  wrap('\x1b[1;32mgreen\x1b[0m words here', 11),
  '\x1b[1;32mgreen\x1b[0m words\r\nhere'
);
check('a word longer than the line is cut', wrap('abcdefghij', 4), 'abcd\r\nefgh\r\nij');
check('newlines restart the count', wrap('aaaa\r\nbbbb cc', 7), 'aaaa\r\nbbbb cc');

// Across chunks: the column carries over
const state = newWrapState();
const a = wrapChunk('The quick brown ', 15, state);
const b = wrapChunk('fox jumps over', 15, state);
check('chunks: first part', a, 'The quick brown\r\n');
check('chunks: second part', b, 'fox jumps over');

// A color code split between chunks still takes no width
const s2 = newWrapState();
const p1 = wrapChunk('ab \x1b[3', 6, s2);
const p2 = wrapChunk('1mcd ef', 6, s2);
check('split color code', p1 + p2, 'ab \x1b[31mcd \r\nef');

if (failures === 0) console.log('PASS — word wrap (between words, colors free, across chunks)');
else process.exit(1);
