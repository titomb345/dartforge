/**
 * The Notes panel: a note's boxes and headings (lib/notes.ts), and what ends
 * up in which file as notes are typed, switched, renamed, shared and deleted.
 */
import { parseHTML } from 'linkedom';
import type { DataStore } from '../src/contexts/DataStoreContext';
import { enterInBox, freeName, newName, readLine, tick, type Note } from '../src/lib/notes';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// --- the text ------------------------------------------------------------------
const shown = (raw: string) => {
  const l = readLine(raw);
  return l.kind === 'box' ? `${l.done ? 'x' : 'o'} ${l.text}` : `${l.kind}: ${l.text}`;
};
same(
  ['[ ] a', '[x] b', '- [X] c', '[]d', 'Buy:', 'plain [ ] text', ''].map(shown),
  ['o a', 'x b', 'x c', 'o d', 'heading: Buy', 'text: plain [ ] text', 'text: '],
  'boxes and headings'
);
same(tick('one\n- [ ] two', 1), 'one\n- [x] two', 'ticked');
same(tick('one\n- [x] two', 1), 'one\n- [ ] two', 'and back');
same(tick('one', 0), 'one', 'no box, no change');
const enter = (text: string) => {
  const at = text.indexOf('|');
  const plain = text.replace('|', '');
  const next = enterInBox(plain, at);
  return next && plain.slice(0, next.from) + next.insert + '|' + plain.slice(at);
};
same(enter('  - [x] one|'), '  - [x] one\n  - [ ] |', 'Enter gives the next line a box');
same(enter('[ ] on|e'), '[ ] on\n[ ] |e', 'also in the middle');
same(enter('a\n[ ] |'), 'a\n|', 'on an empty one the box goes');
same([enter('plain|'), enter('|[ ] a')], [null, null], 'elsewhere it is a plain Enter');
const own = (name: string): Note => ({ name, shared: false });
same(freeName('Eris!', [own('Eris')]), 'Eris! 2', 'no two notes in one file');
same(newName([own('Note 2'), own('General')]), 'Note 3', 'the next number');

// --- the files -------------------------------------------------------------------
const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { useNotes } = await import('../src/hooks/useNotes');
const { DataStoreContext } = await import('../src/contexts/DataStoreContext');
const { NotesProvider, useNotesContext } = await import('../src/contexts/NotesContext');

const texts = new Map([
  ['notes-mazorn.txt', 'general'],
  ['notes-mazorn-kliesta.txt', 'sodas'],
]);
const metas = new Map<string, unknown>([
  ['notes-mazorn-meta.json/tabs', ['General', 'Kliesta']],
  ['notes-mazorn-meta.json/activeTab', 'Kliesta'],
]);
const slow = () => new Promise((r) => setTimeout(r, 3));
const store = {
  get: async (f: string, k: string) => metas.get(`${f}/${k}`) ?? null,
  set: async (f: string, k: string, v: unknown) => void metas.set(`${f}/${k}`, v),
  readText: async (f: string) => texts.get(f) ?? null,
  writeText: async (f: string, t: string) => {
    await slow();
    texts.set(f, t);
  },
  deleteText: async (f: string) => void texts.delete(f),
} as unknown as DataStore;

let notes!: ReturnType<typeof useNotes>;
let append!: (text: string) => void;
function Host({ who }: { who: string }) {
  notes = useNotes(who);
  append = useNotesContext().appendToNotes;
  return null;
}
let root = createRoot(window.document.getElementById('root')!);
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const open = async (who: string) => {
  await act(async () =>
    root.render(
      h(DataStoreContext.Provider, { value: store }, h(NotesProvider, null, h(Host, { who })))
    )
  );
  await settle();
};
const run = async (work: () => unknown) => {
  await act(async () => void (await work()));
  await settle();
};
const names = () => notes.state!.notes.map((n) => (n.shared ? '*' : '') + n.name);
const named = (name: string) => notes.state!.notes.find((n) => n.name === name)!;

await open('mazorn');
same([names(), notes.state!.text], [['General', 'Kliesta'], 'sodas'], 'opens where it was left');

