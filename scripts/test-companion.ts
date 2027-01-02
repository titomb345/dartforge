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

  towns.touchRoom(bank, block('Bank', ['s']), 9);
  hexes.pos = { island: 0, q: 1, r: 1 };
  news = wire(teller.tell(hexes, towns, false));
  const [town] = news.towns;
  check(
    'a visit tells of that room alone',
    news.towns.length === 1 &&
      !town.town &&
      same(
        town.rooms.map((r) => r.id),
        [bank.id]
      ),
    news.towns
  );
  check('and of the position, not all else', same(Object.keys(news.hexRest), ['pos']), news);
  check('which the copy takes in', copy.take(news) && equal());
  check('a number tells how new it is', copy.last === teller.last && copy.last === news.n);
  const later = new MapTeller();
  check(
    'one told by another teller never fits',
    !copy.take(wire(later.tell(hexes, towns, false))),
    [later.last, copy.last]
  );
}

// ── The copy after a thousand changes of every kind ─────────────────
{
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const hexes = new HexMapStore();
  const towns = new TownMapStore();
  const teller = new MapTeller();
  const copy = new MapCopy();
  copy.take(wire(teller.tell(hexes, towns, true)));
  const LAND = ['farmland', 'woods', 'hills', 'swamp', 'unknown'] as const;
  const STEPS: TownDir[] = ['n', 'e', 's', 'w', 'u', 'd'];
  const someTown = () => [...towns.towns.values()][random(towns.towns.size)];
  const someRoom = () => {
    const rooms = [...(someTown()?.rooms.values() ?? [])];
    return rooms[random(rooms.length)];
  };
  const hex = () => [random(3), random(6), random(6)] as const;
  const changes: ((now: number) => void)[] = [
    (now) => hexes.paint(...hex(), LAND[random(LAND.length)], now),
    (now) => hexes.setAddr(...hex(), `a${random(30)}`, now),
    () => hexes.forgetAddr(`a${random(30)}`),
    (now) => hexes.markVisited(...hex(), 'A field.', now),
    () => hexes.setByHand(random(3), [{ q: random(9), r: random(9) }], 'woods'),
    () => {
      const [island, q, r] = hex();
      hexes.pos = random(4) ? { island, q, r } : null;
      hexes.lastStep = hexes.pos && random(2) ? 'n' : null;
    },
    () => hexes.keepPlace(`c${random(3)}`),
    () => random(40) === 0 && hexes.mergeIslands(2, 1, random(3), random(3)),
    () => towns.towns.size < 5 && towns.createTown('Town'),
    (now) => {
      const town = someTown();
      if (!town) return;
      const from = [...town.rooms.values()][random(town.rooms.size)];
      const dir = STEPS[random(STEPS.length)];
      const exits = { dirs: STEPS, doorDirs: [], openDoorDirs: [], doorNouns: {}, named: [] };
      const name = `Room ${random(9)}`;
      const text = { name, descFirst: `${name}.`, desc: `${name}.`, exits: { ...exits, raw: '' } };
      const at = from ? towns.placementTarget(from, dir) : { x: 0, y: 0, z: 0 };
      const room = towns.addRoom(town, text, at.x, at.y, at.z, now, from && dir);
      if (from) towns.link(town, from, dir, room);
    },
    () => {
      const room = someRoom();
      if (room) room.visits++;
    },
    () => {
      const town = someTown();
      const [first] = town?.rooms.keys() ?? [];
      if (town && first !== undefined && random(4) === 0) towns.deleteRooms(town, [first]);
    },
    () => towns.towns.size > 3 && random(8) === 0 && towns.deleteTown(someTown().id),
    () => {
      const town = someTown();
      if (town) towns.renameTown(town.id, `Name ${random(5)}`);
    },
    () => {
      const town = someTown();
      const [first] = town?.rooms.keys() ?? [];
      if (first === undefined) return;
      towns.pos = { townId: town.id, roomId: first };
      if (random(2)) towns.setAnchor(town, `0:${random(5)},1`, first);
      if (random(2)) towns.setLayout(town.id, new Map([[first, { x: random(9), y: random(9) }]]));
      towns.setPortalDest(towns.pos, null, towns.pos);
      towns.portalUsers.add(`c${random(3)}`);
    },
  ];
  /** Another order says nothing: a room that came back stands last */
  const sorted = (store: TownMapStore) =>
    JSON.parse(JSON.stringify(store.serialize()), (key, value) =>
      key === 'rooms' || key === 'towns' || key === 'layout'
        ? [...value].sort((a, b) => (a.id ?? a[0]) - (b.id ?? b[0]))
        : value
    );
  let unlike = '';
  let told = 0;
  for (let now = 1; now <= 3000 && !unlike; now++) {
    changes[random(changes.length)](now);
    if (random(3)) continue;
    const news = teller.tell(hexes, towns, false);
    if (news && !copy.take(wire(news))) unlike = 'refused';
    if (news) told++;
    const fresh = new MapCopy();
    fresh.take(wire(new MapTeller().tell(hexes, towns, true)));
    if (!same(wire(copy.hexes.serialize() as never), wire(fresh.hexes.serialize() as never)))
      unlike = `hexes after ${now}`;
    if (!same(sorted(copy.towns), sorted(fresh.towns))) unlike = `towns after ${now}`;
    // (And what a map looks up its hexes and rooms by)
    const found = (store: HexMapStore) => [
      ...LAND.map((land) => [...(store.keysWithTerrain(land) ?? [])].sort()),
      ...Array.from({ length: 30 }, (_, i) => store.cellByAddr(`a${i}`)),
      ...[store.islandCount, store.visitedCount, store.size, store.cellsByHand(1)],
    ];
    if (!same(found(copy.hexes), found(fresh.hexes))) unlike = `the hexes' lists after ${now}`;
    const cells = (store: TownMapStore) =>
      [...store.towns.values()].map((t) => [t.id, [...t.grid].sort()]).sort();
    if (!same(cells(copy.towns), cells(fresh.towns))) unlike = `the rooms' cells after ${now}`;
  }
  check('the copy follows every kind of change', !unlike && told > 500, unlike || told);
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
