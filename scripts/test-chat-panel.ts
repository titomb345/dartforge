/**
 * The chat window: what it shows (lib/chatView), and the real panel clicked
 * through in a linkedom page.
 */
import { parseHTML } from 'linkedom';
import type { ChatFilters, ChatMessage } from '../src/types/chat';
import type { ChatState } from '../src/contexts/ChatContext';
import { matchChatLine, signedWith } from '../src/lib/chatPatterns';
import { OutputFilter } from '../src/lib/outputFilter';
import {
  concernsMe,
  sameTurn,
  SpeakerColors,
  spokenTo,
  trimChat,
  typeTag,
  visibleChat,
  type ChatViewRules,
} from '../src/lib/chatView';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
Object.assign(window, { innerWidth: 1200, innerHeight: 800 });
Object.assign(window.HTMLElement.prototype, {
  getBoundingClientRect: () => ({ left: 0, top: 0, right: 50, bottom: 20, width: 50, height: 20 }),
});
const g = globalThis as unknown as Record<string, unknown>;
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(g, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  ResizeObserver: Observer,
  MutationObserver: Observer,
  IS_REACT_ACT_ENVIRONMENT: true,
});
(window.document as unknown as Record<string, unknown>).oninput = null;
const React = await import('react');
g.React = React;
const { act, createElement } = React;
const { createRoot } = await import('react-dom/client');
const { ChatPanel } = await import('../src/components/ChatPanel');
const { ChatProvider } = await import('../src/contexts/ChatContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { SignatureProvider } = await import('../src/contexts/SignatureContext');
const { SkillTrackerProvider } = await import('../src/contexts/SkillTrackerContext');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// --- reading lines ----------------------------------------------------------

const at = Date.now() - 3_600_000;
let minute = 0;
/** A line of the game as a message, a minute after the one before */
function line(text: string, sender?: string): ChatMessage {
  const m = matchChatLine(text, 'mazorn');
  if (!m) throw new Error(`not chat: ${text}`);
  return { ...m, ...(sender && { sender }), timestamp: new Date(at + ++minute * 60_000) };
}
const to = (text: string) => spokenTo(line(text));
same(
  [
    to("Ynsriel asks Kyfiri in magic, 'Would you mind?'"),
    to("Gaborn says to Zorp, 'Thats a dangerous game'"),
    to("Yirrict says to you in common, 'hi'"),
    to("Gaborn asks you, 'New bug?'"),
    to("Destiny says in magic, 'I told Sora in common, she said'"),
    to("Gaborn says, 'he said to Sora, ok'"),
    to("Nyerte says (OOC), 'says to Sora, x'"),
    to("Gaborn tells you 'bingo'"),
    to("A mental touch tells you: 'am I allowed to help? -Neo'"),
    to("You tell Gaborn 'yep'"),
    to("You say in common, 'My inscription'"),
    to("You say to Donovan in common, 'We have 3 members'"),
    to("You ask Sora in common, 'What are you doing?'"),
    to("Cap'n shouts in common, 'All aboard'"),
  ],
  [
    'Kyfiri',
    'Zorp',
    'you',
    'you',
    null,
    null,
    null,
    'you',
    'you',
    'Gaborn',
    null,
    'Donovan',
    'Sora',
    null,
  ],
  'whom each was said to'
);
const own = line("You ask Sora in common, 'What, again?'");
same(
  [own.isOwn, own.sender, own.to, own.language, own.message],
  [true, 'mazorn', 'Sora', 'common', 'What, again?'],
  'what you say to one person is chat too'
);
same(typeTag(line("Hidetora yells in common, 'Dai!'")), 'YELL', 'a yell says so');

// --- what is shown ----------------------------------------------------------

const says = line("Destiny says in magic, 'Hiya'");
const ooc = line("Nyerte says (OOC), 'wrapping presents'");
const tell = line("Gaborn tells you 'bingo'");
const named = line("Kyfiri says in common, 'ask Mazorn about it'");
const mine = line("You say to Destiny in common, 'hello there'");
const shout = line("Cap'n shouts in common, 'All aboard'");
const npc = line("Carrion says in common, 'grr'");
const others = [
  line("Bob says to Destiny in common, 'two'"),
  line("Destiny says to Bob in common, 'three'"),
];
const secret = line("Destiny says in adachian, 'xx'");
const messages = [says, ooc, tell, named, mine, shout, npc, secret];
const allOn: ChatFilters = { say: true, tell: true, ooc: true, shout: true, sz: true };
const rules: ChatViewRules = {
  filters: allOn,
  focus: null,
  search: '',
  hideOwn: true,
  muted: ["cap'n", 'Carrion'],
  hiddenLanguages: ['adachian'],
  me: 'mazorn',
};
const shows = (r: Partial<ChatViewRules>) => visibleChat(messages, { ...rules, ...r });
same(shows({}), [says, ooc, tell, named], 'all: tells of Creators too, no muted, hidden or own');
same(shows({ hideOwn: false }), [says, ooc, tell, named, mine], 'with what you say');
same(shows({ filters: { ...allOn, say: false } }), [ooc, tell], 'without says');
same(
  shows({ filters: { ...allOn, tell: false }, focus: { kind: 'type', type: 'tell' } }),
  [tell],
  'only tells, though the filter leaves them out'
);
same(shows({ focus: { kind: 'me' } }), [tell, named], 'to me: said to you, or your name in it');
same(
  shows({ focus: { kind: 'person', name: 'Destiny' } }),
  [says, mine],
  'one person: both sides, though own lines are hidden'
);
same(
  visibleChat([...messages, ...others], { ...rules, focus: { kind: 'person', name: 'Destiny' } }),
  [says, mine],
  'and not what goes on between them and others'
);
same(shows({ search: ' BINGO ' }), [tell], 'search');
same(shows({ search: 'nyer' }), [ooc], 'search a name');
same(shows({ search: 'gaborn bin' }), [tell], 'a name and a word');
same(shows({ search: 'gaborn wrapping' }), [], 'both have to be in it');

// A talk: what I say to the room around the time they speak belongs to it
const asks = line("Destiny says in common, 'are you coming?'");
const answer = line("You say in common, 'yes, in a minute'");
const early = { ...answer, timestamp: new Date(asks.timestamp.getTime() - 9 * 60_000) };
const later = { ...answer, timestamp: new Date(asks.timestamp.getTime() + 9 * 60_000) };
const toBob = line("You say to Bob in common, 'not you'");
same(
  visibleChat([early, asks, answer, toBob, later], {
    ...rules,
    focus: { kind: 'person', name: 'Destiny' },
  }),
  [asks, answer],
  'one person: my answers to the room too, not all I ever said'
);

// Improve announcements stay out, talk with a plus in it does not
const plus = (text: string) => !!matchChatLine(`Kliesta says (OOC), '${text}'`, 'mazorn');
same(
  ['+', 'parry+', 'spell casting +', '+hafted', 'magic theory ++', 'multi + (212)'].map(plus),
  [false, false, false, false, false, false],
  'announced improvements'
);
same(
  ['anyone have 2+ ropes to spare?', "My hands can't handle that much typing at 50+, really!"].map(
    plus
  ),
  [true, true],
  'talk with a plus in it'
);
same(
  [
    signedWith('hi there -Neo', '-Neo'),
    signedWith('hello-Neo', '-Neo'),
    signedWith('come here now', 'w'),
    signedWith('see you, W', 'W'),
    signedWith('hi', ''),
  ],
  [true, true, false, true, false],
  'a signature of letters is a word of its own'
);

// A line of the game that breaks right after an apostrophe
{
  const heard: string[] = [];
  const filter = new OutputFilter({ onChat: (m) => void heard.push(m.message) });
  const first = "Dislith says in spyder, 'Some orc told me some amulets got stolen from Healers'";
  filter.filter(`${first}\r\nHall last month.'\r\n`);
  same(
    heard.splice(0),
    ["Some orc told me some amulets got stolen from Healers' Hall last month."],
    'joined with the rest of it'
  );
  filter.filter(`${first}\r\nBob says in common, 'hi'\r\n`);
  same(heard.splice(0).length, 2, 'the next one is a message of its own');
  filter.filter(`${first}\r\n> `);
  same(heard.splice(0).length, 1, 'nothing follows: told at once');
  filter.filter("Dislith says in spyder, 'Some orc told me that they were at the old gate'\r\n");
  filter.filter("A sign says 'Healers'\r\n");
  same(
    heard.splice(0),
    ['Some orc told me that they were at the old gate'],
    'a line with room left was not broken'
  );
}
same(
  concernsMe(line("Sora says in common, 'Mazornite is a stone'"), 'mazorn'),
  false,
  'whole names'
);

const two = line("Destiny says in magic, 'Again'");
const three = line("Destiny says in common, 'Again'");
const late = { ...two, timestamp: new Date(two.timestamp.getTime() + 600_000) };
same(
  [sameTurn(two, { ...two }), sameTurn(two, three), sameTurn(two, late), sameTurn(two, ooc)],
  [true, false, false, false],
  'one turn: same speaker, language and time'
);

same(
  trimChat([tell, says, ooc, named, shout], 2),
  [tell, named, shout],
  'talk never pushes out a tell'
);
same(trimChat([tell, says, tell, tell, ooc], 2), [says, tell, tell, ooc], 'tells have a limit too');

const colors = new SpeakerColors();
const crowd = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal', 'Ida'].map((n) => ({
  ...says,
  sender: n,
}));
colors.learn(crowd);
const first = crowd.map((m) => colors.of(m.sender));
same(new Set(first).size, crowd.length, 'nine people talking: nine colors');
for (let i = 0; i < 40; i++) colors.learn([{ ...says, sender: `Extra${i}` }]);
same(
  crowd.map((m) => colors.of(m.sender)),
  first,
  'and they keep them'
);

