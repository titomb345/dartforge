/** Castles and guilds: the game's lists as it printed them, and who belongs where */
import {
  applyList,
  belongsTo,
  changePerson,
  EMPTY_BOOK,
  HOUSES,
  houseView,
  learnFromWho,
  likelyFlag,
  ListReader,
  postIn,
  PUT_BACK,
  putIn,
  sanitizeBook,
  typedName,
  type ListRead,
  type SocialBook,
} from '../src/lib/social';
import { buildWhoSnapshot } from '../src/lib/whoPatterns';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}
const at = (day: string, hour = 12) =>
  new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).getTime();
function read(text: string, time = 1000): ListRead | null {
  const reader = new ListReader();
  let got: ListRead | null = null;
  for (const line of text.split('\n')) got = reader.feed(line, time) ?? got;
  return reader.finish() ?? got;
}

// Dec 7 2026, live
const MAGES = `                            The Mages Guild                           
                    ==============================                    
                               Archmage                               
  Cattlemore, Fennok (Earth Master), Morwyn (Air Master), Radmer (Water
                      Master), Rolman (Guildmaster)

                                Master                                
                           Ned (Fire Master)

                                 Adept                                
                 Aumil (Intendant), Elvia, Lyman, Perr

                              Journeyman                              
                            Brend, Lorianna

                              Apprentice                              
                         Deka, Drews, Strumond

                                Novice                                

                               Emeritus                               
  Abelard, Alberon, Alisa, Arbennor, Carol, Cassen, Dalen, Darwenlo,
                    Quint, Rook, Selwyna, Valdemar

                               Associate                              
`;
const PLAQUE = `The golden plaque reads:

       Blackhold: Baron Merrin
                  Baron Moss
                  Sir Krust
                  Master Rothgar
    Dawn's Glory: Baron Derrik
     Dismal Keep: Marquis Wulmar, Overlord of Blackhold
                  Marquis Jorik
Silverwood Reach: Baroness Zeke`;

const mages = read(MAGES);
const roster = mages?.kind === 'guild' ? mages.roster : null;
same(mages?.kind === 'guild' && mages.tag, 'MG', 'the mages');
same(
  roster?.groups.map((g) => [g.rank, g.members.length]),
  [
    ['Archmage', 5],
    ['Master', 1],
    ['Adept', 4],
    ['Journeyman', 2],
    ['Apprentice', 3],
    ['Novice', 0],
    ['Emeritus', 12],
    ['Associate', 0],
  ],
  'every rank, the empty ones too'
);
same(
  roster?.groups[0].members[3],
  { name: 'Radmer', post: 'Water Master' },
  'a post broken over two lines'
);
const bells = MAGES.replace(
  '\n                                Master  ',
  '\nYou hear the solemn pealing of the church bells announcing the hour of Compline.\n\n                                Master  '
);
same(
  (read(bells) as { roster: unknown } | null)?.roster,
  roster,
  'a line in between changes nothing'
);
same(read(`> ${MAGES}`)?.kind, 'guild', 'behind a prompt');
same(read(MAGES.split('\n').slice(0, 9).join('\n')), null, 'one cut short is left alone');
same(read('                    The Mages Guild\nis what the sign says.'), null, 'only the name');
const twice = new ListReader();
const got = `${MAGES}\n${MAGES}`.split('\n').map((l) => twice.feed(l, 1000));
same(got.filter(Boolean).length, 1, 'read twice in a row: the first ends as the second starts');
const later = new ListReader();
MAGES.split('\n').forEach((l) => later.feed(l, 1000));
same(later.feed('Entry Hall', 9000)?.kind, 'guild', 'a line much later ends it');
same(later.reading, false, 'and nothing is read after');

