/**
 * What the app and the Mobile Companion tell each other: the copy of the map
 * stays equal to the map, and the phone's editor of triggers and aliases can
 * change no more than it shows. And the list of what runs by itself.
 *
 *   npx tsx scripts/test-companion.ts
 */
import { isDeepStrictEqual as same } from 'node:util';
import { newAlias, newTrigger } from '../src/lib/automationItems';
import type { CommandInputState } from '../src/contexts/CommandInputContext';
import { itemFromPhone, phoneItem, phoneRunning } from '../src/lib/companion';
import { HexMapStore } from '../src/lib/hexMap';
import { MapCopy, MapTeller, type MapNews } from '../src/lib/mapNews';
import { runningThings } from '../src/lib/runningThings';
import { TownMapStore } from '../src/lib/townMap';
import type { TownDir, TownRoomBlock } from '../src/lib/townParser';
import type { Alias, Trigger } from '../src/types';

let failures = 0;
function check(label: string, ok: boolean, detail: unknown = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
}
/** As it goes over the wire */
const wire = (news: MapNews | null) => JSON.parse(JSON.stringify(news)) as MapNews;

// ── The map ─────────────────────────────────────────────────────────
{
  const hexes = new HexMapStore();
  const towns = new TownMapStore();
  const block = (name: string, dirs: TownDir[]): TownRoomBlock => ({
    ...{ name, descFirst: `${name}.`, desc: `${name}.` },
    exits: { dirs, doorDirs: [], openDoorDirs: [], doorNouns: {}, named: [], raw: '' },
  });
  for (let q = 0; q < 6; q++) for (let r = 0; r < 6; r++) hexes.paint(0, q, r, 'farmland', 1);
  const eris = towns.createTown('Eris');
  const market = towns.addRoom(eris, block('Market', ['n']), 0, 0, 0, 1);
  const teller = new MapTeller();
  const copy = new MapCopy();
  const equal = () =>
    same(wire(copy.hexes.serialize() as never), wire(hexes.serialize() as never)) &&
    same(wire(copy.towns.serialize() as never), wire(towns.serialize() as never));

  check('the whole map arrives', copy.take(wire(teller.tell(hexes, towns, true))) && equal());
  check('no news when nothing changed', teller.tell(hexes, towns, false) === null);

  hexes.paint(0, 9, 9, 'swamp', 2);
  let news = wire(teller.tell(hexes, towns, false));
  check('a new hex is told alone', Object.keys(news.cells).length === 1, news.cells);
  check('and no town with it', news.towns.length === 0);
  check('the copy follows', copy.take(news) && equal());

  const bank = towns.addRoom(eris, block('Bank', ['s']), 0, 1, 0, 3);
  towns.link(eris, market, 'n', bank);
  const other = towns.createTown('Soriktos');
  towns.addRoom(other, block('Gate', []), 0, 0, 0, 3);
  check('towns follow', copy.take(wire(teller.tell(hexes, towns, false))) && equal());

  towns.deleteTown(other.id);
  news = wire(teller.tell(hexes, towns, false));
  check('a town that is gone goes', same(news.goneTowns, [other.id]), news.goneTowns);
  check('from the copy too', copy.take(news) && equal());

  // One lost on the way
  hexes.paint(0, 10, 9, 'hills', 4);
  teller.tell(hexes, towns, false);
  hexes.paint(0, 11, 9, 'hills', 4);
  check('news after a gap is refused', !copy.take(wire(teller.tell(hexes, towns, false))));
  check('the whole of it mends that', copy.take(wire(teller.tell(hexes, towns, true))) && equal());

  copy.hexes.paint(0, 20, 20, 'hills', 5);
  hexes.paint(0, 12, 9, 'hills', 5);
  copy.take(wire(teller.tell(hexes, towns, false)));
  check('what is done to a copy does not stay in it', equal());
}