// --- the panel --------------------------------------------------------------

let me = 'mazorn';
const calls: unknown[][] = [];
let chat = {
  messages,
  personToShow: null as string | null,
  showPerson: (name: string | null) => void (chat = { ...chat, personToShow: name }),
  filters: allOn,
  soundAlerts: { ...allOn, shout: false },
  newestFirst: true,
  hideOwnMessages: true,
  outgoingMessages: [{ id: 1, command: 'say hello', timestamp: new Date() }],
  mutedSenders: ["Cap'n", 'Carrion'],
  hiddenLanguages: ['adachian'],
  pingEvery: false,
  nameColors: {
    picked: { nyerte: '#6cb6ff' },
    who: { gaborn: 'red', destiny: 'brightMagenta', nyerte: 'yellow' },
    ready: true,
  } as ChatState['nameColors'],
  pingLanguages: ['common', 'magic'],
};
/** The values given, and any function asked for that notes its calls */
const stub = <T extends object>(base: T): never =>
  new Proxy(base, {
    get: (o, k) => (k in o ? o[k as keyof T] : (...a: unknown[]) => void calls.push([k, ...a])),
  }) as never;
const host = window.document.createElement('div') as unknown as HTMLElement;
window.document.body.appendChild(host as never);
const root = createRoot(host);
const settings = stub({
  panelFontSize: 11,
  chatFontSize: null,
  timestampFormat: '12h',
  gaggedNpcs: [],
});
const render = () => {
  const wrap = (p: unknown, value: unknown, child: React.ReactNode) =>
    createElement(p as React.FC<{ value: unknown }>, { value }, child);
  return act(async () =>
    root.render(
      wrap(
        AppSettingsProvider,
        settings,
        createElement(
          PanelProvider as unknown as React.FC<Record<string, unknown>>,
          { layout: { left: [], right: [] }, activePanel: 'chat' },
          wrap(
            SignatureProvider,
            stub({ sortedMappings: [] }),
            wrap(
              SkillTrackerProvider,
              stub({ activeCharacter: me }),
              wrap(ChatProvider, stub(chat), createElement(ChatPanel, {}))
            )
          )
        )
      )
    )
  );
};
const all = (sel: string) => [...window.document.querySelectorAll(sel)] as HTMLElement[];
const fire = (el: HTMLElement | undefined, type: string, what: string, extra: object = {}) => {
  if (!el) throw new Error(`not there: ${what}`);
  const e = Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), extra);
  return act(async () => void el.dispatchEvent(e as never));
};
const button = (name: string) =>
  all('button').find((b) => b.textContent!.trim() === name || b.getAttribute('title') === name);
