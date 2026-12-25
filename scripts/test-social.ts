/** Castles and guilds: the game's lists as it printed them, and who belongs where */
import {
  applyList,
  castleOf,
  changePerson,
  EMPTY_BOOK,
  guildOf,
  houseView,
  learnFromWho,
  likelyFlag,
  ListReader,
  postIn,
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
  Castlehoff, Fizban (Earth Master), Moirai (Air Master), Radulf (Water
                      Master), Rikter (Guildmaster)

                                Master                                
                           Neo (Fire Master)

                                 Adept                                
                 Auril (Intendant), Esira, Lyell, Pato

                              Journeyman                              
                            Braid, Lavender

                              Apprentice                              
                         Dema, Dreys, Stringer

                                Novice                                

                               Emeritus                               
  Abraxas, Alastor, Alhia, Arphaxad, Calyx, Camber, Danor, Darlanyu,
                    Quell, Rith, Scarlet, Vladymir

                               Associate                              
`;
const PLAQUE = `The golden plaque reads:

       Blackhold: Baron Merkle
                  Baron Moot
                  Sir Kraxx
                  Master Rukthar
    Dawn's Glory: Baron Deohji
     Dismal Keep: Marquis Wuorlu, Overlord of Blackhold
                  Marquis Jnari
Silverwood Reach: Baroness Zorp`;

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
  { name: 'Radulf', post: 'Water Master' },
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
    ['BH', ['Baron Merkle', 'Baron Moot', 'Sir Kraxx', 'Master Rukthar']],
    ['DG', ['Baron Deohji']],
    ['DK', ['Marquis Wuorlu', 'Marquis Jnari']],
    ['SR', ['Baroness Zorp']],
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
const titles: Record<string, string> = { 'a silver insomniac': 'Annie', 'a black soul': 'Neo' };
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
  '[SR] Annie the human',
  '[DK] Destiny the gnome',
  '[BH] Relic the rowan',
  '[DK] Duke Wuorlu the braman'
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
  'Gorjin the braman',
  '[DG] Mistress Destiny the gnome',
  'Lady Zorp the braman'
);
same(
  [castleOf(book, 'Annie')?.tag, likelyFlag(book, 'annie')],
  ['SR', 'SR'],
  'Annie keeps her flag'
);
same(
  [guildOf(book, 'Neo')?.tag, likelyFlag(book, 'Neo')],
  ['MG', null],
  'on the list, but never seen with the flag: none (trial members may not fly it)'
);
same(
  likelyFlag(learn(book, '2026-12-20', '[MG] Neo the human'), 'Neo'),
  'MG',
  'seen with it once: his'
);
same(
  book.people.annie.seen,
  new Date(at('2026-12-24')).setHours(0, 0, 0, 0),
  'seen behind a title'
);
same(Object.keys(book.people).includes('a crafty hatchling'), false, 'an unknown title is nobody');
same(likelyFlag(book, 'Gorjin'), null, 'none for one nothing is known of');
same(castleOf(book, 'Destiny'), { tag: 'DG', from: 'who' }, 'the newest flag counts');
same(learn(book, '2026-12-24', 'Gorjin the braman') === book, true, 'nothing new, the same book');

const sr = houseView(book, 'SR');
same(
  sr.groups.map((g) => [g.label, g.members.map((m) => [m.name, m.post])]),
  [
    [null, [['Zorp', 'Lady']]],
    ['Others', [['Annie', null]]],
  ],
  'a newer title than on the plaque'
);
same(
  houseView(book, 'BH').groups.map((g) => g.members.map((m) => m.name)),
  [['Merkle', 'Moot', 'Kraxx', 'Rukthar'], ['Relic']],
  'nobles in order, then the others'
);
same(
  houseView(book, 'DK').groups[0].members[0],
  { name: 'Wuorlu', post: 'Marquis', seen: new Date(at('2026-11-01')).setHours(0, 0, 0, 0) },
  'the plaque was newer'
);

// Left the guild: on who with the flag, then a newer list without them
let left = learn(EMPTY_BOOK, '2026-10-01', '[MG] Sable the elf');
same(guildOf(left, 'Sable')?.tag, 'MG', 'in it by the flag');
if (mages?.kind === 'guild')
  left = applyList(left, { ...mages, roster: { ...mages.roster, at: at('2026-12-07') } });
same(guildOf(left, 'Sable'), null, 'out of it by a newer list');
left = learn(left, '2026-12-20', '[MG] Sable the elf');
same(
  houseView(left, 'MG')
    .groups.map((g) => g.label)
    .slice(-2),
  ['Not on the list', 'Emeritus'],
  'joined since: shown apart, before those who left'
);
same(guildOf(left, 'Quell'), null, 'an emeritus gets no flag');

// The player's word
const titled = (b: SocialBook, tag: 'BH' | 'DK') =>
  houseView(b, tag).groups.flatMap((g) => g.members.map((m) => `${m.post ?? '-'} ${m.name}`));
let mine = changePerson(book, 'Vana', { castle: 'BH', title: 'Castellan' });
same(titled(mine, 'BH').slice(-2), ['Castellan Vana', '- Relic'], 'added by hand');
mine = changePerson(mine, 'Annie', { castle: null });
same([castleOf(mine, 'Annie'), likelyFlag(mine, 'Annie')], [null, null], 'taken out by hand');
same(
  castleOf(changePerson(mine, 'Annie', { castle: undefined }), 'Annie')?.tag,
  'SR',
  'and undone'
);
mine = changePerson(mine, 'Neo', { guild: null });
same(
  houseView(mine, 'MG').groups.some((g) => g.members.some((m) => m.name === 'Neo')),
  false,
  'over a guild list too'
);
// What is cut short never replaces what is whole
const cut = MAGES.split('\n').slice(0, 20).join('\n');
same(read(cut)?.kind, 'guild', 'a list cut off late looks like one');
same(applyList(book, read(cut)!) === book, true, 'but is not put over the whole one');
const oneCastle = read(PLAQUE.split('\n').slice(0, 6).join('\n'))!;
same(applyList(book, oneCastle) === book, true, 'nor a plaque with only its first castle');

// Titles that went, and flags of both kinds
const later2 = learn(book, '2026-12-25', '[BH] Kraxx the spyder', '[HG] Annie the human');
same(titled(later2, 'BH')[2], 'Master Rukthar', 'Kraxx is on without his "Sir": it is gone');
same(
  [castleOf(later2, 'Annie')?.tag, guildOf(later2, 'Annie')?.tag, likelyFlag(later2, 'Annie')],
  ['SR', 'HG', 'HG'],
  "a guild's flag flown later leaves her in the castle"
);
same(
  titled(changePerson(book, 'Merkle', { castle: 'DK' }), 'DK').at(-1),
  '- Merkle',
  'the title of the old castle does not come along'
);
same(
  ['Baron Merkle', 'merkle', 'Lady Rowena the elf', '  ', 'Master'].map(typedName),
  ['Merkle', 'Merkle', 'Rowena', null, 'Master'],
  'a name typed with its title'
);
same(sanitizeBook(JSON.parse(JSON.stringify(mine))), mine, 'saved and loaded');
same(sanitizeBook({ people: { x: 5, y: null }, rosters: { ZZ: {} } }), EMPTY_BOOK, 'junk left out');

// Titles: two rulers at most, one title for both, and gone when the plaque leaves it out
const plaqueOn = (b: SocialBook, day: string) =>
  plaque?.kind === 'plaque'
    ? applyList(b, { kind: 'plaque', plaque: { ...plaque.plaque, at: at(day) } })
    : b;
let dk = learn(EMPTY_BOOK, '2026-07-29', '[DK] Princess Kate the mohnkee');
same(titled(dk, 'DK'), ['Princess Kate'], 'a title from who');
dk = plaqueOn(dk, '2026-11-29');
same(titled(dk, 'DK'), ['Marquis Wuorlu', 'Marquis Jnari', '- Kate'], 'not on a newer plaque');
dk = learn(dk, '2026-12-02', '[DK] Count Wuorlu the braman');
same(titled(dk, 'DK').slice(0, 2), ['Count Wuorlu', 'Count Jnari'], 'fealty moves both titles');
dk = learn(dk, '2026-12-05', '[DK] Countess Sonea the mohnkee');
same(
  titled(dk, 'DK'),
  ['Count Wuorlu', 'Countess Sonea', '- Kate', '- Jnari'],
  'a third one takes the place of who was seen longest ago'
);
dk = learn(dk, '2026-12-06', '[DK] Wuorlu the braman');
same(
  titled(dk, 'DK').slice(0, 2),
  ['Count Jnari', 'Countess Sonea'],
  'on who without a title: no longer has it'
);
let cleared = changePerson(dk, 'Jnari', { title: '' });
same(titled(cleared, 'DK').includes('- Jnari'), true, 'cleared by hand');
cleared = changePerson(cleared, 'Jnari', { title: undefined });
same(titled(cleared, 'DK').includes('Count Jnari'), true, 'and undone');
same(
  titled(plaqueOn(EMPTY_BOOK, '2026-11-29'), 'BH'),
  ['Baron Merkle', 'Baron Moot', 'Sir Kraxx', 'Master Rukthar'],
  'knights and masters do not count as rulers'
);
const bh = learn(plaqueOn(EMPTY_BOOK, '2026-11-29'), '2026-12-10', '[BH] Mistress Vana the elf');
same(
  titled(bh, 'BH'),
  ['Baron Merkle', 'Baron Moot', 'Sir Kraxx', 'Mistress Vana', '- Rukthar'],
  'a new mage takes over from the old one'
);
let office = mages?.kind === 'guild' ? applyList(EMPTY_BOOK, mages) : EMPTY_BOOK;
office = changePerson(office, 'Neo', { post: '' });
same(postIn(office, 'MG', 'Neo'), '', 'an office cleared by hand');
same(postIn(office, 'MG', 'Fizban'), 'Earth Master', 'the others keep theirs');

console.log(`${checks - failures}/${checks} social checks passed`);
process.exit(failures ? 1 : 0);
