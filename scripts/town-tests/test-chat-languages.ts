/**
 * Chat speech with no language (Creators, animals, NPCs) and the per-language
 * rules: which languages ping, which are kept out of the chat window.
 *
 *   npx tsx scripts/town-tests/test-chat-languages.ts
 */
import { matchChatLine, isIncompleteChatLine } from '../../src/lib/chatPatterns';
import {
  isHiddenLanguage,
  knownLanguages,
  languagePings,
  togglePingLanguage,
  toggleHiddenLanguage,
  cleanLanguageList,
  addPingLanguage,
  forgetLanguage,
  heardLanguages,
  canForgetLanguage,
} from '../../src/lib/chatLanguages';
import type { ChatMessage } from '../../src/types/chat';

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  if (!ok) {
    failures++;
    console.log(`FAIL ${label}${detail ? `: ${detail}` : ''}`);
  }
}

function chat(line: string) {
  return matchChatLine(line, 'Mazorn');
}

// --- Speech with no language (lines taken from real logs) ---
{
  const m = chat("Sindri says, 'Okay that looks pretty reasonable so far'");
  check('creator say matched', m?.type === 'say' && m.sender === 'Sindri', JSON.stringify(m));
  check('creator say has no language', m?.language === undefined);
  check('creator say not directed', !m?.directed);

  const d = chat("Darissa says to you, 'Child, I am Darissa, servant of Martin, god of life.'");
  check('directed no-language say', d?.type === 'say' && d.directed === true, JSON.stringify(d));

  const a = chat("Darissa asks you, 'What is your choice?'");
  check('asks you, no language', a?.type === 'say' && a.directed === true, JSON.stringify(a));

  const e = chat("Duck exclaims, 'Aflac!'");
  check(
    'animal exclaim matched',
    e?.type === 'say' && e.sender === 'Duck' && e.message === 'Aflac!'
  );

  const y = chat("Hidetora yells, 'Dai!'");
  check('no-language yell is a shout', y?.type === 'shout' && y.language === undefined);

  check('multi-word NPC not matched', chat("The guard says, 'Halt'") === null);
  check('wrapped no-language say buffers', isIncompleteChatLine("Sindri says, 'Okay so it should"));
}

// --- Existing speech is unchanged ---
{
  const l = chat("Bob says in adachian, 'Jistrgol suhalan'");
  check('language say', l?.type === 'say' && l.language === 'adachian', JSON.stringify(l));
  const t = chat("Ynsriel asks Kyfiri in magic, 'Would you mind?'");
  check('say to someone in a language', t?.language === 'magic', JSON.stringify(t));
  const o = chat("Bob says (OOC), 'hello'");
  check('ooc still ooc', o?.type === 'ooc' && o.sender === 'Bob', JSON.stringify(o));
  const own = chat("You say in common, 'hi'");
  check('own say', own?.isOwn === true && own.language === 'common');
  check('ooc improve still skipped', chat("Bob says (OOC), 'spell casting +'") === null);
}

// --- Language rules ---
const say = (language?: string): Pick<ChatMessage, 'type' | 'language'> => ({
  type: 'say',
  language,
});
{
  const every = { pingEvery: true, pingLanguages: ['common', 'magic'] };
  const only = { pingEvery: false, pingLanguages: ['common', 'magic'] };
  check('every language pings with the switch on', languagePings(say('adachian'), every));
  check('adachian quiet when only common/magic', !languagePings(say('adachian'), only));
  check('magic pings', languagePings(say('magic'), only));
  check('case does not matter', languagePings(say('Magic'), only));
  check('no-language speech always pings', languagePings(say(undefined), only));
  check('ooc always pings', languagePings({ type: 'ooc' }, only));
  check('tells always ping', languagePings({ type: 'tell', language: 'x' }, only));

  check('hidden language', isHiddenLanguage(say('adachian'), ['adachian']));
  check('other language not hidden', !isHiddenLanguage(say('common'), ['adachian']));
  check('no language never hidden', !isHiddenLanguage(say(undefined), ['adachian']));

  // The list is its own thing: editing it never touches the switch, and the
  // switch never touches the list (the bug: turning "every" on threw it away)
  const withAdachian = togglePingLanguage(only.pingLanguages, 'Adachian');
  check(
    'speaker adds to the list',
    JSON.stringify(withAdachian) === '["common","magic","adachian"]',
    JSON.stringify(withAdachian)
  );
  check('speaker takes it off again', togglePingLanguage(withAdachian, 'adachian').length === 2);
  const typed = addPingLanguage(['common'], '  Dark Tongue ');
  check(
    'typed name cleaned',
    JSON.stringify(typed) === '["common","dark_tongue"]',
    JSON.stringify(typed)
  );
  check('typing a listed name changes nothing', addPingLanguage(typed, 'common') === typed);
  check('blank typed name ignored', addPingLanguage(typed, '   ') === typed);

  const forgot = forgetLanguage(
    { pingLanguages: ['common', 'dfdfdf'], hiddenLanguages: ['dfdfdf'] },
    'dfdfdf'
  );
  check(
    'delete takes it off both lists',
    JSON.stringify(forgot) === '{"pingLanguages":["common"],"hiddenLanguages":[]}',
    JSON.stringify(forgot)
  );
  const heard = heardLanguages([{ type: 'say', language: 'northern' }] as ChatMessage[]);
  check('typed-in language can be deleted', canForgetLanguage('dfdfdf', heard));
  check('spoken language cannot be deleted', !canForgetLanguage('northern', heard));
  check('common cannot be deleted', !canForgetLanguage('common', heard));

  const hidden = toggleHiddenLanguage([], 'Adachian');
  check('hide stores lowercase', JSON.stringify(hidden) === '["adachian"]');
  check('unhide', toggleHiddenLanguage(hidden, 'adachian').length === 0);

  // Nothing spoken yet: only common and magic (no built-in list, since some
  // languages are secret)
  const empty = knownLanguages([], { pingLanguages: [], hiddenLanguages: [] });
  check(
    'only common and magic before anything is spoken',
    JSON.stringify(empty) === '["common","magic"]',
    JSON.stringify(empty)
  );

  // Languages spoken, hidden or typed in show up, sorted after the pinned two
  const msgs = [
    { type: 'say', language: 'northern' },
    { type: 'say', language: 'common' },
    { type: 'ooc' },
    { type: 'say' },
  ] as ChatMessage[];
  const list = knownLanguages(msgs, {
    pingLanguages: ['common', 'magic', 'western'],
    hiddenLanguages: ['adachian'],
  });
  check(
    'spoken, hidden and typed-in languages listed',
    JSON.stringify(list) === JSON.stringify(['common', 'magic', 'adachian', 'northern', 'western']),
    JSON.stringify(list)
  );

  check('nothing stored reads as no list', cleanLanguageList(null) === null);
  check(
    'stored list cleaned',
    JSON.stringify(cleanLanguageList([' Magic', 'magic', 3, ''])) === '["magic"]'
  );
}

if (failures === 0) console.log('PASS — chat languages (no-language speech, ping and hide rules)');
else process.exit(1);