const click = (name: string, extra?: object) => fire(button(name), 'click', name, extra);
const rows = () => all('[data-chat-row]').map((r) => r.textContent!.replace(/\s+/g, ' '));
const holds = (...parts: string[]) => {
  const got = rows();
  return got.length === parts.length && parts.every((p, i) => got[i].includes(p)) ? true : got;
};
const type = (sel: string, value: string) => {
  const el = all(sel)[0];
  const props = Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as {
    onChange: (e: unknown) => void;
  };
  return act(async () => props.onChange({ target: { value } }));
};

await render();
same(holds('about it', 'bingo', 'wrapping', 'Hiya'), true, 'newest on top');
same(host.textContent!.includes('azorn)'), false, 'no character name in the title');
const colorOf = (name: string) =>
  [...(button(name)!.getAttribute('style') ?? '').matchAll(/(?:^|;)color: ?([^;]+)/g)][0]?.[1];
same(
  [colorOf('Gaborn'), colorOf('Destiny'), colorOf('Nyerte')],
  ['#f90000', '#ff00ff', '#6cb6ff'],
  'names as on the who list, dark ones made readable, a picked color first'
);
await click('Tell');
same(holds('bingo'), true, 'only tells');
await click('Tell');
same(rows().length, 4, 'and back');
chat = { ...chat, personToShow: 'Gaborn' };
await render();
same(
  [holds('bingo'), chat.personToShow],
  [true, null],
  'asked for from the Social panel: only that person, and only once'
);
await click('Show everyone again');
await click('To me');
same(holds('about it', 'bingo'), true, 'to me');
await click('All');
same(rows().length, 4, 'all again');
await click('OOC', { ctrlKey: true });
same(
  calls.splice(0),
  [['setAllFilters', { ...allOn, ooc: false }]],
  'Ctrl+click leaves a kind out'
);
await click('Say');
await click('Say', { ctrlKey: true });
same(
  calls.splice(0),
  [['setAllFilters', { ...allOn, say: false }]],
  'from only says: all but says'
);
await click('To me');
await click('Shout', { ctrlKey: true });
same(
  calls.splice(0),
  [['setAllFilters', { ...allOn, shout: false }]],
  'from To me: all but shouts'
);
await click('Say');
await click('Tell', { ctrlKey: true });
same(
  calls.splice(0),
  [['setAllFilters', { say: true, tell: true, sz: false, ooc: false, shout: false }]],
  'from only says: tells beside them'
);
await fire(button('OOC'), 'contextmenu', 'OOC');
same(calls.splice(0), [['toggleSoundAlert', 'ooc']], 'right-click: its sound');

