/** "What can I write?" for the commands and scripts of aliases, triggers, timers and macros */

import type { HelpRow } from '../components/SyntaxHelpTable';
import type { BodyKind } from './automationPreview';

const NAMES: HelpRow[] = [
  { token: '$me  $Me', desc: 'Your character: bill, Bill' },
  {
    token: '$anything',
    desc: 'A variable of yours, set with /var or in the Variables panel',
    example: '/var foe goblin  then  kill $foe',
  },
];

const MATCHED: Record<BodyKind, HelpRow[]> = {
  alias: [
    { token: '$1 .. $9', desc: 'The words typed after it', example: 'gt sword  →  $1 is sword' },
    { token: '$*', desc: 'Everything typed after it' },
    { token: '$-', desc: 'All of that but the last word' },
    { token: '$!', desc: 'Only the last word' },
    {
      token: '$opposite1 .. 9',
      desc: 'The opposite of a direction typed',
      example: 'door n  →  $opposite1 is s',
    },
  ],
  trigger: [
    { token: '$line', desc: 'The whole line' },
    { token: '$0', desc: 'The part of it that matched' },
    {
      token: '$1 .. $9',
      desc: 'What each ( ) in a regex found',
      example: '(\\w+) tells you  →  $1 is who',
    },
  ],
  timer: [],
  macro: [],
};

export function commandHelp(kind: BodyKind, separator: string): HelpRow[] {
  return [
    ...MATCHED[kind],
    ...NAMES,
    {
      token: 'a new line',
      desc: `The next command. ${separator} does the same on one line`,
      example: `wear moneybag${separator}say balance`,
    },
    { token: `\\${separator}`, desc: `Just ${separator}, not a new command` },
    {
      token: '/delay 1500',
      desc: 'Wait, in thousandths of a second',
      example: '/delay 1500 is a second and a half',
    },
    { token: '/echo text', desc: 'Show it to yourself. The game does not get it' },
    { token: '/spam 5 command', desc: 'The same command 5 times (1000 at most)' },
    { token: '/var name value', desc: 'Set a variable (/var -g for all characters)' },
    { token: '/convert 3ri 5dn', desc: 'What coins are worth' },
    { token: 'another alias', desc: 'Aliases work here too' },
  ];
}

export function scriptWords(kind: BodyKind): HelpRow[] {
  const own: Record<BodyKind, HelpRow[]> = {
    alias: [
      { token: '$1 .. $9', desc: 'The words typed after it' },
      { token: 'args', desc: 'Everything typed after it' },
      { token: 'argList', desc: 'The same as a list of words' },
    ],
    trigger: [
      { token: '$line', desc: 'The whole line' },
      { token: '$0', desc: 'The part of it that matched' },
      { token: '$1 .. $9', desc: 'What each ( ) in a regex found' },
    ],
    timer: [],
    macro: [],
  };
  return [...own[kind], { token: '$me  $Me', desc: 'Your character: bill, Bill' }];
}
