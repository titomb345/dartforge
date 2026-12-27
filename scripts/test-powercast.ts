/**
 * Autopowercast regression test — drives the AutoPowercast loop with real
 * DartMUD wording taken from the session logs, on a fake clock, and checks
 * what it sends and when.
 *
 * The status bar trackers read each line before the loop does, the same
 * order as the app, so the loop sees the readings it would really see.
 *
 * Usage: npx tsx scripts/test-powercast.ts
 */
import {
  AutoPowercast,
  DEFAULT_POWERCAST_CONFIG,
  type AutoPowercastConfig,
  type Vitals,
} from '../src/lib/autoPowercast';
import { CONCENTRATION_LEVELS, matchConcentrationLine } from '../src/lib/concentrationPatterns';
import { findAuraLevel, matchAuraLine } from '../src/lib/auraPatterns';

// A fake clock, so the 5 second settling pause and the minute-long reply
// timers run instantly and in order.
let now = 0;
let nextId = 0;
let timers: { id: number; at: number; fn: () => void }[] = [];
globalThis.setTimeout = ((fn: () => void, ms?: number) => {
  timers.push({ id: ++nextId, at: now + (ms ?? 0), fn });
  return nextId;
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((id: number) => {
  timers = timers.filter((t) => t.id !== id);
}) as typeof clearTimeout;
function advance(ms: number) {
  const end = now + ms;
  for (;;) {
    timers.sort((a, b) => a.at - b.at || a.id - b.id);
    const t = timers[0];
    if (!t || t.at > end) break;
    timers.shift();
    now = t.at;
    t.fn();
  }
  now = end;
}

let failed = 0;
function check(what: string, cond: boolean) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}`);
  if (!cond) failed = 1;
}

const BEBT = "You're bright-eyed and bushy-tailed.";
const OFF_BALANCE = "You're off balance.";
const CHANNELLED = 'You channel power to pearl.';
const NO_AURA = 'You appear to have no aura.';
const LOST = 'None of the power got outside your head.';

const pc = new AutoPowercast();
const vitals: Vitals = { conc: CONCENTRATION_LEVELS[0], aura: findAuraLevel('scintillating') };
let sent: string[] = [];
let echoed: string[] = [];

/** A line from the game: the trackers read it first, then the loop. */
function game(line: string) {
  const c = matchConcentrationLine(line);
  if (c) vitals.conc = c.level;
  const a = matchAuraLine(line);
  if (a) vitals.aura = a.level;
  pc.processServerLine(line);
}

function start(cfg: Partial<AutoPowercastConfig> = {}) {
  pc.reset();
  timers = [];
  sent = [];
  echoed = [];
  vitals.conc = CONCENTRATION_LEVELS[0];
  vitals.aura = findAuraLevel('scintillating');
  pc.configure({ ...DEFAULT_POWERCAST_CONFIG, item: 'pearl', channelCount: 2, ...cfg });
  pc.start(
    async (cmd) => void sent.push(cmd),
    async (action) => void sent.push(action),
    (msg) => void echoed.push(msg),
    () => vitals
  );
}
const channels = () => sent.filter((c) => c.startsWith('channel ')).length;
const stoppedWith = (text: string) =>
  !pc.active && echoed.some((m) => m.includes('stopped') && m.includes(text));

/** Store every channel of the round and get to the point of discharging. */
function chargeUp(count: number) {
  advance(5000);
  for (let i = 0; i < count; i++) {
    game(CHANNELLED);
    advance(5000);
  }
}

// --- Shent's report: no wait after a powercast ---
start({ auraTarget: 'intense-violet' });
check('nothing is channelled before the settling pause ends', channels() === 0);
advance(5000);
check('channels once the pause ends with full readings', channels() === 1);
game(CHANNELLED);
advance(5000);
game(CHANNELLED);
advance(5000);
check('waits out the pause again before discharging', sent.includes('discharge pearl'));
game('You discharge the pearl.');
game('You feel some power enter you.');
advance(5000);
check('casts when the discharge cost nothing', sent.at(-1) === '/powercast 0');
game('You begin to cast the spell.');
game('You finish practicing.');
const channelsBefore = channels();
// The real order from the logs: the cost shows up about two seconds later
advance(2000);
game('Your aura appears to be dim violet.');
game(OFF_BALANCE);
advance(3000);
check('no channel right after the powercast', channels() === channelsBefore);
check('opens the mind after the powercast', sent.at(-1) === 'set mind to open');
check(
  'says what it is waiting for',
  echoed.some((m) => m.includes('waiting for full concentration and an intense violet aura'))
);
game(BEBT);
check('full concentration alone is not enough with an aura set', channels() === channelsBefore);
game('Your aura appears to be intense violet.');
check('channels again once both are back', channels() === channelsBefore + 1);
check('counts the powercast', pc.getState().cycleCount === 1);

// --- The game often tells an aura that came back by GMCP only ---
start({ auraTarget: 'violet' });
vitals.aura = findAuraLevel('dim-violet');
pc.vitalsChanged();
check('the settling pause holds for GMCP too', channels() === 0);
advance(5000);
check('waits for the aura', channels() === 0);
vitals.aura = findAuraLevel('violet');
pc.vitalsChanged();
check('channels when GMCP has it back, without a line', channels() === 1);
pc.vitalsChanged();
check('once', channels() === 1);

// --- The wait before discharging sees the drop from the last channel ---
start({ channelCount: 1 });
advance(5000);
game(CHANNELLED);
advance(1000);
game(OFF_BALANCE);
advance(4000);
check('no discharge while concentration is down', !sent.includes('discharge pearl'));
game(BEBT);
check('discharges once concentration is back', sent.includes('discharge pearl'));

// --- Running out of aura partway through a round ---
start({ channelCount: 3, delaySec: 0 });
advance(5000);
game(CHANNELLED);
advance(0); // a delay of 0 still sends the next channel from a timer
game(NO_AURA);
check('keeps the channels already stored', pc.getState().channelsDone === 1);
check('waits for aura', pc.getState().waitingFor === 'resume');
check(
  'says it ran out',
  echoed.some((m) => m.includes('out of aura with 1 of 3 channels stored'))
);
const beforeAura = channels();
game('Your aura appears to be very dim red.');
check('waits out the settling pause even with aura back', channels() === beforeAura);
advance(5000);
check('carries on with the round once aura is back', channels() === beforeAura + 1);
game(NO_AURA);
check('only says it once per round', echoed.filter((m) => m.includes('out of aura')).length === 1);
advance(5000);
check('still waiting while there is no aura', channels() === beforeAura + 1);
advance(60000);
check('tries again after a minute with no aura news', channels() === beforeAura + 2);
game(CHANNELLED);
advance(0);
game(CHANNELLED);
check('finishes the round it started', pc.getState().waitingFor === 'discharge');
check('stored all three', pc.getState().channelsDone === 3);

// --- A channel that stores nothing ---
start({ delaySec: 0 });
advance(5000);
game(LOST);
check('a lost channel is not counted', pc.getState().channelsDone === 0);
advance(4000);
check('a delay of 0 still leaves a gap before trying again', channels() === 1);
advance(1000);
check('tries again after the gap', channels() === 2);
game(CHANNELLED);
check('the next good channel counts', pc.getState().channelsDone === 1);
for (let i = 0; i < 8; i++) {
  advance(5000);
  game(LOST);
}
check('eight lost channels in a row stop the loop', stoppedWith('8 channels in a row'));

// --- A channel the game never answers ---
start();
advance(5000);
game('Moot waves.');
advance(59000);
check('still waiting just under a minute', pc.active);
advance(1000);
check('stops after a minute with no answer', stoppedWith('"channel 1 pearl" got no reply'));

// --- Discharge waits for the result ---
start({ channelCount: 1, container: 'scrip' });
chargeUp(1);
check(
  'takes the focus out and discharges',
  sent.slice(-2).join('|') === 'take pearl from scrip|discharge pearl'
);
check('does not isolate before the discharge result', !sent.includes('set mind to isolated'));
game('You discharge the pearl.');
game('You feel some power enter you.');
check(
  'then isolates at once and puts the focus back',
  sent.slice(-2).join('|') === 'set mind to isolated|put pearl in scrip'
);
// (Dec 26 2026: it cast in the same second, into the concentration the discharge cost)
game('mind                 Your mind is isolated.');
game(BEBT);
advance(1000);
check('no powercast yet, though the reading is still full', !sent.includes('/powercast 0'));
game("You're somewhat distracted.");
check('none while concentration is down', !sent.includes('/powercast 0'));
check('it waits to powercast', pc.getState().waitingFor === 'cast');
check(
  'and says so',
  echoed.at(-1) === '[Autopowercast: waiting for full concentration before the powercast]'
);
check(
  'the mind stays isolated',
  !sent.slice(sent.indexOf('discharge pearl')).includes('set mind to open')
);
game("You're a bit off balance.");
advance(1000);
game(BEBT);
check('casts the moment it is full, without the pause', sent.at(-1) === '/powercast 0');
advance(20_000);
check('once', sent.filter((c) => c === '/powercast 0').length === 1);
game('You finish practicing.');
check('then opens the mind', sent.at(-1) === 'set mind to open');

start({ channelCount: 1 });
chargeUp(1);
game('You feel some power enter you.');
pc.stop((m) => void echoed.push(m));
check('stopping in that wait says the mind is isolated', echoed.at(-1)!.includes('still isolated'));

// --- A student ---
start({ channelCount: 2, student: 'jane' });
advance(5000);
game(CHANNELLED);
check('keeps teaching while it channels', !sent.includes('stop teaching'));
advance(5000);
game(CHANNELLED);
check('stops teaching after the last channel', sent.at(-1) === 'stop teaching');
game('You are no longer teaching.');
advance(5000);
game('You feel some power enter you.');
advance(5000);
check('does not teach before the cast is done', !sent.includes('teach jane'));
game('You finish practicing.');
check(
  'then opens the mind and teaches again',
  sent.slice(-2).join('|') === 'set mind to open|teach jane'
);
advance(20_000);
check('once', sent.filter((c) => c === 'teach jane').length === 1);

start({ channelCount: 1, student: 'jane' });
chargeUp(1);
game('You feel some power enter you.');
advance(5000);
game('Your aura is too weak.');
check('teaches again after a failed powercast too', sent.at(-1) === 'teach jane');

start({ channelCount: 1, student: 'jane' });
chargeUp(1);
advance(60_000);
check('and when the loop gives up', !pc.active && sent.at(-1) === 'teach jane');

start({ channelCount: 1, student: 'jane' });
chargeUp(1);
game('You feel some power enter you.');
const beforeStop = sent.length;
pc.stop((m) => void echoed.push(m));
check('stopping by hand sends nothing', sent.length === beforeStop);
check(
  'but says what is left undone',
  echoed.at(-1)!.includes('(your mind is still isolated, you are not teaching jane)')
);

start({ channelCount: 1, student: 'jane' });
chargeUp(1);
pc.updateConfig({ student: '' });
game('You feel nothing.');
check('a student taken off meanwhile is not taught', !sent.includes('teach jane'));

start({ channelCount: 1 });
chargeUp(1);
game('You feel some power enter you.');
advance(5000);
game('You finish practicing.');
check('without a student nothing about teaching is sent', !sent.some((c) => /teach/.test(c)));

// --- What stays off the game screen ---
start({ channelCount: 3 });
check('a channel typed before its first one shows', !pc.processServerLine(CHANNELLED));
advance(5000);
check('other lines show', !pc.processServerLine('Moot waves.'));
check('its own channel is hidden', pc.processServerLine(CHANNELLED));
check('and counted', pc.getState().channelsDone === 1);
check('one typed in between shows', !pc.processServerLine(CHANNELLED));
advance(5000);
check('lost power shows', !pc.processServerLine('You channel power to pearl but some dissipates.'));
advance(5000);
check('a channel that stored nothing shows', !pc.processServerLine(LOST));
pc.stop(() => {});
check('nothing is hidden once it stopped', !pc.processServerLine(CHANNELLED));

// --- Pausing ---
const say = (m: string) => void echoed.push(m);
start({ channelCount: 3, auraTarget: 'violet' });
advance(5000);
game(CHANNELLED);
pc.pause(say);
check('says what is stored', echoed.at(-1)!.includes('paused with 1 of 3 channels stored'));
advance(300_000);
game("You're somewhat distracted.");
game(BEBT);
check('nothing is sent while paused', channels() === 1);
vitals.aura = findAuraLevel('dim-violet');
pc.resume(say);
advance(5000);
check('going on waits for the aura', channels() === 1);
game('Your aura appears to be violet.');
check('then goes on', channels() === 2);
game(CHANNELLED);
check('with the same round', pc.getState().channelsDone === 2);

start({ channelCount: 3 });
advance(5000);
pc.pause(say);
game(CHANNELLED);
check('a channel on its way still counts', pc.getState().channelsDone === 1);
advance(60_000);
check('and nothing follows it', channels() === 1);
pc.resume(say);
advance(5000);
check('until it goes on', channels() === 2);

start({ channelCount: 1, student: 'jane' });
advance(5000);
game(CHANNELLED);
pc.pause(say);
check('the student is taught in a pause before the discharge', sent.at(-1) === 'teach jane');
advance(60_000);
check('no discharge while paused', !sent.includes('discharge pearl'));
pc.resume(say);
check('and not any more after it', sent.at(-1) === 'stop teaching');
advance(5000);
check('then discharges', sent.includes('discharge pearl'));
game('You feel some power enter you.');
pc.pause(say);
advance(5000);
check('power that is out is cast, paused or not', sent.at(-1) === '/powercast 0');
game('You finish practicing.');
advance(60_000);
check('and pauses then', channels() === 1 && pc.getState().paused);
pc.resume(say);
advance(5000);
check('a new round after that', channels() === 2 && pc.getState().channelsDone === 0);
pc.stop(say);
check('stopping ends the pause', !pc.getState().paused);

// --- An empty focus ---
start({ channelCount: 1, container: 'scrip' });
chargeUp(1);
game('You discharge the pearl.');
game('You feel nothing.');
check('no powercast with an empty focus', !sent.includes('/powercast 0'));
check('no isolate with an empty focus', !sent.includes('set mind to isolated'));
check('puts the focus back', sent.includes('put pearl in scrip'));
check('goes back to channelling', pc.active && pc.getState().waitingFor === 'channel');
check(
  'says why',
  echoed.some((m) => m.includes('the focus was empty'))
);

// --- A discharge the game never answers ---
start({ channelCount: 1, container: 'scrip' });
chargeUp(1);
advance(60000);
check('stops when the discharge gets no answer', stoppedWith('"discharge pearl" got no reply'));
check('puts the focus back on the way out', sent.at(-1) === 'put pearl in scrip');
check('does not claim the mind is isolated', !echoed.some((m) => m.includes('still isolated')));

// --- Things that already worked keep working ---
start();
advance(5000);
game('You cannot channel to pearl.');
check('a wrong item name stops the loop', stoppedWith('cannot channel to "pearl"'));

start({ channelCount: 1 });
chargeUp(1);
game('You feel some power enter you.');
advance(5000);
game('Your aura is too weak.');
check('a failed powercast recovers', pc.active && pc.getState().waitingFor === 'channel');
for (let i = 0; i < 2; i++) {
  chargeUp(1);
  game('You feel some power enter you.');
  advance(5000);
  game('Your aura is too weak.');
}
check('three failed powercasts in a row stop it', stoppedWith('3 powercasts in a row'));

start({ channelCount: 1 });
chargeUp(1);
game('You feel some power enter you.');
advance(5000);
pc.stop((m) => void echoed.push(m));
check('stopping mid-cast says the mind is isolated', echoed.at(-1)!.includes('still isolated'));

process.exit(failed);