await fire(button('Destiny'), 'click', 'Destiny');
await click('Only Destiny and me');
same(holds('hello there', 'Hiya'), true, 'one person, with your side');
await click('Show everyone again');
await fire(all('[data-chat-row]')[1], 'contextmenu', 'row');
same(!!button('No sound for common'), false, 'a tell has no language');
await click('Delete');
same(calls.splice(0), [], 'deleting asks first');
await click('Click again to delete');
same(calls.splice(0), [], 'a double click is not a yes');
await act(async () => new Promise((done) => setTimeout(done, 520)));
await click('Click again to delete');
same(calls.splice(0), [['deleteMessage', tell.id]], 'then does it');
await fire(button('Destiny'), 'click', 'Destiny');
await fire(all('[title="Always show Destiny in this color"]')[1], 'click', 'a color');
same(calls.splice(0), [['pickNameColor', 'Destiny', '#ffb86c']], 'pick a color for a name');
await click('Mute Destiny');
same(calls.splice(0), [['muteSender', 'Destiny']], 'mute from the menu');
await click('Undo');
same(calls.splice(0), [['unmuteSender', 'Destiny']], 'and take it back at once');

await click('Search');
await type('input[placeholder="Search names and messages"]', 'bingo');
same(holds('bingo'), true, 'search');
await click('Close search');
same(rows().length, 4, 'closing it shows everything');

