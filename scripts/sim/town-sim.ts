/**
 * Town-mapper simulation: how the town engine behaves in the GMCP era,
 * which the session logs (almost no Room.Info in them) cannot show.
 *
 *   npx tsx scripts/sim/town-sim.ts [--seeds N] [--first S] [--steps N]
 *        [--rate name=value ...] [--quiet] [--json FILE]
 *   npx tsx scripts/sim/town-sim.ts --seed S [--steps N] --trace [--off]
 *        [--from STEP] [--to STEP]
 *
 * Each seed builds a world (world.ts) and a player's walk through it
 * (script.ts), then runs the walk through the real engine twice
 * (driver.ts): with the game's Room.Info and without. One line per run,
 * then the totals, then every seed where Room.Info on did worse than off.
 *
 * Line legend:
 *   steps   player actions scored inside a town
 *   wrong   ... where the engine put the player in another true room
 *   lost    ... where the engine had no position
 *   rooms   map rooms / true rooms the player stood in
 *   dup     map rooms beyond the first standing for one true room
 *   glued   map rooms the engine used for two true rooms (2+ sightings each)
 *   links   map links the world does not have / all map links
 *   nums    map rooms carrying another room's number / an old number
 *   info    Room.Info outcomes: st(amped) cf(confirmed) fu(sed) mv(moved)
 *           rl(relocalized) am(biguous) rf(refused) mm(ismatch) ig(nored)
 *   fix/brk Room.Info that put a wrong or lost engine right / a right one wrong
 *   inv     invariant violations (a link to a missing room, a position on
 *           one, a number on two rooms, a broken grid); CRASH: the engine threw
 *
 * After the totals, for diagnosis (see RunResult in driver.ts): what each
 * Room.Info outcome did to the position, the links Room.Info re-pointed
 * and whether they were right before and after, what started each wrong
 * stretch, what the leftover duplicate rooms look like, and the seeds
 * where Room.Info on did worse than off.
 *
 * Defaults: --seeds 100 --first 1 --steps 2000. --off traces the run
 * without Room.Info instead. --rate overrides a player rate from
 * DEFAULT_RATES (script.ts), e.g. --rate fullRenumber=0.
 */
import { generateWorld } from './world';
import { DEFAULT_RATES, generateScript, type Rates } from './script';
import { emptyResult, runScript, type RunResult } from './driver';
import { subSeed } from './rng';
import * as fs from 'fs';

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const value = (f: string): string | undefined => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};
const num = (f: string, d: number) => {
  const v = value(f);
  return v === undefined ? d : Number(v);
};

const steps = num('--steps', 2000);
const rates: Rates = { ...DEFAULT_RATES };
for (let i = 0; i < args.length; i++) {
  if (args[i] !== '--rate') continue;
  const [k, v] = (args[i + 1] ?? '').split('=');
  if (!(k in rates) || Number.isNaN(Number(v))) {
    console.error(`unknown rate: ${args[i + 1]} (known: ${Object.keys(rates).join(', ')})`);
    process.exit(2);
  }
  rates[k as keyof Rates] = Number(v);
}

const KIND_ABBR: [string, string][] = [
  ['stamped', 'st'],
  ['confirmed', 'cf'],
  ['fused', 'fu'],
  ['moved', 'mv'],
  ['relocalized', 'rl'],
  ['ambiguous', 'am'],
  ['refused', 'rf'],
  ['mismatch', 'mm'],
  ['ignored', 'ig'],
];

/** The same seed always gives the same world, walk and results */
function simulate(seed: number, trace: { from: number; to: number } | null, traceOff: boolean) {
  const world = generateWorld(subSeed(seed, 1));
  const script = generateScript(world, subSeed(seed, 2), steps, rates);
  if (trace) {
    console.log(`seed ${seed}: ${world.rooms.length} rooms in ${world.townNames.join(', ')}`);
    console.log(`  ${world.features.join('; ')}`);
    console.log(
      `  ${Object.entries(script.stats)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')}`
    );
  }
  const on = runScript(world, script, {
    roomInfo: true,
    trace: trace && !traceOff ? trace : null,
  });
  const off = runScript(world, script, {
    roomInfo: false,
    trace: trace && traceOff ? trace : null,
  });
  return { world, script, on, off };
}

const pad = (n: number, w = 4) => String(n).padStart(w);
const pct = (a: number, b: number) => (b > 0 ? `${((100 * a) / b).toFixed(1)}%` : '-');