const plaque = read(PLAQUE);
same(
  plaque?.kind === 'plaque' &&
    Object.entries(plaque.plaque.castles).map(([tag, n]) => [
      tag,
      n.map((x) => `${x.honor} ${x.name}`),
    ]),
  [
    ['BH', ['Baron Merrin', 'Baron Moss', 'Sir Krust', 'Master Rothgar']],
    ['DG', ['Baron Derrik']],
    ['DK', ['Marquis Wulmar', 'Marquis Jorik']],
    ['SR', ['Baroness Zeke']],
  ],
  'the plaque'
);
same(read(`${PLAQUE}\nZorp is not currently logged in.`), plaque, 'ended by the next line');
same(read('The golden plaque reads:\n\nNothing much.'), null, 'an empty one is not taken');
same(
  read(PLAQUE.replace('\n     Dismal', '\nA bell tolls.\n     Dismal')),
  plaque,
  'a line in the middle of the plaque changes nothing'
);
const both = new ListReader();
const three = `${PLAQUE}\n${MAGES}`.split('\n').map((l) => both.feed(l, 1000));
same(three.find(Boolean), plaque, 'a guild list right after it is no noble');
const busy = new ListReader();
PLAQUE.split('\n').forEach((l) => busy.feed(l, 1000));
busy.feed('Bort growls.', 2500);
same(busy.feed('Bort growls.', 3500)?.kind, 'plaque', 'other lines do not keep it open');

// Who list
const who = (day: string, ...lines: string[]) => ({
  ...buildWhoSnapshot(lines.map((l) => `${l}      Vibrant`)),
  timestamp: at(day),
});
const titles: Record<string, string> = { 'a silver insomniac': 'Jane', 'a black soul': 'Ned' };
const learn = (book: SocialBook, day: string, ...lines: string[]) =>
  learnFromWho(book, who(day, ...lines), (t) => titles[t] ?? null);

same(
  who('2026-11-01', '[MG] Dimitri the human').players.map((p) => [p.guild, p.name, p.state]),
  [['MG', 'Dimitri the human', 'vibrant']],
  'a name that begins like a state'
);

let book = learn(
  EMPTY_BOOK,
  '2026-11-01',
  '[SR] Jane the human',
  '[DK] Delphie the gnome',
  '[BH] Reeve the rowan',
  '[DK] Duke Wulmar the braman'
);
if (plaque)
  book = applyList(book, {
    ...plaque,
    plaque: { ...(plaque as { plaque: never }).plaque, at: at('2026-11-29') },
  } as ListRead);
if (mages?.kind === 'guild')
  book = applyList(book, { ...mages, roster: { ...mages.roster, at: at('2026-12-07') } });
book = learn(
  book,
  '2026-12-24',
  'a silver insomniac',
  'a black soul',
  'a crafty hatchling',
  'Gorlam the braman',
  '[DG] Mistress Delphie the gnome',
  'Lady Zeke the braman'
);
same([belongsTo(book, 'Jane')?.tag, likelyFlag(book, 'jane')], ['SR', 'SR'], 'Jane keeps her flag');
same(
  [belongsTo(book, 'Ned')?.tag, likelyFlag(book, 'Ned')],
  ['MG', null],
  'on the list, but never seen with the flag: none (trial members may not fly it)'
);
same(
  likelyFlag(learn(book, '2026-12-20', '[MG] Ned the human'), 'Ned'),
  'MG',
  'seen with it once: his'
);
same(book.people.jane.seen, new Date(at('2026-12-24')).setHours(0, 0, 0, 0), 'seen behind a title');
same(Object.keys(book.people).includes('a crafty hatchling'), false, 'an unknown title is nobody');
same(likelyFlag(book, 'Gorlam'), null, 'none for one nothing is known of');
same(belongsTo(book, 'Delphie'), { tag: 'DG', from: 'who' }, 'the newest flag counts');
same(learn(book, '2026-12-24', 'Gorlam the braman') === book, true, 'nothing new, the same book');

const sr = houseView(book, 'SR');
same(
  sr.groups.map((g) => [g.label, g.members.map((m) => [m.name, m.post])]),
  [
    [null, [['Zeke', 'Lady']]],
    ['Others', [['Jane', null]]],
  ],
  'a newer title than on the plaque'
);
same(
  houseView(book, 'BH').groups.map((g) => g.members.map((m) => m.name)),
  [['Merrin', 'Moss', 'Krust', 'Rothgar'], ['Reeve']],
  'nobles in order, then the others'
);
same(
  houseView(book, 'DK').groups[0].members[0],
  { name: 'Wulmar', post: 'Marquis', seen: new Date(at('2026-11-01')).setHours(0, 0, 0, 0) },
  'the plaque was newer'
);

