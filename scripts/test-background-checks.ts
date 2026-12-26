/**
 * Background check regression test: the app's own who / equip / alignment
 * checks against the real action blocker and output filter, wired the way
 * App.tsx and useTimerEngines wire them, with replies from a session log.
 * Checks that nothing they send is queued or reaches the screen, and that
 * the player's own copies of the same commands still do.
 *
 * Usage: npx tsx scripts/test-background-checks.ts
 */
import { ActionBlocker } from '../src/lib/actionBlocker';
import { BackgroundChecks } from '../src/lib/backgroundChecks';
import { OutputFilter } from '../src/lib/outputFilter';
import { stripAnsi } from '../src/lib/ansiUtils';

// A hand-driven clock, so the 5 s gag really runs out during an 11 s study
let now = 1_000_000;
let nextTimer = 0;
const timers = new Map<number, { fn: () => void; at: number }>();
Date.now = () => now;
globalThis.setTimeout = ((fn: () => void, ms = 0) => {
  timers.set(++nextTimer, { fn, at: now + ms });
  return nextTimer;
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((id: number) => void timers.delete(id)) as typeof clearTimeout;
function wait(ms: number) {
  now += ms;
  for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
    if (t.at > now || !timers.delete(id)) continue;
    t.fn();
  }
}

let failed = 0;
function check(what: string, cond: boolean) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}`);
  if (!cond) failed = 1;
}

const REPLIES: Record<string, string> = {
  who:
    '       Name                                     State\r\n' +
    '  [SR] Annie the human                          Vibrant\r\n' +
    '  We extrapolate that there are 16 players on.  Only 9 returned their census forms.\r\n' +
    '    Estimated active characters: 70 this month, 30 today.\r\n' +
    '  Ferdarchi was last renewed 6 days 23 hours 37 minutes 14 seconds ago.\r\n',
  'equip held': "upper left hand: a spellbook of [magic] Troy's_helping_hand\r\n",
  'show alignment': 'You firmly believe in war.\r\n',
};
const FINISH = 'You finish studying the book.\r\n';

function session() {
  const blocker = new ActionBlocker();
  const checks = new BackgroundChecks(() => blocker.blocked);
  const sent: string[] = [];
  let screen = '';
  let whoUpdates = 0;
  let loop: (() => void) | null = null;

  const release = (cmd: string) => {
    checks.noteSent(cmd);
    filter.noteEquipCommand(cmd);
    sent.push(cmd);
  };
  const send = (cmd: string) => {
    if (blocker.blocked) return blocker.enqueue(cmd);
    const cat = blocker.shouldBlock(cmd);
    if (cat) blocker.block(cat);
    release(cmd);
  };
  const filter = new OutputFilter({
    onWho: () => void whoUpdates++,
    onLine: (line) => {
      if (!blocker.processServerLine(line)) return undefined;
      for (const cmd of blocker.flush().toSend) release(cmd);
      checks.runDue();
      loop?.();
      return undefined;
    },
  });
  return {
    blocker,
    checks,
    sent,
    send,
    auto: {
      who: () =>
        checks.request('who', () => {
          filter.startWhoSync();
          send('who');
        }),
      equip: () =>
        checks.request('equip held', () => {
          filter.startEquipSync();
          send('equip held');
        }),
      alignment: () =>
        checks.request('show alignment', () => {
          filter.startAlignmentSync();
          send('show alignment');
        }),
    },
    mud: (text: string) => {
      screen += stripAnsi(filter.filter(text));
    },
    /** The game answers everything sent since `from`, in order. */
    answer(from: number) {
      for (const cmd of sent.slice(from)) if (REPLIES[cmd]) this.mud(REPLIES[cmd]);
    },
    onFree: (fn: () => void) => (loop = fn),
    screen: () => screen,
    whoUpdates: () => whoUpdates,
  };
}

{
  const s = session();
  s.auto.who();
  s.auto.equip();
  s.auto.alignment();
  s.answer(0);
  check('free: all three go out at once', s.sent.length === 3);
  check('free: nothing shows', s.screen().trim() === '');
}
{
  const s = session();
  s.send('study thh');
  s.auto.who();
  s.auto.equip();
  s.auto.alignment();
  wait(6000);
  s.auto.who();
  s.auto.equip();
  check('blocked: nothing sent, nothing queued', s.sent.length === 1 && !s.blocker.queueLength);
  wait(5000);
  // A practice loop that studies again on the very same line
  s.onFree(() => s.send('study thh'));
  s.mud(FINISH);
  check(
    'study ends: each goes out once, before the next study',
    s.sent.slice(1).sort().join() === 'equip held,show alignment,study thh,who' &&
      s.sent[s.sent.length - 1] !== 'who' &&
      s.blocker.queueLength === 0
  );
  s.answer(1);
  s.mud('You continue studying.\r\n');
  check('study ends: the replies stay hidden', !/Vibrant|Ferdarchi|hand:|war/.test(s.screen()));
  check('study ends: the who list still updates', s.whoUpdates() === 1);
  check('the study itself still shows', /finish studying[^]*continue studying/.test(s.screen()));
}
{
  const s = session();
  s.send('study thh');
  s.auto.who();
  s.auto.equip();
  s.auto.alignment();
  for (const cmd of ['who', 'equip held', 'show alignment']) s.send(cmd);
  wait(11000);
  s.mud(FINISH);
  s.answer(1);
  check('typed copies: each command goes out only once', s.sent.length === 4);
  check(
    'typed copies: their replies show',
    /Vibrant/.test(s.screen()) && /hand:/.test(s.screen()) && /war/.test(s.screen())
  );
}
{
  const s = session();
  s.send('study thh');
  s.auto.who();
  s.send('study thh');
  s.mud(FINISH);
  check('queued study: the check keeps waiting', s.sent.join() === 'study thh,study thh');
  s.mud(FINISH);
  check('queued study: it runs after that one', s.sent[2] === 'who');
}
{
  const s = session();
  s.send('study thh');
  s.auto.who();
  s.checks.reset();
  s.mud(FINISH);
  check('disconnect: what was due is forgotten', s.sent.length === 1);
}

{
  // The commands of one's own after login: once, not after each check
  let after = 0;
  const filter = new OutputFilter();
  filter.onLoginSynced = () => void after++;
  filter.startSync({ login: true });
  filter.endSync();
  filter.startWhoSync();
  filter.endSync();
  filter.startSync({ login: false });
  filter.endSync();
  check('commands after login are sent after the login only', after === 1);
}

// A summoning that never starts does not leave everything waiting
for (const line of [
  'You have already summoned your Starmail and Starplate!',
  'A suit of amber Starplate armor materializes around you!',
]) {
  const s = session();
  s.send('summon armor');
  s.send('l');
  s.mud('> You touch the pectoral on your chest.\r\n');
  const waited = s.sent.join() === 'summon armor';
  s.mud(`${line}\r\n`);
  check(`summon armor ends at "${line}"`, waited && s.sent.join() === 'summon armor,l');
}

process.exit(failed);
