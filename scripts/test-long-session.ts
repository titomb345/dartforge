/**
 * What must not grow or slow down while the client stays open for days.
 *
 *  1. The game screen speaks up at every line, but the component is only told
 *     when the player scrolls away from the newest line or back to it.
 *  2. The chat's name colors only learn from messages that are new, and give
 *     the same colors as learning the whole history again.
 *
 *   npx tsx scripts/test-long-session.ts
 */
import type { Terminal } from '@xterm/xterm';
import type { ChatMessage } from '../src/types/chat';
import { watchScrolledUp } from '../src/lib/terminalUtils';
import { firstNew, SpeakerColors } from '../src/lib/chatView';
import { variableReader } from '../src/lib/variableEngine';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

/** Repeatable random numbers (mulberry32) */
let seed = 4711;
function rnd(n: number): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
}

// --- 1. The game screen ------------------------------------------------------
{
  const active = { baseY: 0, viewportY: 0 };
  const heard = new Set<() => void>();
  const on = (fn: () => void) => {
    heard.add(fn);
    return { dispose: () => heard.delete(fn) };
  };
  const term = { buffer: { active }, onScroll: on, onWriteParsed: on } as unknown as Terminal;
  const told: boolean[] = [];
  const stop = watchScrolledUp(term, (up) => told.push(up));
  const line = (following: boolean) => {
    active.baseY++;
    if (following) active.viewportY = active.baseY;
    heard.forEach((fn) => fn());
  };
  for (let i = 0; i < 1000; i++) line(true);
  same(told, [], 'lines at the bottom tell nothing');
  active.viewportY -= 5;
  for (let i = 0; i < 1000; i++) line(false);
  same(told, [true], 'scrolled up is told once');
  for (let i = 0; i < 1000; i++) line(true);
  same(told, [true, false], 'back at the newest is told once');
  stop();
  same(heard.size, 0, 'nothing listens on');
}

// --- 2. Name colors ----------------------------------------------------------
{
  let id = 0;
  const say = (sender: string, isOwn = false): ChatMessage => ({
    id: id++,
    type: 'say',
    sender,
    message: 'hello',
    raw: '',
    timestamp: new Date(0),
    isOwn,
  });
  const [a, b, c, d] = ['Jane', 'John', 'Bob', 'Ann'].map((n) => say(n));
  same(firstNew([a, b, c], [a, b]), 2, 'one came in');
  same(firstNew([b, c, d], [a, b, c]), 2, 'one came in and the oldest went');
  same(firstNew([a, c], [a, b, c]), 2, 'one was deleted: nothing new');
  same(firstNew([a, { ...b }, c], [a, b, c]), 0, 'one was changed: all');
  same(firstNew([a, b, d], [a, b, c]), 0, 'the newest was deleted: all');
  same(firstNew([a, b], []), 0, 'the first time: all');

  for (let run = 0; run < 100; run++) {
    const quick = new SpeakerColors();
    const whole = new SpeakerColors();
    const people = 2 + rnd(25);
    let messages: ChatMessage[] = [];
    let fixed = new Map<string, string>();
    for (let step = 0; step < 60; step++) {
      const what = rnd(12);
      if (what < 8) messages = [...messages, say(`P${rnd(people)}`, rnd(6) === 0)];
      else if (what === 8) messages = messages.slice(1);
      else if (what === 9)
        messages = messages.map((m, i) => (i === 2 ? { ...m, sender: `Q${rnd(4)}` } : m));
      else if (what === 10) fixed = new Map([[`p${rnd(5)}`, '#ff0000']]);
      else fixed = new Map(fixed);
      quick.learn(messages, fixed);
      // (New objects: every message is new to it)
      whole.learn(
        messages.map((m) => ({ ...m })),
        fixed
      );
      const colors = (of: SpeakerColors) => messages.map((m) => of.of(m.sender));
      same(colors(quick), colors(whole), `run ${run}, step ${step}: the same colors`);
    }
  }
}

// A variable read by its name
const variable = (name: string, value: string, enabled = true) => ({
  id: name + value,
  name,
  value,
  enabled,
});
const read = variableReader([
  variable('Foe', 'off', false),
  variable('foe', 'an orc'),
  variable('FOE', 'a troll'),
  variable('gone', 'off', false),
] as Parameters<typeof variableReader>[0]);
same(
  [read('foe'), read('FOE'), read('gone'), read('none')],
  ['an orc', 'an orc', '', ''],
  'the first one that is on, in any case; else nothing'
);

console.log(`${checks - failures} of ${checks} checks passed`);
process.exit(failures > 0 ? 1 : 0);