// Left the guild: on who with the flag, then a newer list without them
let left = learn(EMPTY_BOOK, '2026-10-01', '[MG] Sable the elf');
same(belongsTo(left, 'Sable')?.tag, 'MG', 'in it by the flag');
if (mages?.kind === 'guild')
  left = applyList(left, { ...mages, roster: { ...mages.roster, at: at('2026-12-07') } });
same(belongsTo(left, 'Sable'), null, 'out of it by a newer list');
left = learn(left, '2026-12-20', '[MG] Sable the elf');
same(
  houseView(left, 'MG')
    .groups.map((g) => g.label)
    .slice(-2),
  ['Not on the list', 'Emeritus'],
  'joined since: shown apart, before those who left'
);
same(belongsTo(left, 'Quint'), null, 'an emeritus gets no flag');

// The player's word
const titled = (b: SocialBook, tag: 'BH' | 'DK') =>
  houseView(b, tag).groups.flatMap((g) => g.members.map((m) => `${m.post ?? '-'} ${m.name}`));
let mine = changePerson(book, 'Vera', { castle: 'BH', title: 'Castellan' });
same(titled(mine, 'BH').slice(-2), ['Castellan Vera', '- Reeve'], 'added by hand');
mine = changePerson(mine, 'Jane', putIn(null));
same([belongsTo(mine, 'Jane'), likelyFlag(mine, 'Jane')], [null, null], 'taken out by hand');
same(belongsTo(changePerson(mine, 'Jane', PUT_BACK), 'Jane')?.tag, 'SR', 'and undone');
mine = changePerson(mine, 'Ned', putIn(null));
same(
  houseView(mine, 'MG').groups.some((g) => g.members.some((m) => m.name === 'Ned')),
  false,
  'over a guild list too'
);
// What is cut short never replaces what is whole
const cut = MAGES.split('\n').slice(0, 20).join('\n');
same(read(cut)?.kind, 'guild', 'a list cut off late looks like one');
same(applyList(book, read(cut)!) === book, true, 'but is not put over the whole one');
const oneCastle = read(PLAQUE.split('\n').slice(0, 6).join('\n'))!;
same(applyList(book, oneCastle) === book, true, 'nor a plaque with only its first castle');

/** Every castle and guild that shows them */
const inside = (b: SocialBook, name: string) =>
  HOUSES.filter((h) =>
    houseView(b, h.tag).groups.some((g) => !g.past && g.members.some((m) => m.name === name))
  ).map((h) => h.tag);
// Titles that went, and a new flag
const later2 = learn(book, '2026-12-25', '[BH] Krust the spyder', '[HG] Jane the human');
same(titled(later2, 'BH')[2], 'Master Rothgar', 'Krust is on without his "Sir": it is gone');
same(
  [belongsTo(later2, 'Jane')?.tag, likelyFlag(later2, 'Jane'), inside(later2, 'Jane')],
  ['HG', 'HG', ['HG']],
  "a guild's flag flown later: out of the castle"
);

