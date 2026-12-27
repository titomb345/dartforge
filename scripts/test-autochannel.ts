/** /autochannel: what it sends and when, what it counts, and when it ends. */
import { AutoChannel, channelWords, sanitizeChannelConfig } from '../src/lib/autoChannel';
import { findAuraLevel } from '../src/lib/auraPatterns';
import { channelAdds, sayStored, SCINT } from '../src/lib/storedAura';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// A clock of its own
let now = 1_000_000;
let timers: { at: number; run: () => void }[] = [];
const g = globalThis as unknown as Record<string, unknown>;
Date.now = () => now;
g.setTimeout = (run: () => void, ms: number) => {
  const t = { at: now + ms, run };
  timers.push(t);
  return t;
};
g.clearTimeout = (t: unknown) => (timers = timers.filter((x) => x !== t));
const pass = (seconds: number) => {
  const end = now + seconds * 1000;
  for (;;) {
    const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!next) break;
    timers = timers.filter((t) => t !== next);
    now = next.at;
    next.run();
  }
  now = end;
};

const make = (config = {}) => {
  const ch = new AutoChannel();
  const w = { aura: 'violet', sent: [] as string[], said: [] as string[], saved: 0 };
  ch.aura = () => findAuraLevel(w.aura);
  ch.castCost = () => 1000;
  ch.onConfigChange = (c) => void (w.saved = c.stored);
  ch.configure(sanitizeChannelConfig({ item: 'pearl', ...config }));
  const type = (cmd: string) => {
    w.sent.push(cmd);
    ch.noteSent(cmd);
  };
  const start = () =>
    ch.start(
      async (cmd) => type(cmd),
      (m) => w.said.push(m)
    );
  return { ch, w, type, start };
};
const OK = 'You channel power to pearl.';
const one = channelAdds(17, findAuraLevel('violet'));

{
  const { ch, w, start } = make({ goal: 0.25 });
  start();
  same(w.sent, ['channel 17 pearl'], 'starts at once');
  same(ch.processServerLine('A bird sings.'), false, 'other lines stay');
  same(ch.processServerLine(OK), true, 'its own channel is kept off the screen');
  same(Math.round(ch.getState().stored), Math.round(one), 'and counted');
  same(w.saved, ch.getState().stored, 'and saved');
  pass(29);
  same(w.sent.length, 1, 'it waits');
  pass(1);
  same(w.sent.length, 2, 'then channels again');
  ch.processServerLine(OK);
  pass(30);
  ch.processServerLine(OK);
  same([ch.getState().active, w.said.at(-1)?.includes('done')], [false, true], 'done at the goal');
  pass(300);
  same(w.sent.length, 3, 'and quiet from then on');
  start();
  same([ch.getState().active, w.sent.length], [false, 3], 'full enough already');
}
{
  // What the player does counts too, and shows
  const { ch, type } = make();
  type('channel 17 my pearl');
  same(ch.processServerLine(OK), false, 'a channel by hand is shown');
  same(Math.round(ch.getState().stored), Math.round(one), 'and counted');
  type('channel 17 jane');
  ch.processServerLine('You channel power to Jane.');
  same(Math.round(ch.getState().stored), Math.round(one), 'not into the pearl');
  type('discharge pearl');
  ch.processServerLine('You feel some power enter you.');
  same(ch.getState().stored, 0, 'a discharge empties it');
  type('channel 17 pearl');
  ch.processServerLine('None of the power got outside your head.');
  same(ch.getState().stored, 0, 'nothing arrived');
  ch.processServerLine(OK);
  same(ch.getState().stored, 0, 'somebody else, or an old answer');
}
{
  const { ch, w, start } = make({ stored: 500 });
  start();
  ch.processServerLine('You appear to have no aura.');
  w.aura = 'none';
  ch.vitalsChanged();
  pass(20);
  same([w.sent.length, ch.getState().waiting], [1, true], 'out of aura: waits');
  w.aura = 'dim red';
  ch.vitalsChanged();
  same(w.sent.length, 2, 'goes on as some comes back');
  for (let i = 0; i < 3; i++) {
    same(
      ch.processServerLine('You channel power to pearl but some dissipates.'),
      false,
      'waste is shown'
    );
    pass(30);
  }
  same([ch.getState().active, w.said.at(-1)?.includes('full')], [false, true], 'full');
  same(ch.getState().stored, 500, 'what was wasted is not counted');
}
{
  const { ch, w, start } = make({ auraTarget: 'violet' });
  w.aura = 'indigo';
  start();
  same(w.sent.length, 0, 'waits for the aura it was given');
  w.aura = 'intense violet';
  ch.vitalsChanged();
  same(w.sent.length, 1, 'and goes');
  ch.processServerLine('You cannot channel to pearl.');
  same(ch.getState().active, false, 'a wrong name ends it');
  start();
  ch.reset();
  pass(300);
  same([ch.getState().active, w.sent.length], [false, 2], 'a lost connection ends it');
}
{
  const { ch, start } = make({ goal: 5, stored: 2 * SCINT });
  start();
  for (let i = 0; i < 4; i++) {
    ch.processServerLine(OK);
    pass(30);
  }
  const [short, about] = channelWords(ch.getState(), 1000);
  same(short, '2.7/5 casts', 'on the chip');
  same(
    /about 2\.4 scints, enough for 2\.7 powercasts, about \d+ min left/.test(about),
    true,
    about
  );
  same(channelWords(ch.getState(), 0)[0], '2.4 scints', 'without a spell casting count');
  ch.updateConfig({ item: 'orb' });
  same(ch.getState().stored, 0, 'another focus');
}
same(sayStored(SCINT, 0), 'about 1 scint', 'one');
same(sanitizeChannelConfig({ power: 'x', stored: -4 } as never).stored, 0, 'a broken file');

if (failures) {
  console.error(`${failures} of ${checks} failed`);
  process.exit(1);
}
console.log(`PASS — ${checks} checks: /autochannel`);
process.exit(0);
