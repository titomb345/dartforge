/**
 * Chat and improvements told twice, as text and as GMCP (src/lib/gmcpChat.ts,
 * src/lib/twinFilter.ts, parseImprove in src/lib/gmcpSkills.ts): every message
 * once, whichever side has it and whichever comes first.
 *
 * Usage: npx tsx scripts/test-gmcp-chat.ts
 */
import { isYell } from '../src/lib/chatPatterns';
import { matchSkillLine } from '../src/lib/skillPatterns';
import { parseImprove } from '../src/lib/gmcpSkills';
import { OutputFilter } from '../src/lib/outputFilter';
import { TWIN_WINDOW_MS, TwinFilter } from '../src/lib/twinFilter';
import type { ChatMessage } from '../src/types/chat';

let failed = 0;
function check(what: string, cond: boolean, got?: unknown) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${cond ? '' : ` (${JSON.stringify(got)})`}`);
  if (!cond) failed = 1;
}

type Step = string | Record<string, string>;
const say = (text: string, subtype = 'say') => ({ channel: 'say', subtype, talker: '', text });

/** Text lines and GMCP messages in order; what reaches the chat window */
function chat(...steps: Step[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  const filter = new OutputFilter({ onChat: (m) => out.push(m) });
  filter.activeCharacter = 'mazorn';
  filter.signatureResolver = (body) =>
    body.endsWith(' -Neo') ? { playerName: 'Neo', message: body.slice(0, -5) } : null;
  for (const s of steps) {
    if (typeof s === 'string') filter.filter(`${s}\r\n`);
    else filter.gmcpChat(JSON.stringify(s));
  }
  filter.reset();
  return out;
}
const brief = (ms: ChatMessage[]) =>
  ms.map((m) => `${m.type} ${m.sender}: ${m.message}`).join('; ');
function reaches(what: string, steps: Step[], want: string) {
  const got = brief(chat(...steps));
  check(what, got === want, got);
}

const HELLO = "Annie says in magic, 'Hello'";
reaches('text, then GMCP: once', [HELLO, say(HELLO)], 'say Annie: Hello');
reaches('GMCP, then text: once', [say(HELLO), HELLO], 'say Annie: Hello');
reaches('text alone (GMCP off)', [HELLO], 'say Annie: Hello');
reaches('GMCP alone', [say(HELLO)], 'say Annie: Hello');
reaches(
  'said twice: twice',
  [HELLO, HELLO, say(HELLO), say(HELLO)],
  'say Annie: Hello; say Annie: Hello'
);
reaches(
  'wrapped over two lines',
  [
    "Annie says in magic, 'a safe room. It's a",
    "higher ceiling'",
    say("Annie says in magic, 'a safe room. It's a\nhigher ceiling'"),
  ],
  "say Annie: a safe room. It's a higher ceiling"
);

const tell = (talker: string, text: string) => ({ channel: 'tell', talker, text });
reaches(
  'tell by name',
  ["Gaborn tells you 'not that one.'", tell('Gaborn', 'not that one.')],
  'tell Gaborn: not that one.'
);
{
  const own = chat("You tell Gaborn 'oh?'", tell('Mazorn', 'oh?'));
  check(
    'own tell once, with whom it went to',
    own.length === 1 && own[0].isOwn === true && own[0].to === 'Gaborn',
    own
  );
}
reaches(
  'a question by tell',
  ["Gaborn asks you 'oh?'", tell('Gaborn', 'oh?'), "You ask Gaborn 'eh?'", tell('Mazorn', 'eh?')],
  'tell Gaborn: oh?; tell mazorn: eh?'
);
reaches("a shopkeeper's list is no tell", ["Felora tells you, 'Here's what I've got:'"], '');
const magic = (subtype: string, text: string) => ({ channel: 'magic', subtype, talker: '', text });
reaches(
  'mental touch, signed',
  ["A mental touch tells you: 'may I help? -Neo'", magic('tell', 'may I help? -Neo')],
  'tell Neo: may I help?'
);
reaches('zephyr', [magic('zephyr', 'hi -Neo'), "A voice seems to say: 'hi -Neo'"], 'sz Neo: hi');

const ooc = (talker: string, text: string) => ({ channel: 'ooc', talker, text });
reaches('OOC', ["Annie says (OOC),'hi'", ooc('Annie', 'hi')], 'ooc Annie: hi');
reaches('own OOC once', ["You say (OOC), 'hi'", ooc('Mazorn', 'hi')], 'ooc mazorn: hi');
reaches(
  'improvements announced on OOC: kept out',
  ["Relic says (OOC),'hafted+'", ooc('Relic', 'hafted+')],
  ''
);
reaches(
  "one's own words don't hide another's",
  ["You say (OOC), 'hi'", ooc('Annie', 'hi')],
  'ooc mazorn: hi; ooc Annie: hi'
);
reaches(
  'announcement',
  [
    '[announcement] Gaborn : back soon',
    { channel: 'system', subtype: 'announcement', talker: '', text: 'Gaborn : back soon' },
  ],
  'ooc Gaborn: back soon'
);

const DEMON = "Carrion demon exclaims in dark_tongue, 'Mmmm, fresh meat!'";
reaches('a name of two words', [DEMON, say(DEMON)], 'say Carrion demon: Mmmm, fresh meat!');
const CAPN = "Cap'n shouts in common, 'All aboard for Argent!'";
reaches(
  'a name with an apostrophe',
  [CAPN, say(CAPN, 'shout')],
  "shout Cap'n: All aboard for Argent!"
);
reaches(
  'bells and emotes: no chat',
  [say('You hear the faint sound of bells.', 'shout'), say('Zebra nibbles.', 'emote')],
  ''
);
{
  const [m] = chat(say("Annie asks you in magic, 'Ready, are you?'"));
  check(
    'directed, with its language',
    m?.directed === true && m.language === 'magic' && m.message === 'Ready, are you?',
    m
  );
  const [other] = chat(say("The black knight says to Annie in common, 'Go'"));
  check(
    'to someone else',
    other?.sender === 'The black knight' && !other.directed && other.language === 'common',
    other
  );
  const [yell] = chat(say("Demon lord yells in common, 'Run'", 'yell'));
  const [shout] = chat(say("Annie shouts in common, 'he yells'", 'shout'));
  check('yells and shouts told apart', isYell(yell) && !isYell(shout));
}
{
  const f = new OutputFilter({ onChat: () => check('damaged messages: nothing', false) });
  for (const d of ['', '{', 'null', '[]', '{"channel":"say"}', '{"channel":"new","text":"x"}'])
    f.gmcpChat(d);
}
{
  const t = new TwinFilter();
  t.isTwin('text', 'parry', 0);
  check('too late to be the same', !t.isTwin('gmcp', 'parry', TWIN_WINDOW_MS + 1));
}
{
  const data = (o: object) => JSON.stringify({ who: 'Mazorn', is_pet: 0, skill: 'parry', ...o });
  const read = parseImprove(data({ rank: 'Mythic' }), 'Mazorn');
  check('improvement with its rank', read?.skill === 'parry' && read.rank === 'Mythic', read);
  check('without a rank', parseImprove(data({}), null)?.rank === null);
  check(
    "a pet's or another's: not ours",
    !parseImprove(data({ is_pet: 1 }), 'Mazorn') && !parseImprove(data({}), 'Trilok')
  );
}
{
  const improved = (skill: string) =>
    matchSkillLine(`* You think your ${skill} skill has improved. *`);
  check('an improvement by text', improved('parry')?.type === 'self-improve');
  check("a Creator's clue-by-four counts too", improved('enlightenment')?.type === 'self-improve');
}
process.exit(failed);
