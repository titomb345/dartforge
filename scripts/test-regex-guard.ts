/** Regexes that would keep the window busy for good are told from those that are fine */
import { expandInput } from '../src/lib/aliasEngine';
import { draftOf, whyNot } from '../src/lib/automationDraft';
import { newAlias, newTrigger } from '../src/lib/automationItems';
import { leftOut, patternError, regexError } from '../src/lib/automationList';
import { canFreeze } from '../src/lib/regexGuard';
import { matchTriggers } from '../src/lib/triggerEngine';
import type { Trigger } from '../src/types/trigger';

let checks = 0;
let failures = 0;
function check(what: string, ok: boolean) {
  checks++;
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
}

const FREEZE = [
  '^(\\w+\\s?)+$',
  '(.*)*word',
  '(a+)+b',
  '^(a|a)*$',
  '^(a|ab|b)*c',
  '(\\w|\\d)+\\.$',
  '^([a-z]+)*!$',
  '^(?:(?:a*)*)*b',
  '^(.+)+ arrives\\.$',
  'You see (\\w+\\s*)+\\.$',
  '^((\\w+ ?)+), (.*) says',
  '^(?<name>\\w+,?)+$',
  '((((a*)*)*)*)*b',
  '^\\[(.*,?)*\\]$',
  '(.*?)*?x',
  '^(\\s*\\S+\\s*)+;$',
  `${'a?'.repeat(30)}${'a'.repeat(30)}`,
];
const FINE = [
  "(\\w+) tells you, '(.+)'",
  '^(.*) (.*) (.*) gives you (.*)\\.$',
  '^(.*), (.*), (.*), (.*), (.*) and (.*)$',
  '^You (?:get|take) (.+) from (.+)\\.$',
  '^(\\w+)(, \\w+)* and \\w+ arrive\\.$',
  '^(\\w+ )+$',
  '(\\w+\\s?)+',
  '^(?:north|south|east|west)+$',
  '^\\s*(\\S+)\\s+(\\S+)\\s+(\\S+)\\s+(\\S+)\\s+(\\S+)$',
  '.*.*.*x',
  '[\\])(*+]+(?=\\))(?<!x)\\u0041\\x41{2,3}\\/',
  '(["\']).*?\\1',
  '',
];
for (const pattern of FREEZE) check(`refused: ${pattern}`, canFreeze(pattern));
for (const pattern of FINE) check(`fine: ${pattern}`, !canFreeze(pattern));

const line = `${'word '.repeat(15)}!`;
const bad = '^(\\w+\\s?)+$';
const trigger = (more: Partial<Trigger>): Trigger => ({
  ...{ ...newTrigger(), id: JSON.stringify(more), pattern: 'word', body: 'look' },
  ...more,
});
const saved = trigger({ pattern: bad, matchMode: 'regex' });
const endless = trigger({ multiLine: true, endPattern: bad });

// One saved before is left out, the others go on
check(
  'a line is matched without it',
  matchTriggers(line, line, [saved, trigger({})]).matches.length === 1
);
check(
  'nor is it asked for the last line',
  matchTriggers(line, line, [endless]).matches.length === 0
);
const alias = { ...newAlias(), id: 'a', pattern: bad, matchMode: 'regex' as const, body: 'look' };
const sent = expandInput(line, [alias]).commands;
check('an alias neither', sent.length === 1 && 'text' in sent[0] && sent[0].text === line);

check(
  'only enabled regexes are told of',
  leftOut([
    saved,
    endless,
    trigger({ pattern: bad }),
    { ...saved, id: 'off', enabled: false },
    trigger({ pattern: '(', matchMode: 'regex' }),
  ]).length === 2
);
check('the list says why', !!patternError('trigger', saved)?.includes('freeze'));
check('an invalid one is still told as such', !!regexError('(')?.includes('not valid'));
for (const [kind, item] of [
  ['trigger', saved],
  ['trigger', endless],
  ['alias', alias],
] as const)
  check(`no saving: ${item.id}`, whyNot(kind, draftOf(item, 'global', true, null), null) !== null);

console.log(`${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exit(1);