function line(seed: number | string, r: RunResult): string {
  const kinds = KIND_ABBR.map(([k, a]) => `${a}${r.kinds[k]?.n ?? 0}`).join(' ');
  let fix = 0;
  let brk = 0;
  for (const t of Object.values(r.kinds)) {
    fix += t.fixed;
    brk += t.broke;
  }
  const inv = r.crash ? 'CRASH' : String(r.violations.length);
  return (
    `seed ${String(seed).padStart(5)} ${r.roomInfo ? 'on ' : 'off'}: ` +
    `steps ${pad(r.steps)} wrong ${pad(r.wrong)} (${pct(r.wrong, r.steps).padStart(5)}) lost ${pad(r.lost, 3)} | ` +
    `rooms ${pad(r.mapRooms, 3)}/${pad(r.trueRooms, 3)} dup ${pad(r.dup, 3)} glued ${pad(r.glued, 2)} ` +
    `links ${pad(r.badLinks, 3)}/${pad(r.links)} | nums ${r.numWrong}/${r.numStale}` +
    (r.roomInfo ? ` | info ${kinds} | fix ${fix} brk ${brk}` : '') +
    ` | inv ${inv}`
  );
}

/** Sum of several runs (for the totals line) */
function total(runs: RunResult[], roomInfo: boolean): RunResult {
  const t = emptyResult(roomInfo);
  for (const r of runs) {
    for (const k of [
      'steps',
      'right',
      'wrong',
      'lost',
      'mapRooms',
      'towns',
      'trueRooms',
      'dup',
      'glued',
      'links',
      'badLinks',
      'numbered',
      'numWrong',
      'numStale',
      'folded',
      'orphanVotes',
    ] as const) {
      t[k] += r[k];
    }
    for (const [k, v] of Object.entries(r.kinds)) {
      const into = (t.kinds[k] ??= { n: 0, fixed: 0, broke: 0, stillWrong: 0 });
      into.n += v.n;
      into.fixed += v.fixed;
      into.broke += v.broke;
      into.stillWrong += v.stillWrong;
    }
    addCounts(t.blockKinds, r.blockKinds);
    addCounts(t.wrongAfter, r.wrongAfter);
    addCounts(t.wrongStarts, r.wrongStarts);
    addCounts(t.wrongStartHow, r.wrongStartHow);
    addCounts(t.relinkTable, r.relinkTable);
    addCounts(t.dupKinds, r.dupKinds);
    for (const k of ['fixed', 'broke', 'other', 'pending', 'walkedOn'] as const)
      t.relinks[k] += r.relinks[k];
    t.violations.push(...r.violations);
    if (r.crash && !t.crash) t.crash = r.crash;
  }
  return t;
}

function addCounts(into: Record<string, number>, from: Record<string, number>): void {
  for (const [k, v] of Object.entries(from)) into[k] = (into[k] ?? 0) + v;
}

