/**
 * Regression test: reading GMCP Room.Info (src/lib/gmcpRoom.ts), in the
 * shapes live DartMUD sent in Dec 2026.
 *  1. a hex: terrain from the name, each neighbor's terrain code and
 *     address, blank exits (onto water) left out of the addresses
 *  2. a town room: name to the first colon, area tags, exits as directions
 *     and named exits, never a hex
 *  3. names: a room name that itself holds a colon still matches
 *  4. what is not a Room.Info the mappers can use (bad JSON, no name)
 *  5. an ocean hex sends no num
 */
import { parseRoomInfo, roomInfoNames, townExitsOf } from '../../src/lib/gmcpRoom';

let failed = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    failed++;
    console.error(`FAIL: ${msg}`);
  } else console.log(`ok   ${msg}`);
};
const show = (v: unknown) => JSON.stringify(v);

// 1. A hex, as logged at 8:21:54 PM on Dec 15 (live)
{
  const info = parseRoomInfo(
    JSON.stringify({
      adjacent_terrain: {
        northeast: 'Ocn',
        north: 'Swp',
        southwest: 'Pln',
        southeast: 'Ocn',
        northwest: 'Swp',
        south: 'Frm',
      },
      exits: {
        northeast: '',
        north: 'a1b2c3d4e5f6',
        southwest: '0badc0ffee00',
        southeast: '',
        northwest: '123456abcdef',
        south: 'fedcba654321',
      },
      area: '',
      name: 'farmland',
      num: 'c2766181ea6b',
    })
  );
  check(info !== null && info.hex, 'hex: recognized');
  check(info?.terrain === 'farmland', `hex: terrain from the name (${info?.terrain})`);
  check(
    info?.adjacent.ne === 'water' && info.adjacent.n === 'swamp' && info.adjacent.sw === 'plains',
    `hex: neighbor terrain codes (${show(info?.adjacent)})`
  );
  check(
    show(info?.neighbors) ===
      show({ n: 'a1b2c3d4e5f6', sw: '0badc0ffee00', nw: '123456abcdef', s: 'fedcba654321' }),
    `hex: addresses, blank exits left out (${show(info?.neighbors)})`
  );
  check(info?.num === 'c2766181ea6b', 'hex: num read');
  const plains = parseRoomInfo(
    JSON.stringify({ exits: { north: 'x' }, area: '', name: 'vast plains', num: 'n1' })
  );
  check(plains?.hex === true && plains.terrain === 'plains', 'hex: "vast plains" is plains');
  const mountains = parseRoomInfo(
    JSON.stringify({ exits: {}, area: '', name: 'tall mountains', num: 'n2' })
  );
  check(mountains?.terrain === 'mountains', 'hex: "tall mountains" is mountains');
}

// 2. A town room (live, 8:21:50 PM)
{
  const info = parseRoomInfo(
    JSON.stringify({
      exits: { southwest: '', west: '', east: '' },
      area: 'nonhex\nbeaten_path',
      name: 'Western Foregate: before the gates of Soriktos \n< w e sw >',
      num: 'f4c56c12fa96',
    })
  );
  check(info !== null && !info.hex, 'town: not a hex');
  check(info?.name === 'Western Foregate', `town: name to the colon (${info?.name})`);
  check(
    info?.title === 'Western Foregate: before the gates of Soriktos',
    `town: title without the exits (${info?.title})`
  );
  check(show(info?.areas) === show(['nonhex', 'beaten_path']), 'town: area tags');
  const exits = info ? townExitsOf(info) : null;
  check(
    show(exits?.dirs.slice().sort()) === show(['e', 'sw', 'w']) && exits?.named.length === 0,
    `town: exits as directions (${show(exits)})`
  );
  check(show(info?.neighbors) === '{}' && info?.terrain === null, 'town: no hex fields');
  const ruins = parseRoomInfo(
    JSON.stringify({
      exits: { out: '', down: '', north: '' },
      area: 'nonhex',
      name: 'Coastal Ruins: a ruined hall \n< n d out >',
      num: 'abc',
    })
  );
  const ruinExits = ruins ? townExitsOf(ruins) : null;
  check(
    show(ruinExits?.dirs.slice().sort()) === show(['d', 'n']) &&
      show(ruinExits?.named) === show(['out']),
    `town: "out" is a named exit, "down" a direction (${show(ruinExits)})`
  );
  // A room with no area tags but a colon in its name is no hex
  const noArea = parseRoomInfo(
    JSON.stringify({ exits: { north: '' }, area: '', name: 'Path: a path \n< n >', num: 'p' })
  );
  check(noArea?.hex === false, 'town: a colon in the name rules out a hex');
}

// 3. Names
{
  const info = parseRoomInfo(
    JSON.stringify({
      exits: { north: '' },
      area: 'nonhex',
      name: 'Shop: Fine Wares: a small shop \n< n >',
      num: 's1',
    })
  );
  check(info !== null && roomInfoNames(info, 'Shop'), 'names: the part before the colon');
  check(
    info !== null && roomInfoNames(info, 'Shop: Fine Wares'),
    'names: a name holding a colon matches the whole title'
  );
  check(info !== null && !roomInfoNames(info, 'Shop: Fine'), 'names: a cut-off name does not');
  check(info !== null && !roomInfoNames(info, 'Market'), 'names: another name does not');
}

// 4. Unusable messages
{
  check(parseRoomInfo('{not json') === null, 'unusable: bad JSON');
  check(parseRoomInfo('[1,2]') === null, 'unusable: not an object');
  check(parseRoomInfo(JSON.stringify({ num: 'x', exits: {} })) === null, 'unusable: no name');
}

// 5. An ocean hex sends no num
{
  const info = parseRoomInfo(
    JSON.stringify({
      adjacent_terrain: { north: 'Ocn', south: 'Wst' },
      exits: { north: '', south: 'e828263d84c6' },
      area: '',
      name: 'ocean',
      num: '',
    })
  );
  check(info?.hex === true && info.terrain === 'water' && info.num === '', 'ocean: water, no num');
  check(info?.neighbors.s === 'e828263d84c6', 'ocean: the shore address is kept');
}

// 6. Markup left in a name (as the game sent it on Dec 19 2026)
{
  const info = parseRoomInfo(
    JSON.stringify({
      exits: { up: '', north: '', south: '' },
      area: 'nonhex',
      name: "{w}{c:bold:Healer's Hall}: & comfortable guest hall < n s u >",
      num: 'd8fa628d19cd',
    })
  );
  check(info?.name === "Healer's Hall", `markup: the name without it (${info?.name})`);
}

if (failed > 0) {
  console.error(`${failed} Room.Info assertion(s) failed`);
  process.exit(1);
}
console.log('PASS: Room.Info reads as live DartMUD sends it (hexes, town rooms, names)');