// ── What runs by itself ─────────────────────────────────────────────
{
  const did: string[] = [];
  const state = {
    ...{ whoAutoRefreshEnabled: true, whoRefreshMinutes: 5, whoNextAt: 61_000 },
    onToggleWhoAutoRefresh: () => did.push('who'),
    activeTimers: [{ id: 't1', name: 'heal', nextAt: 9000 }],
    onToggleTimer: (id: string) => did.push(id),
    ...{ movementMode: 'leading', onToggleMovementMode: () => did.push('mode') },
    ...{ channelState: { active: false } },
    ...{ powercastActive: true, powercastPhase: 'channelling', powercastPaused: false },
    ...{ powercastChannelsDone: 3, powercastChannelCount: 13, powercastCycleCount: 5 },
    onStopPowercast: () => did.push('powercast'),
    onDoneBy: (command: string) => did.push(command),
    announceMode: 'off',
  } as unknown as CommandInputState;
  const all = runningThings(state, () => true, false);
  const ids = all.map((r) => r.id).join();
  check('all that runs is listed', ids === 'who,timer:t1,movement,powercast', ids);
  all.forEach((r) => r.run());
  check('each stops its own', did.join() === 'who,t1,mode,powercast,/autopowercast off', did);
  const last = all[all.length - 1];
  check('with its progress', last.detail === '3/13' && last.count === 5, last);
  const some = runningThings(state, (kind) => kind !== 'custom', true).map((r) => r.id);
  check(
    'a kind that is hidden is left out',
    some.join() === 'stopped,who,movement,powercast',
    some
  );
  const told = JSON.parse(JSON.stringify(phoneRunning(all[0], 1000))) as Record<string, unknown>;
  check('the phone hears the time left', told.leftMs === 60_000 && !('at' in told), told);
}

// ── Triggers and aliases ────────────────────────────────────────────
{
  const trigger: Trigger = {
    ...newTrigger(),
    id: 't1',
    pattern: 'You are hungry',
    body: 'eat bread',
    group: 'Food',
    cooldownMs: 5000,
    highlight: '#ff0000',
  };
  /** What is not as in the trigger (but for when it was changed) */
  const unlike = (other: Trigger) =>
    (Object.keys({ ...trigger, ...other }) as (keyof Trigger)[]).filter(
      (k) => k !== 'updatedAt' && (other[k] || null) !== (trigger[k] || null)
    );
  const kept = itemFromPhone('trigger', trigger, 'global', { body: 'eat fish' }, 'tester');
  check('one field changes', kept.item?.body === 'eat fish', kept);
  const back = { ...(kept.item as Trigger), body: 'eat bread' };
  check('and nothing else does', unlike(back).length === 0, unlike(back));

  const script: Alias = {
    ...newAlias(),
    ...{ id: 'a1', pattern: 'go', bodyMode: 'script', body: 'await send("n")' },
  };
  const shown = phoneItem('alias', script, 'global');
  check('a script is not shown', shown.script && shown.body === '', shown);
  const tried = itemFromPhone(
    'alias',
    script,
    'global',
    { name: 'Go', body: 'await send("quit")', bodyMode: 'script' } as never,
    'tester'
  );
  check('nor changed', tried.item?.body === script.body && tried.item.name === 'Go', tried);
  const plain = itemFromPhone(
    'alias',
    null,
    'global',
    { pattern: 'x', body: 'look', bodyMode: 'script', id: 'a1' } as never,
    'tester'
  );
  check('nor a new one made', plain.item?.bodyMode !== 'script' && plain.item?.id !== 'a1', plain);

  const why = (fields: object) =>
    itemFromPhone('trigger', null, 'global', fields as never, 'tester').why;
  check('without words it is refused', !!why({ pattern: '', body: 'look' }));
  check('a broken regex is refused', !!why({ pattern: '(', matchMode: 'regex', body: 'look' }));
  check('a good one is not', why({ pattern: 'hungry', body: 'eat' }) === null);
  const odd = itemFromPhone(
    'trigger',
    trigger,
    'global',
    { pattern: 5, matchMode: 'prefix', gag: 'yes', body: null } as never,
    'tester'
  );
  check(
    'what makes no sense is left out',
    !!odd.item && unlike(odd.item as Trigger).length === 0,
    odd
  );
}

console.log(failures ? `${failures} failed` : 'PASS — companion news and editor');
process.exit(failures ? 1 : 0);