const single = value('--seed');
if (single !== undefined) {
  const seed = Number(single);
  const trace = flag('--trace') ? { from: num('--from', 0), to: num('--to', Infinity) } : null;
  const { on, off } = simulate(seed, trace, flag('--off'));
  console.log(line(seed, on));
  console.log(line(seed, off));
  for (const r of [on, off]) {
    const tag = r.roomInfo ? 'on ' : 'off';
    for (const v of r.violations) console.log(`  ${tag} violation at step ${v.step}: ${v.what}`);
    if (r.crash) console.log(`  ${tag} CRASH at step ${r.crash.step}: ${r.crash.what}`);
    for (const d of r.dupDetail) console.log(`  ${tag} dup ${d}`);
    for (const g of r.gluedDetail) console.log(`  ${tag} glued ${g}`);
    if (r.orphanVotes) console.log(`  ${tag} HARNESS: ${r.orphanVotes} orphaned votes`);
    console.log(`  ${tag} wrong steps: ${compress(r.wrongSteps)}`);
    if (r.brokeAt.length > 0) {
      console.log(
        `  ${tag} Room.Info broke a right position at: ${r.brokeAt.map((b) => `${b.step} (${b.kind})`).join(', ')}`
      );
    }
    console.log(`  ${tag} Room.Info: ${JSON.stringify(r.kinds)}`);
    console.log(`  ${tag} blocks: ${JSON.stringify(r.blockKinds)}`);
    if (r.roomInfo) {
      console.log(
        `  ${tag} links re-pointed: ${JSON.stringify(r.relinks)} broke at ${r.relinkBrokeAt.join(' ') || 'none'}`
      );
      console.log(`  ${tag} wrong steps by last Room.Info: ${JSON.stringify(r.wrongAfter)}`);
    }
  }
} else {
  const n = num('--seeds', 100);
  const first = num('--first', 1);
  const quiet = flag('--quiet');
  const ons: RunResult[] = [];
  const offs: RunResult[] = [];
  const worse: Record<string, number[]> = { wrong: [], lost: [], dup: [], glued: [], links: [] };
  const problems: string[] = [];
  const dump: unknown[] = [];
  const started = Date.now();
  for (let seed = first; seed < first + n; seed++) {
    const { world, script, on, off } = simulate(seed, null, false);
    ons.push(on);
    offs.push(off);
    if (!quiet) {
      console.log(line(seed, on));
      console.log(line(seed, off));
    }
    if (on.wrong + on.lost > off.wrong + off.lost) worse.wrong.push(seed);
    if (on.lost > off.lost) worse.lost.push(seed);
    if (on.dup > off.dup) worse.dup.push(seed);
    if (on.glued > off.glued) worse.glued.push(seed);
    if (on.badLinks > off.badLinks) worse.links.push(seed);
    for (const r of [on, off]) {
      const tag = r.roomInfo ? 'on' : 'off';
      if (r.crash)
        problems.push(
          `seed ${seed} ${tag}: CRASH at step ${r.crash.step}: ${r.crash.what.split('\n')[0]}`
        );
      for (const v of r.violations) problems.push(`seed ${seed} ${tag}: step ${v.step}: ${v.what}`);
      if (r.orphanVotes)
        problems.push(`seed ${seed} ${tag}: HARNESS orphaned votes ${r.orphanVotes}`);
    }
    dump.push({
      seed,
      features: world.features,
      stats: script.stats,
      on: { ...on, wrongSteps: undefined },
      off: { ...off, wrongSteps: undefined },
    });
  }
  const on = total(ons, true);
  const off = total(offs, false);
  console.log('');
  console.log(line('TOTAL', on));
  console.log(line('TOTAL', off));
  console.log('');
  console.log(
    'Room.Info outcomes (on): kind: count, fixed a wrong engine / broke a right one / still wrong after'
  );
  for (const [k, v] of Object.entries(on.kinds).sort((a, b) => b[1].n - a[1].n)) {
    console.log(
      `  ${k.padEnd(12)} ${pad(v.n, 6)}  fixed ${pad(v.fixed, 5)}  broke ${pad(v.broke, 5)}  still wrong ${pad(v.stillWrong, 5)}`
    );
  }
  console.log(`  rooms folded: ${on.folded}`);
  console.log(
    `Links Room.Info re-pointed: fixed ${on.relinks.fixed}, broke ${on.relinks.broke} (${on.relinks.pending} of them with a move still unanswered, ${on.relinks.walkedOn} to where that move leads), wrong to wrong ${on.relinks.other}`
  );
  for (const [k, v] of Object.entries(on.relinkTable).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(v).padStart(6)}  ${k}`);
  }
  console.log(
    `Wrong steps (on) by the last Room.Info since the engine went wrong: ${JSON.stringify(on.wrongAfter)}`
  );
  console.log(`Wrong stretches started by (on):  ${JSON.stringify(on.wrongStarts)}`);
  console.log(`Wrong stretches started by (off): ${JSON.stringify(off.wrongStarts)}`);
  console.log(`  ... on a seen move, resolved as (on):  ${JSON.stringify(on.wrongStartHow)}`);
  console.log(`  ... on a seen move, resolved as (off): ${JSON.stringify(off.wrongStartHow)}`);
  for (const r of [on, off]) {
    console.log(`Duplicate copies (${r.roomInfo ? 'on' : 'off'}): number, where, visits`);
    for (const [k, v] of Object.entries(r.dupKinds)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)) {
      console.log(`  ${String(v).padStart(6)}  ${k}`);
    }
  }
  console.log(`Block outcomes on:  ${JSON.stringify(on.blockKinds)}`);
  console.log(`Block outcomes off: ${JSON.stringify(off.blockKinds)}`);
  console.log('');
  console.log(`Seeds where Room.Info on did worse than off (${n} seeds):`);
  for (const [k, list] of Object.entries(worse)) {
    console.log(
      `  ${k.padEnd(6)} ${String(list.length).padStart(4)}: ${list.slice(0, 40).join(' ')}${list.length > 40 ? ' ...' : ''}`
    );
  }
  console.log('');
  console.log(`Invariant violations and crashes: ${problems.length}`);
  for (const p of problems.slice(0, 60)) console.log(`  ${p}`);
  if (problems.length > 60) console.log(`  ... ${problems.length - 60} more`);
  console.log(`\n${n} seeds x ${steps} steps in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const out = value('--json');
  if (out) fs.writeFileSync(out, JSON.stringify(dump, null, 1));
}

/** "3 4 5 9" -> "3-5 9" */
function compress(list: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < list.length; ) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    out.push(i === j ? `${list[i]}` : `${list[i]}-${list[j]}`);
    i = j + 1;
  }
  return out.join(' ') || 'none';
}