const gear = 'Sounds, muted people, languages, text size';
await click(gear);
await fire(
  all('button').find((b) => b.textContent!.startsWith('Muted people')),
  'click',
  'Muted people'
);
await type('input[placeholder="Find or mute a name"]', 'carr');
same(
  [host.textContent!.includes('Carrion'), host.textContent!.includes("Cap'n")],
  [true, false],
  'find a muted name'
);
const enter = () => fire(all('form')[0], 'submit', 'form');
await enter();
same(calls.splice(0), [], 'Enter while finding a name mutes nobody');
await click('Unmute Carrion');
same(calls.splice(0), [['unmuteSender', 'Carrion']], 'unmute');
await type('input[placeholder="Find or mute a name"]', 'Bob');
await enter();
same(calls.splice(0), [['muteSender', 'Bob']], 'a new name it does mute');
await fire(all('input')[0], 'keydown', 'Escape', { key: 'Escape' });
same(!!button('Say'), true, 'Escape goes back to the chat');

// A tell that comes in while something else is shown
await click('OOC');
const wasThere = chat.messages;
const secretly = { ...line("Gaborn tells you 'psst'"), timestamp: new Date(Date.now() + 1000) };
chat = { ...chat, messages: [...wasThere, secretly] };
await render();
same(
  [host.textContent!.includes('Gaborn told you something'), rows().length],
  [true, 1],
  'is mentioned'
);
await click('Show');
same([rows().length, holds('psst', 'about it', 'bingo', 'wrapping', 'Hiya')], [5, true], 'shown');
await click('Tell');
same(host.textContent!.includes('told you something'), false, 'not when it is on the page');
await click('Tell');
chat = { ...chat, messages: wasThere };
await render();

// Days: older ones follow at once, and a message ahead of the clock is today's
const days = () => all('.h-px.flex-1').map((d) => d.parentElement!.textContent!.trim());
const ago = (n: number) => new Date(Date.now() - n * 86_400_000);
chat = {
  ...chat,
  messages: [
    { ...tell, id: 9001, timestamp: ago(1) },
    { ...says, id: 9002, timestamp: ago(1) },
    { ...ooc, id: 9003, timestamp: new Date(Date.now() + 86_400_000) },
  ],
};
await render();
same(
  [rows()[0].includes('wrapping'), days().length],
  [true, 1],
  'after midnight the new day is on top, though the clock is behind'
);
await click('Tell');
same(
  [rows().length, days(), host.textContent!.includes('Nothing')],
  [1, ['Yesterday'], false],
  'nothing today: yesterday stands right there'
);
await click('Tell');
chat = { ...chat, messages: wasThere };
await render();

await click('Sent');
same(host.textContent!.includes('say hello'), true, 'what you sent');
await click('Chat');

// Messages while scrolled away from the newest, and a long history
const list = () => all('.overflow-y-auto')[0];
let top = 0;
const setList = () =>
  Object.defineProperties(list(), {
    scrollHeight: { value: 5000, configurable: true },
    clientHeight: { value: 300, configurable: true },
    scrollTop: { get: () => top, set: (v: number) => (top = v), configurable: true },
  });
setList();
top = 2000;
await fire(list(), 'scroll', 'list');
const add = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ ...line(`Sora says in common, 'n${i}'`) }));
chat = { ...chat, messages: [...messages, ...add(3)] };
await render();
same([top, !!button('3 new')], [2000, true], 'stays where you read, and says how many are new');
await click('Sent');
await click('Chat');
same([top, !!button('3 new')], [2000, true], 'a look at Sent does not lose the place');
await click('3 new');
same([top, !!button('3 new')], [0, false], 'click it to go there');
chat = { ...chat, messages: [...chat.messages, ...add(1)] };
await render();
same([top, !!button('1 new')], [0, false], 'at the newest it follows');
chat = { ...chat, messages: [...chat.messages, ...add(1000)] };
await render();
same(rows().length, 150, 'a long history is not put on the page at once');
top = 4600;
await fire(list(), 'scroll', 'list');
same(rows().length, 450, 'more comes as you scroll');

// Another character's history, numbered on its own
top = 2000;
await fire(list(), 'scroll', 'list');
me = 'trilok';
chat = { ...chat, messages: add(60).map((m) => ({ ...m, id: m.id + 100000 })) };
await render();
same(
  [top, all('button').some((b) => / new$/.test(b.textContent!))],
  [0, false],
  'nothing new in it'
);

console.log(`${checks - failures}/${checks} chat panel checks passed`);
process.exit(failures ? 1 : 0);
