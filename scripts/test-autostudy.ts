/**
 * Autostudy regression test — drives the AutoStudy loop with the real MUD
 * lines of a study (from session logs) behind an ActionBlocker, the way
 * App.tsx wires them, and checks when the next study goes out and when the
 * loop stops on its own.
 *
 * Usage: npx tsx scripts/test-autostudy.ts
 */
import { AutoStudy, NEXT_STUDY_DELAY, STUDY_START_TIMEOUT } from '../src/lib/autoStudy';
import { ActionBlocker } from '../src/lib/actionBlocker';
import { dispatchBuiltinCommand } from '../src/lib/builtinCommands';

// Run the loop's timers by hand so the test is instant, and know which
// delay each one was set for.
let nextTimer = 0;
let pending = new Map<number, { fn: () => void; ms: number }>();
globalThis.setTimeout = ((fn: () => void, ms: number) => {
  pending.set(++nextTimer, { fn, ms });
  return nextTimer;
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((id: number) => void pending.delete(id)) as typeof clearTimeout;
/** Fire the timers set for `ms` (the others stay pending). */
const fire = (ms: number) => {
  for (const [id, t] of [...pending]) {
    if (t.ms !== ms) continue;
    pending.delete(id);
    t.fn();
  }
};

let failed = 0;
function check(what: string, cond: boolean) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}`);
  if (!cond) failed = 1;
}

const START = "You study Tester's explanation of lirrin's_glow in the book.";
const MIDDLE = ['You reread a difficult passage.', 'The pages smudge a little bit.'];
const FINISH = 'You finish studying the book.';

const blocker = new ActionBlocker();
const sent: string[] = [];
const echoed: string[] = [];
const study = new AutoStudy();

/** The app's send: past a free blocker (blocking on "study"), else queued. */
async function send(cmd: string) {
  if (blocker.blocked) {
    blocker.enqueue(cmd);
    return;
  }
  const cat = blocker.shouldBlock(cmd);
  if (cat) blocker.block(cat);
  sent.push(cmd);
}

/** A server line: the blocker sees it first, then the loop (as in onLine). */
function line(text: string) {
  if (blocker.blocked && blocker.processServerLine(text)) {
    for (const cmd of blocker.flush().toSend) sent.push(cmd);
  }
  study.processServerLine(text);
}

function start(delaySeconds = 0, times = 0) {
  study.reset();
  blocker.reset();
  pending.clear();
  sent.length = 0;
  echoed.length = 0;
  study.start(
    'lg',
    "lirrin's_glow",
    delaySeconds,
    send,
    (msg) => void echoed.push(msg),
    () => (blocker.blocked ? (blocker.blockLabel ?? 'another action') : null),
    times
  );
}

/** The game's side of one whole study. */
function oneStudy() {
  line(START);
  MIDDLE.forEach(line);
  line(FINISH);
}

// --- The loop: study, finish, study again after the pause -----------------
start();
check('start sends the first study', sent.join('|') === 'study lg');
check('the study holds the blocker', blocker.blocked && blocker.blockType === 'study');
oneStudy();
check('the finish lets the blocker go', !blocker.blocked);
check('no second study before the pause', sent.length === 1);
fire(NEXT_STUDY_DELAY);
check('second study after the pause', sent.join('|') === 'study lg|study lg');
check('one study counted', study.getState().cycleCount === 1);
oneStudy();
fire(NEXT_STUDY_DELAY);
check('third study', sent.length === 3 && study.getState().cycleCount === 2);
line(START);
check(
  'a started study has no start timeout pending',
  ![...pending.values()].some((t) => t.ms === STUDY_START_TIMEOUT)
);

// --- Book too simple: this study finishes, then the loop stops ------------
start();
line(START);
line('You waste your time with this simple book.');
check('too simple: still running until the study ends', study.active);
line('You reread a difficult passage.');
line(FINISH);
fire(NEXT_STUDY_DELAY);
check('too simple: stopped after the study', !study.active && sent.length === 1);
check(
  'too simple: says why',
  echoed.some((m) => /too simple for you/.test(m))
);

// --- A teacher's book vanishes as the last study ends ---------------------
start();
line(START);
line("* You think your lirrin's_glow skill has improved. *");
line(FINISH);
line('Your spellbook shimmers and vanishes.');
fire(NEXT_STUDY_DELAY);
check('vanished book: no further study', !study.active && sent.length === 1);
check(
  'vanished book: says why',
  echoed.some((m) => /spellbook vanished/.test(m))
);

// --- The book falls apart --------------------------------------------------
start();
line("You study anonymous's explanation of heal_self in the book.");
line('The pages of the book disintegrate before your eyes!');
check('book fell apart: stopped', !study.active);

// --- Interrupted study -----------------------------------------------------
start();
line(START);
line('Your concentration is broken and you stop studying.');
fire(NEXT_STUDY_DELAY);
check('interrupted: stopped, nothing more sent', !study.active && sent.length === 1);
check('interrupted: the blocker let go', !blocker.blocked);

// --- No study starts (not holding the book) --------------------------------
start();
line('What ?');
fire(STUDY_START_TIMEOUT);
check('no study started: stopped', !study.active);
check(
  'no study started: says why',
  echoed.some((m) => /holding the book/.test(m))
);

// --- A slow study is not mistaken for one that never started --------------
start();
line(START);
fire(STUDY_START_TIMEOUT);
check('started study: the timeout does not stop it', study.active);

// --- Something else holds the blocker when a study ends -------------------
start();
line(START);
send('cast ! lg @200'); // typed during the study: queued
check('a typed cast is queued during the study', blocker.queueLength === 1);
line(FINISH); // the blocker releases the cast and blocks for it
check('the queued cast went out', sent[1] === 'cast ! lg @200' && blocker.blockType === 'cast');
fire(NEXT_STUDY_DELAY);
check(
  'the next study waits for the cast',
  sent.length === 2 && study.getState().phase === 'waiting'
);
check(
  'says what it waits for',
  echoed.some((m) => /waiting, casting in progress/.test(m))
);
line('Jane begins to incant a spell.');
check('still waiting on an unrelated line', sent.length === 2);
line('You finish the incantation.');
check('the study goes once the cast ends', sent[2] === 'study lg' && blocker.blockType === 'study');
line(START);
line(FINISH);
check('the loop carries on', study.getState().cycleCount === 2);

// --- Stopping by hand ------------------------------------------------------
start();
line(START);
study.stop((m) => void echoed.push(m));
check('stop: off', !study.active);
check(
  'stop: says the study under way finishes',
  /study under way still finishes/.test(echoed.at(-1) ?? '')
);
line(FINISH);
fire(NEXT_STUDY_DELAY);
check('stop: nothing more sent', sent.length === 1);

// --- Stopping between studies ---------------------------------------------
start();
oneStudy();
study.stop((m) => void echoed.push(m));
fire(NEXT_STUDY_DELAY);
check('stop in the pause: no study sent', sent.length === 1);
check('stop in the pause: counts the study', /stopped after 1 study\]/.test(echoed.at(-1) ?? ''));

// --- A wait between studies -----------------------------------------------
start(5);
check('delay: says the wait at start', /5 seconds between studies/.test(echoed[0] ?? ''));
oneStudy();
fire(NEXT_STUDY_DELAY);
check('delay: nothing after the short pause', sent.length === 1);
fire(5000);
check('delay: next study after 5 seconds', sent.join('|') === 'study lg|study lg');
study.setDelay(2, (m) => void echoed.push(m));
check('delay: changed while running', study.getState().delaySeconds === 2);
oneStudy();
fire(5000);
check('delay: the old wait no longer applies', sent.length === 2);
fire(2000);
check('delay: the new wait does', sent.length === 3);
study.setDelay(0, (m) => void echoed.push(m));
oneStudy();
fire(NEXT_STUDY_DELAY);
check('delay 0: back to the short pause', sent.length === 4);

// --- A number of studies ----------------------------------------------------
start(0, 3);
check('times: says how many at start', /lirrin's_glow, 3 studies\]/.test(echoed[0] ?? ''));
for (let i = 0; i < 2; i++) {
  oneStudy();
  fire(NEXT_STUDY_DELAY);
}
check('times: goes on until the last', study.active && sent.length === 3);
oneStudy();
check('times: off after the last', !study.active && pending.size === 0);
check('times: says so', /stopped after 3 studies, as many/.test(echoed.at(-1) ?? ''));

// What is typed: spell, wait, times
const typed = async (text: string) => {
  let got: unknown = 'usage';
  const ctx = {
    writeToTerm: () => {},
    sendCommandViaRef: async () => async () => {},
    autoLast: { get: () => null, set: () => {} },
    autoStudy: { start: (...a: unknown[]) => (got = [a[0], a[2], a[6]]) },
  } as unknown as Parameters<typeof dispatchBuiltinCommand>[1];
  await dispatchBuiltinCommand(`/autostudy ${text}`, ctx);
  return JSON.stringify(got);
};
for (const [text, want] of [
  ['dpd', '["dpd",0,0]'],
  ['dpd 5', '["dpd",5,0]'],
  ['dpd 0 20', '["dpd",0,20]'],
  ['dpd 1.5s 20', '["dpd",1.5,20]'],
  ['lg in book 2 10', '["lg in book",2,10]'],
  ['dpd 0 0', '"usage"'],
  ['dpd 0 2.5', '"usage"'],
]) {
  const got = await typed(text);
  check(`"/autostudy ${text}" (${got})`, got === want);
}

// --- Unconscious -----------------------------------------------------------
start();
line(START);
line('You fall unconscious!');
check('unconscious: stopped', !study.active);

process.exit(failed);
