/**
 * /autoinscribe: drives the loop with the real lines of inscribing and
 * invoking (session log, Dec 26 2026) behind an ActionBlocker, as App.tsx
 * wires them: when each step goes out, what a refusal leads to, when it stops.
 *
 * Usage: npx tsx scripts/test-autoinscribe.ts
 */
import { ActionBlocker } from '../src/lib/actionBlocker';
import { findAuraLevel } from '../src/lib/auraPatterns';
import {
  AutoInscriber,
  HIT_WAIT,
  QUIET_TIMEOUT,
  sanitizeInscriberConfig,
} from '../src/lib/autoInscriber';

// The timer is run by hand
let nextTimer = 0;
const pending = new Map<number, { fn: () => void; ms: number }>();
globalThis.setTimeout = ((fn: () => void, ms: number) => {
  pending.set(++nextTimer, { fn, ms });
  return nextTimer;
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((id: number) => void pending.delete(id)) as typeof clearTimeout;
const quiet = (ms = QUIET_TIMEOUT) => {
  for (const [id, t] of [...pending]) {
    if (t.ms !== ms) continue;
    pending.delete(id);
    t.fn();
  }
};

let failed = 0;
function check(what: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` (${JSON.stringify(got)})`}`);
  if (!ok) failed = 1;
}

const blocker = new ActionBlocker();
const loop = new AutoInscriber();
let sent: string[] = [];
let said: string[] = [];
const hear = (...lines: string[]) => {
  sent = [];
  for (const text of lines) {
    if (blocker.blocked && blocker.processServerLine(text)) blocker.flush();
    loop.processServerLine(text);
  }
  return sent;
};
function start(language: string | null = null) {
  loop.reset();
  blocker.reset();
  said = [];
  begin('yb', language);
}
function begin(spell: string, language: string | null = null) {
  sent = [];
  loop.start(
    spell,
    spell,
    250,
    async (cmd) => void sent.push(cmd),
    (msg) => said.push(msg),
    (key, label) => blocker.block({ key, label, pattern: /(?!)/ }),
    () => blocker.blocked,
    language
  );
}
const READY = "You're bright-eyed and bushy-tailed.";
const RECOVERING = [
  "You're off balance.",
  "You're somewhat distracted.",
  "You're a bit off balance.",
];
const WRITING = [
  'You begin your inscription.',
  'You continue writing.',
  "You're quite distracted.",
  'You continue writing.',
  'You find the inscription process somewhat challenging.',
];
const WRITTEN = [
  'As you inscribe the last word, power infuses the scroll!',
  'You have written a below average quality scroll of yellow_bolt.',
];
const INVOKING = [
  'Runes flare and vanish as you incant from your scroll in magic.',
  'You continue incanting in magic.',
];
const INVOKED = [
  'You finish the incantation and the spell fades from your scroll.',
  'You think you did it right.',
  "You're off balance.",
];
const NOT_BLANK = 'You need to be holding a blank scroll to inscribe.';

start();
check('asks how concentration is', sent, ['conc']);
check('writes once it is there', hear(READY), ['inscribe yb 250']);
check('and holds what is typed meanwhile', blocker.blocked, true);
check('nothing while writing', hear(...WRITING), []);
check('asks once it is written', hear(...WRITTEN), ['conc']);
check('and does not invoke yet', hear("You're quite distracted.", RECOVERING[0]), []);
check('typing is free again', blocker.blocked, false);
check('not yet at "somewhat distracted"', hear(RECOVERING[1]), []);
check('invokes from "a bit off balance"', hear(RECOVERING[2]), ['invoke yb !']);
check('and only once', hear(READY), []);
check(
  'nothing until that is over and rested from',
  hear(...INVOKING, ...INVOKED, ...RECOVERING),
  []
);
check('one scroll done', loop.cycleCount, 1);
check('and starts over', hear(READY), ['inscribe yb 250']);
loop.setPower(300, () => {});
hear(...WRITING, ...WRITTEN, READY, ...INVOKING, ...INVOKED);
check('a new power counts from the next scroll', hear(READY), ['inscribe yb 300']);

start();
hear(READY);
check('a written scroll in hand is invoked first', hear(NOT_BLANK), ['invoke yb !']);
check('and it goes on from there', hear(...INVOKING, ...INVOKED, READY), ['inscribe yb 250']);

// The written scroll is gone
start();
hear(READY, ...WRITING, ...WRITTEN, RECOVERING[2]);
check('nothing to invoke: asks how concentration is', hear('What ?'), ['conc']);
check('since writing needs all of it', hear(RECOVERING[2]), []);
check('then writes', hear(READY), ['inscribe yb 250']);

start();
hear(READY, NOT_BLANK);
check('no scroll at all: nothing more', hear('What ?', READY), []);
check('it stops', loop.active, false);
check(
  'and says why',
  said.at(-1),
  '[Autoinscribe: stopped after 0 scrolls, no scroll in your hands to use]'
);

for (const [line, why] of [
  ['Your concentration is broken and the spell misfires.', 'your concentration was broken'],
  ['The spell critically fails!  You feel less healthy.', 'the spell critically failed'],
  ['You fall unconscious!', 'you fell unconscious'],
]) {
  start();
  hear(READY, ...WRITING, ...WRITTEN, READY, INVOKING[0]);
  hear(line);
  check(`stops: ${why}`, [loop.active, said.at(-1)?.includes(why)], [false, true]);
}

// In a language (the game's own words, and its refusal)
start('spyder');
check('writes in spyder', hear(READY), ['inscribe yb 250 in spyder']);
hear(...WRITING, ...WRITTEN);
check('and invokes like any other', hear(RECOVERING[2]), ['invoke yb !']);
hear('Runes flare and vanish as you incant from your scroll in spyder.');
hear('You continue incanting in spyder.', READY, ...INVOKED);
check('in spyder again', hear(READY), ['inscribe yb 250 in spyder']);
loop.setLanguage(null, () => {});
hear(...WRITING, ...WRITTEN, READY, ...INVOKING, ...INVOKED);
check('until told otherwise', hear(READY), ['inscribe yb 250']);
start('fuzzy');
hear(READY, 'You cannot understand fuzzy well enough to inscribe a scroll.');
check('a language not known: stops', [loop.active, blocker.blocked], [false, false]);
check('and says so', said.at(-1)?.includes("you don't know fuzzy well enough"), true);

// "Bright-eyed" from before what the invoke took
start();
hear(READY, ...WRITING, ...WRITTEN, READY);
check(
  'a "full" from before the hit does not count',
  hear(...INVOKING, ...INVOKED.slice(0, 2), READY),
  []
);
check('nor while it comes back', hear(...RECOVERING), []);
check('the next one does', hear(READY), ['inscribe yb 250']);
hear(...WRITING, ...WRITTEN, READY, ...INVOKING, ...INVOKED.slice(0, 2), READY);
sent = [];
quiet(HIT_WAIT);
check('nothing taken: asks soon', sent, ['conc']);
check('and goes on', hear(READY), ['inscribe yb 250']);

// A long spell: concentration is back before the scroll is written, and said only once
const LONG = [...WRITING.slice(0, 4), ...RECOVERING, 'You continue writing.', READY];
start();
hear(READY);
check('a long spell: nothing goes out into the writing', hear(...LONG, WRITING[4]), []);
check('asks as soon as it is written', hear(...WRITTEN), ['conc']);
check('and invokes', hear(READY), ['invoke yb !']);
check('and holds what is typed meanwhile', blocker.blocked, true);
check('then goes on as ever', hear(...INVOKING, ...INVOKED, ...RECOVERING), []);
check('with the next scroll', hear(READY), ['inscribe yb 250']);
start();
hear(READY, ...LONG.slice(0, -2));
check('"a bit off balance" by then will do', hear(...WRITTEN, RECOVERING[2]), [
  'conc',
  'invoke yb !',
]);
start();
hear(READY, ...LONG.slice(0, -3));
hear(...WRITTEN);
check('"somewhat distracted" will not', hear(RECOVERING[1]), []);
check('until it is better', hear(RECOVERING[2]), ['invoke yb !']);
start();
hear(READY, ...LONG);
begin('ob');
check('another spell meanwhile: the long one is still invoked', hear(...WRITTEN, READY), [
  'conc',
  'invoke yb !',
]);
start();
hear(READY, ...LONG);
blocker.enqueue('cast lg');
check('a spell typed meanwhile goes first', hear(...WRITTEN), []);
blocker.reset();
check('and after it, how is concentration', hear('You think you did it right.'), ['conc']);
check('and the scroll', hear(READY), ['invoke yb !']);

// Another spell while a scroll is under way
const NO_SUCH = (spell: string) => `You don't have a scroll of ${spell}.`;
start();
hear(READY, WRITING[0], WRITING[1]);
begin('ob');
check('switched while writing: nothing goes out into it', sent, []);
hear(...WRITING.slice(3), ...WRITTEN);
check('the scroll written is the one invoked', hear(READY), ['invoke yb !']);
check('then the new spell', hear(...INVOKING, ...INVOKED, READY), ['inscribe ob 250']);
hear(...WRITING, ...WRITTEN);
check('and its own scroll', hear(READY), ['invoke ob !']);
begin('yb');
check('switched while invoking: nothing goes out into it', sent, []);
check('then the new spell too', hear(...INVOKING, ...INVOKED, READY), ['inscribe yb 250']);
hear(...WRITING, ...WRITTEN);
begin('ob');
check('switched between the two', [sent, hear(READY)], [['conc'], ['invoke yb !']]);
// Stopped with a written scroll in hand, then another spell
start();
hear(READY, ...WRITING, ...WRITTEN);
loop.stop();
begin('ob');
check('stopped halfway: the written scroll first', hear(READY, NOT_BLANK), [
  'inscribe ob 250',
  'invoke yb !',
]);
check('and on with the new one', hear(...INVOKING, ...INVOKED, READY), ['inscribe ob 250']);
hear(...WRITING, ...WRITTEN);
loop.stop();
begin('jne');
hear(READY, NOT_BLANK);
check('that scroll gone meanwhile: one of the new spell?', hear(NO_SUCH('ob')), ['invoke jne !']);
hear(NO_SUCH('jne'), READY);
check('if not, it stops', loop.active, false);

// Another spell under way when concentration is back
start();
hear(READY, ...WRITING, ...WRITTEN);
blocker.block({ key: 'cast', label: 'Casting', pattern: /^cast /i });
check('does not break into another action', hear(READY, 'You continue casting.'), []);
blocker.reset();
check('asks again after it', hear('You think you did it right.'), ['conc']);
check('and goes on where it was', hear(READY), ['invoke yb !']);

// Concentration that never dropped is never announced
start();
hear(READY, ...WRITING, ...WRITTEN);
sent = [];
quiet();
check('asks after a minute without a word', sent, ['conc']);
check('and goes on', hear(READY), ['invoke yb !']);
loop.stop((m) => said.push(m));
check(
  'off',
  [loop.active, said.at(-1), pending.size],
  [false, '[Autoinscribe: stopped after 0 scrolls]', 0]
);

// With an aura set, each writing waits for it; invoking does not
const level = (name: string) => findAuraLevel(name)!;
let aura = level('violet');
loop.aura = () => aura;
let saved: unknown = null;
loop.onConfigChange = (c) => (saved = c);
loop.updateConfig({ auraTarget: 'violet' });
check('the aura is kept', saved, { auraTarget: 'violet' });
start();
check(
  'and said at the start',
  said[0].endsWith(', waits for a violet aura before each scroll]'),
  true
);
check('writes with the aura there', hear(READY), ['inscribe yb 250']);
aura = level('indigo');
hear(...WRITING, ...WRITTEN);
check('invokes without it', hear(READY), ['invoke yb !']);
said = [];
check('does not write without it', hear(...INVOKING, ...INVOKED, READY), []);
check('says what it waits for', said.at(-1), '[Autoinscribe: waiting for a violet aura]');
check('and shows it', loop.getState().waitingForAura, true);
check('typing is free meanwhile', blocker.blocked, false);
aura = level('dim violet');
loop.vitalsChanged();
check('closer is not there', sent, []);
hear(READY);
check('says so only once', said.length, 1);
sent = [];
quiet();
check('a minute without a word: looks at the score', [sent, pending.size], [['score'], 1]);
aura = level('intense violet');
sent = [];
loop.vitalsChanged();
check('writes when it is back, or better', sent, ['inscribe yb 250']);
loop.vitalsChanged();
check('and only once', sent.length, 1);

// Something else took concentration while it waited
aura = level('indigo');
hear(...WRITING, ...WRITTEN, READY, ...INVOKING, ...INVOKED, READY);
hear("You're off balance.");
aura = level('violet');
sent = [];
loop.vitalsChanged();
check('aura back, concentration not: nothing yet', sent, []);
check('then both', hear(READY), ['inscribe yb 250']);

// Another action under way when it is back
aura = level('indigo');
hear(...WRITING, ...WRITTEN, READY, ...INVOKING, ...INVOKED, READY);
blocker.block({ key: 'cast', label: 'Casting', pattern: /^cast /i });
aura = level('violet');
sent = [];
loop.vitalsChanged();
check('does not break into another action for it', sent, []);
blocker.reset();
check('but asks after it', hear('You think you did it right.'), ['conc']);

// Told by a line of the game, not known at all, and switched off while it waits
start();
aura = level('indigo');
hear(READY);
aura = level('violet');
check('a line that tells is enough', hear('Your aura appears to be violet.'), ['inscribe yb 250']);
start();
loop.aura = () => null;
check('not known: waits', hear(READY), []);
loop.updateConfig({ auraTarget: null });
check('switched off: goes on at once', [sent, saved], [['inscribe yb 250'], { auraTarget: null }]);
hear('Your aura is too weak.');
check(
  'too little for the spell: stops and says why',
  [loop.active, said.at(-1)],
  [false, '[Autoinscribe: stopped after 0 scrolls, your aura was too weak]']
);
check('what was saved badly is no aura', sanitizeInscriberConfig({ auraTarget: 'plaid' }), {
  auraTarget: null,
});

process.exit(failed);