await run(() => {
  notes.write('sodas and climbing');
  notes.select(named('General'));
});
same(
  [notes.state!.text, texts.get('notes-mazorn-kliesta.txt'), texts.get('notes-mazorn.txt')],
  ['general', 'sodas and climbing', 'general'],
  'typed and switched at once: each text in its own file'
);

// 1.32 let two notes share a file
{
  const { loadNotes, deleteNote, readNote } = await import('../src/lib/notes');
  metas.set('notes-kit-meta.json/tabs', ['Eris', 'Eris!']);
  texts.set('notes-kit-eris.txt', 'the bank');
  const { notes: two } = await loadNotes(store, 'kit');
  same(two.length, 2, 'both are listed');
  await deleteNote(store, 'kit', two[1]);
  same(
    await readNote(store, 'kit', two[0]),
    'the bank',
    'deleting one leaves the text of the other'
  );
}

// Closed right after typing, and open again somewhere else (unpinned)
await act(async () => notes.write('general, more'));
await act(async () => root.unmount());
root = createRoot(window.document.getElementById('root')!);
await open('mazorn');
same(notes.state!.text, 'general, more', 'the last words are there');

await run(() => append('from the game'));
same(notes.state!.text, 'general, more\nfrom the game', '"Open in Notes" adds a line');

await run(() => {
  notes.write('renamed');
  return notes.change(named('General'), { name: 'To do' });
});
same(
  [names(), texts.get('notes-mazorn-to-do.txt'), texts.has('notes-mazorn.txt')],
  [['To do', 'Kliesta'], 'renamed', false],
  'renamed with what was just typed'
);
await run(() => notes.change(named('Kliesta'), { name: 'To do!' }));
same(names(), ['To do', 'To do! 2'], 'a name that would share a file gets a number');
same(texts.get('notes-mazorn-to-do-2.txt'), 'sodas and climbing', 'and keeps its text');

await run(() => notes.change(named('To do'), { shared: true }));
same(names(), ['To do! 2', '*To do'], 'a shared note comes after your own');
same(
  [texts.get('notes-_shared-to-do.txt'), texts.has('notes-mazorn-to-do.txt')],
  ['renamed', false],
  'in the shared files'
);
await open('trilok');
same(names(), ['General', '*To do'], 'another character sees it');
await run(() => notes.select(named('To do')));
same(notes.state!.text, 'renamed', 'with its text');
await run(() => notes.create());
same(names(), ['General', 'Note 1', '*To do'], 'a new one is your own');
await run(() => notes.remove(named('Note 1')));
await run(() => notes.remove(named('To do')));
same(names(), ['General'], 'deleted');
await open('mazorn');
same(names(), ['To do! 2'], 'for every character');
await run(() => notes.remove(named('To do! 2')));
same(names(), ['General'], 'there is always one note');

// --- nothing written may be lost -------------------------------------------------
await run(() => notes.write('precious'));
await run(() => notes.select(named('General')));
const { writeText } = store;
let refused = false;
store.writeText = async () => {};
await run(() => notes.change(named('General'), { name: 'Plans' }).catch(() => (refused = true)));
store.writeText = writeText;
same(
  [refused, names(), texts.get('notes-mazorn.txt'), notes.state!.text],
  [true, ['General'], 'precious', 'precious'],
  'a new file that could not be written: the old one and its name stay'
);

texts.set('notes-mazorn-note-1.txt', 'from another window');
await run(() => notes.create());
same(
  [names(), texts.get('notes-mazorn-note-1.txt')],
  [['General', 'Note 1 2'], 'from another window'],
  'a new note leaves a file no list names alone'
);

await run(async () => {
  const renamed = notes.change(notes.state!.current, { name: 'Trainers' });
  notes.write('typed meanwhile');
  await renamed;
});
await run(() => notes.select(named('General')));
await run(() => notes.select(named('Trainers')));
same(notes.state!.text, 'typed meanwhile', 'what is typed during a rename is kept');

await run(() => {
  append('one');
  append('two');
});
same(notes.state!.text, 'typed meanwhile\none\ntwo', 'two lines from the game at once');

await act(async () => root.unmount());
console.log(`${checks - failures}/${checks} notes checks passed`);
process.exit(failures > 0 ? 1 : 0);
