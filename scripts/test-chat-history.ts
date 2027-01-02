/** Saving chat: nothing lost or doubled, whenever the app stops, and the large file left alone */
import { parseHTML } from 'linkedom';
import type { ChatMessage } from '../src/types/chat';
const { window } = parseHTML('<!doctype html><html><body><div id="r"></div></body></html>');
Object.assign(globalThis, {
  window,
  document: window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.assign(window.document, { oninput: null, hasFocus: () => true });
const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { DataStoreContext } = await import('../src/contexts/DataStoreContext');
const { useChatMessages } = await import('../src/hooks/useChatMessages');
const { matchChatLine } = await import('../src/lib/chatPatterns');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

type Files = Record<string, Record<string, unknown>>;
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** The files after every write, so a crash after any of them can be played */
let disk: Files = {};
let states: Files[] = [];
let writes: Record<string, number> = {};
const held = new Set<string>();
let onDisk: Files = {};
let duringLoad: (() => Promise<void> | void) | null = null;
const store = {
  ready: true,
  get: async (f: string, k: string) => {
    if (f === 'chat-history.json') await duringLoad?.();
    return copy(disk[f]?.[k] ?? null);
  },
  set: async (f: string, k: string, v: unknown) => {
    disk = { ...disk, [f]: { ...disk[f], [k]: copy(v) } };
    writes[f] = (writes[f] ?? 0) + 1;
    states.push(disk);
  },
  delete: async () => {},
  /** False when another program holds the file */
  save: async (f: string) => {
    if (!held.has(f)) return true;
    disk = { ...disk, [f]: onDisk[f] };
    states.push(disk);
    return false;
  },
};

let chat!: ReturnType<typeof useChatMessages>;
const App = ({ who, max }: { who: string | null; max: number }) => {
  chat = useChatMessages(who, max);
  return null;
};
let root: ReturnType<typeof createRoot> | null = null;
const settle = () => act(async () => new Promise((done) => setTimeout(done, 5)));
async function show(who: string | null, max = 1000) {
  await act(async () =>
    root!.render(
      createElement(
        DataStoreContext.Provider,
        { value: store as never },
        createElement(App, { who, max })
      )
    )
  );
  await settle();
}
/** The app started anew with these files */
async function start(files: Files, who = 'Tester', max = 1000) {
  if (root) await act(async () => root!.unmount());
  disk = copy(files);
  states = [];
  writes = {};
  root = createRoot(window.document.getElementById('r') as unknown as HTMLElement);
  await show(who, max);
}
let clock = Date.now() - 1e8;
const hear = (text: string, sender = 'Sibb') =>
  act(async () => {
    const m = matchChatLine(`${sender} says in common, '${text}'`, 'tester') as ChatMessage;
    chat.handleChatMessage({ ...m, timestamp: new Date((clock += 1000)) });
  });
const texts = () => chat.messages.map((m) => m.message);
const unique = () => new Set(chat.messages.map((m) => m.id)).size === chat.messages.length;

// A history of the version before, sent commands in it
const at = (n: number) => new Date(clock - 1e7 + n * 1000).toISOString();
const old = (n: number) => ({
  id: n,
  type: 'say',
  sender: 'Ned',
  message: `old${n}`,
  raw: '',
  timestamp: at(n),
  language: 'common',
});
const before: Files = {
  'chat-history.json': {
    'messages:tester': [old(1), old(2), old(3)],
    'outgoing:tester': [{ id: 1, command: 'say hi', timestamp: at(1) }],
  },
};
await start(before);
same(
  [texts(), chat.outgoingMessages.length],
  [['old1', 'old2', 'old3'], 1],
  'an old history loads'
);
await hear('a');
await hear('b');
await settle();
same(writes['chat-history.json'] ?? 0, 0, 'a message leaves the large file alone');
const all = ['old1', 'old2', 'old3', 'a', 'b'];
const quit = disk;

// A session after another, few words in each: they gather in the small file
await start(quit);
for (const said of ['s1', 's2', 's3']) {
  await hear(said);
  await settle();
  same(writes['chat-history.json'] ?? 0, 0, 'nor does a login write the large file');
  await start(disk);
}
same([texts(), unique()], [[...all, 's1', 's2', 's3'], true], 'and nothing is lost by that');
for (let i = 0; i < 300; i++) await hear(`m${i}`);
await settle();
same(writes['chat-history.json'], 1, 'until they are many');
await start(disk);
same([texts().length, texts().at(-1), unique()], [308, 'm299', true], 'folded in, once each');

// Every state the files were in, from the next login on
await start(quit);
same(texts(), all, 'all there after a restart');
await hear('c');
await settle();
const crashes = [quit, ...states];
for (const [i, files] of crashes.entries()) {
  await start(files);
  const got = texts().join();
  same(
    got === all.join() || got === [...all, 'c'].join(),
    true,
    `stopped after write ${i}: ${got}`
  );
  same(unique(), true, `stopped after write ${i}: numbers`);
}
same(crashes.length > 3, true, 'there were states to stop in');
same(texts(), [...all, 'c'], 'the last one has everything');

// Old messages changed or gone
await act(async () => chat.deleteMessage(chat.messages[0].id));
await settle();
await start(disk);
same(texts(), [...all.slice(1), 'c'], 'a deleted message stays gone');
await hear('d');
await act(async () => chat.deleteMessage(chat.messages.at(-1)!.id));
await settle();
await start(disk);
same(texts(), [...all.slice(1), 'c'], 'a new one too');
await hear('hello -Q', 'Unknown');
await act(async () => chat.updateSender('-Q', 'Quill'));
await settle();
await start(disk);
same(
  [chat.messages.at(-1)!.sender, texts().at(-1)],
  ['Quill', 'hello'],
  'a name given later is kept'
);
await act(async () => chat.clearMessages());
await settle();
await start(disk);
same(texts(), [], 'cleared stays cleared');

// An older version wrote the history meanwhile, and used the numbers again
await start({
  'chat-history.json': {
    'messages:tester': [old(1), { ...old(2), message: 'by the older version' }],
  },
  'chat-recent.json': {
    'messages:tester': [{ ...old(2), message: 'by this one', timestamp: at(1.5) }],
  },
});
same(texts(), ['old1', 'by this one', 'by the older version'], 'both kept, in order');
same(unique(), true, 'with numbers of their own');

// Many messages, two characters, a limit
await start({});
for (let i = 0; i < 650; i++) await hear(`m${i}`);
await settle();
same(writes['chat-history.json'], 2, '650 messages write the large file twice');
await show('Helper');
same(texts(), [], 'another character has their own');
await hear('for helper');
await show('Tester');
same([texts().length, texts()[0], texts().at(-1)], [650, 'm0', 'm649'], 'and nothing got mixed');
await start(disk, 'Helper');
same(texts(), ['for helper'], 'theirs is saved');
await start(disk, 'Tester', 100);
same([texts().length, texts().at(-1)], [100, 'm649'], 'a lower limit keeps the newest');

// A message that comes in while the history is read
let told = false;
duringLoad = () => {
  if (told || !chat) return;
  told = true;
  const m = matchChatLine("Sibb says in common, 'meanwhile'", 'tester')!;
  chat.handleChatMessage(m);
};
await start({ 'chat-history.json': { 'messages:tester': [old(1), old(2)] } });
duringLoad = null;
await settle();
same([told, texts(), unique()], [true, ['old1', 'old2', 'meanwhile'], true], 'is kept, last');
await start(disk);
same(texts(), ['old1', 'old2', 'meanwhile'], 'and saved');

// Another program holds the large file (or it can't be read): what is folded
// into it stays in the small one
const lately = (n: number, message: string) => ({ ...old(n), message, raw: message });
const both: Files = {
  'chat-history.json': { 'messages:tester': [lately(1, 'old1'), lately(2, 'old2')] },
  // (Stopped while folding: one is in both)
  'chat-recent.json': {
    'messages:tester': [2, 3, 4].map((n) => lately(n, ['old2', 'a', 'b'][n - 2])),
  },
};
onDisk = both;
held.add('chat-history.json');
await start(both);
await hear('c');
await settle();
const stopped = disk;
same(texts(), ['old1', 'old2', 'a', 'b', 'c'], 'the history is held: all are there');
await hear('d');
await settle();
held.clear();
await hear('e');
await settle();
same((disk['chat-recent.json']['messages:tester'] as unknown[]).length, 0, 'let go: folded in');
await start(disk);
same(texts(), ['old1', 'old2', 'a', 'b', 'c', 'd', 'e'], 'and nothing lost or doubled');
await start(stopped);
same(texts(), ['old1', 'old2', 'a', 'b', 'c'], 'nor when stopped while it was held');

console.log(`${checks - failures}/${checks} chat history checks passed`);
process.exit(failures ? 1 : 0);
