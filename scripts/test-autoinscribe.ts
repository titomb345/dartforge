/**
 * /autoinscribe: drives the loop with the real lines of inscribing and
 * invoking (session log, Dec 26 2026) behind an ActionBlocker, as App.tsx
 * wires them: when each step goes out, what a refusal leads to, when it stops.
 *
 * Usage: npx tsx scripts/test-autoinscribe.ts
 */
import { ActionBlocker } from '../src/lib/actionBlocker';
import { AutoInscriber, HIT_WAIT, QUIET_TIMEOUT } from '../src/lib/autoInscriber';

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
check('nor right after', hear(...WRITTEN, "You're quite distracted.", RECOVERING[0]), []);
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
check('and invokes like any other', hear(...WRITING, ...WRITTEN, RECOVERING[2]), ['invoke yb !']);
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

// Another spell while a scroll is under way
const NO_SUCH = (spell: string) => `You don't have a scroll of ${spell}.`;
start();
hear(READY, WRITING[0], WRITING[1]);
begin('ob');
check('switched while writing: nothing goes out into it', sent, []);
check('the scroll written is the one invoked', hear(...WRITING.slice(3), ...WRITTEN, READY), [
  'invoke yb !',
]);
check('then the new spell', hear(...INVOKING, ...INVOKED, READY), ['inscribe ob 250']);
check('and its own scroll', hear(...WRITING, ...WRITTEN, READY), ['invoke ob !']);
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

process.exit(failed);