// One place each, a castle or a guild, whoever says so
const moved = changePerson(book, 'Ned', { ...putIn('BH'), title: 'Castellan' });
same(inside(book, 'Ned'), ['MG'], 'in a guild by its list');
same(
  [inside(moved, 'Ned'), belongsTo(moved, 'Ned')],
  [['BH'], { tag: 'BH', from: 'you' }],
  'moved'
);
same(
  (({ name, castle, guild, title }) => [name, castle, guild, title])(
    changePerson(moved, 'Ned', putIn('HG')).people.ned
  ),
  ['Ned', null, 'HG', undefined],
  'and moved on: the title stays behind'
);
const twoSet = changePerson(book, 'Ned', { castle: 'DK', guild: 'HG' });
same(inside(twoSet, 'Ned'), ['DK'], 'two set by an older version: one of them');
same(
  inside(changePerson(book, 'Ned', { castle: null }), 'Ned'),
  ['MG'],
  'out of any castle, set by an older version, says nothing of a guild'
);
if (mages?.kind === 'guild') {
  const knight = learn(book, '2026-12-20', '[SR] Ned the human');
  same(inside(knight, 'Ned'), ['SR'], 'a flag newer than the list');
  const later = { ...mages, roster: { ...mages.roster, at: at('2026-12-26') } };
  same(inside(applyList(knight, later), 'Ned'), ['MG'], 'a list newer than the flag');
}
same(
  titled(changePerson(book, 'Merrin', { castle: 'DK' }), 'DK').at(-1),
  '- Merrin',
  'the title of the old castle does not come along'
);
same(
  ['Baron Merrin', 'merrin', 'Lady Rowena the elf', '  ', 'Master'].map(typedName),
  ['Merrin', 'Merrin', 'Rowena', null, 'Master'],
  'a name typed with its title'
);
same(sanitizeBook(JSON.parse(JSON.stringify(mine))), mine, 'saved and loaded');
same(sanitizeBook({ people: { x: 5, y: null }, rosters: { ZZ: {} } }), EMPTY_BOOK, 'junk left out');

// Titles: two rulers at most, one title for both, and gone when the plaque leaves it out
const plaqueOn = (b: SocialBook, day: string) =>
  plaque?.kind === 'plaque'
    ? applyList(b, { kind: 'plaque', plaque: { ...plaque.plaque, at: at(day) } })
    : b;
let dk = learn(EMPTY_BOOK, '2026-07-29', '[DK] Princess Kora the mohnkee');
same(titled(dk, 'DK'), ['Princess Kora'], 'a title from who');
dk = plaqueOn(dk, '2026-11-29');
same(titled(dk, 'DK'), ['Marquis Wulmar', 'Marquis Jorik', '- Kora'], 'not on a newer plaque');
dk = learn(dk, '2026-12-02', '[DK] Count Wulmar the braman');
same(titled(dk, 'DK').slice(0, 2), ['Count Wulmar', 'Count Jorik'], 'fealty moves both titles');
dk = learn(dk, '2026-12-05', '[DK] Countess Selma the mohnkee');
same(
  titled(dk, 'DK'),
  ['Count Wulmar', 'Countess Selma', '- Kora', '- Jorik'],
  'a third one takes the place of who was seen longest ago'
);
dk = learn(dk, '2026-12-06', '[DK] Wulmar the braman');
same(
  titled(dk, 'DK').slice(0, 2),
  ['Count Jorik', 'Countess Selma'],
  'on who without a title: no longer has it'
);
let cleared = changePerson(dk, 'Jorik', { title: '' });
same(titled(cleared, 'DK').includes('- Jorik'), true, 'cleared by hand');
cleared = changePerson(cleared, 'Jorik', { title: undefined });
same(titled(cleared, 'DK').includes('Count Jorik'), true, 'and undone');
same(
  titled(plaqueOn(EMPTY_BOOK, '2026-11-29'), 'BH'),
  ['Baron Merrin', 'Baron Moss', 'Sir Krust', 'Master Rothgar'],
  'knights and masters do not count as rulers'
);
const bh = learn(plaqueOn(EMPTY_BOOK, '2026-11-29'), '2026-12-10', '[BH] Mistress Vera the elf');
same(
  titled(bh, 'BH'),
  ['Baron Merrin', 'Baron Moss', 'Sir Krust', 'Mistress Vera', '- Rothgar'],
  'a new mage takes over from the old one'
);
let office = mages?.kind === 'guild' ? applyList(EMPTY_BOOK, mages) : EMPTY_BOOK;
office = changePerson(office, 'Ned', { post: '' });
same(postIn(office, 'MG', 'Ned'), '', 'an office cleared by hand');
same(postIn(office, 'MG', 'Fennok'), 'Earth Master', 'the others keep theirs');

console.log(`${checks - failures}/${checks} social checks passed`);
process.exit(failures ? 1 : 0);
