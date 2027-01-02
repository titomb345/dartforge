/** The note with a skill's new count stands under the game's line (OutputFilter.noteUnder) */
import { OutputFilter } from '../src/lib/outputFilter';
import { OutputProcessor } from '../src/lib/outputProcessor';
import { matchSkillLine } from '../src/lib/skillPatterns';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

/** The chunks as the client takes them in, one after the other, and the lines on the screen */
function screen(chunks: string[], gag = /^$/): string[] {
  const processor = new OutputProcessor();
  processor.registerMatcher(matchSkillLine);
  const filter = new OutputFilter({
    onLine: (line) => (gag.test(line) ? { gag: true, highlight: null } : undefined),
  });
  let shown = '';
  for (const chunk of chunks) {
    for (const match of processor.processChunk(chunk)) {
      const about = 'skill' in match ? match.skill : match.type;
      filter.noteUnder(match.line, `[${about}]\r\n`);
    }
    shown += filter.filter(chunk);
  }
  // eslint-disable-next-line no-control-regex
  return shown.replace(/\x1b\[[0-9;]*m/g, '').split('\r\n');
}

const improved = (skill: string) => `* You think your ${skill} skill has improved. *`;
const AIM = improved('aim blows');
const PARRY = improved('parry');

same(screen([`${AIM}\r\n`]), [AIM, '[aim blows]', ''], 'one improvement');
same(
  screen([`You hit.\r\n\x1b[1;36m${AIM}\r\n\x1b[0m${PARRY}\r\nYou miss.\r\n> `]),
  ['You hit.', AIM, '[aim blows]', PARRY, '[parry]', 'You miss.', ''],
  'several at once, each under its own line'
);
same(
  screen([`You hit.\r\n${AIM.slice(0, 20)}`, `${AIM.slice(20)}\r\nYou miss.\r\n`]),
  ['You hit.', AIM, '[aim blows]', 'You miss.', ''],
  'a line that comes in two pieces'
);
same(
  screen([`> ${AIM}\r\n(But you were mistaken.)\r\n`]),
  [AIM, '[aim blows]', '(But you were mistaken.)', '[mistake]', ''],
  'after a prompt, and taken back'
);
same(
  screen([`${AIM}\r\nYou miss.\r\n`], /improved/),
  ['[aim blows]', 'You miss.', ''],
  'the note is shown when its line is hidden'
);
same(
  screen([`${AIM}\r\n${AIM}\r\n`]),
  [AIM, '[aim blows]', AIM, '[aim blows]', ''],
  'twice the same'
);

console.log(failures ? `${failures} of ${checks} FAILED` : `PASS: ${checks} checks`);
process.exit(failures ? 1 : 0);
