/**
 * The Notes panel's notes: how they are named, kept in files, and read.
 *
 * Every note is a text file of its own, notes-<character>-<slug>.txt
 * ("General" is notes-<character>.txt), and notes-<character>-meta.json lists
 * them. Those shown for every character are in the files of SHARED.
 */

import type { DataStore } from '../contexts/DataStoreContext';

/** In place of a character's name (which cannot begin like that) */
const SHARED = '_shared';

export interface Note {
  name: string;
  /** Shown for every character */
  shared: boolean;
}

export const MAX_NOTE_NAME = 60;

/** A note's name in its file's: "To do (Eris)" -> "to-do-eris" */
export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'untitled'
  );
}

/** `name`, with a number when another note is called that or would get the
 *  same file ("Eris!" beside "Eris") */
export function freeName(name: string, others: readonly Note[]): string {
  const taken = new Set(others.map((n) => slugify(n.name)));
  let free = name;
  for (let i = 2; taken.has(slugify(free)); i++) free = `${name} ${i}`;
  return free;
}

/** "Note 3", after "Note 2" */
export function newName(notes: readonly Note[]): string {
  const numbers = notes.map((n) => parseInt(/^Note (\d+)$/.exec(n.name)?.[1] ?? '0', 10));
  return freeName(`Note ${Math.max(0, ...numbers) + 1}`, notes);
}

const ownerOf = (note: Note, character: string) => (note.shared ? SHARED : character);
const metaFile = (owner: string) => `notes-${owner}-meta.json`;

export function noteFile(note: Note, character: string): string {
  const base = `notes-${ownerOf(note, character)}`;
  const slug = slugify(note.name);
  return slug === 'general' ? `${base}.txt` : `${base}-${slug}.txt`;
}

/** Every read and write in turn, whichever panel asks: one that opens as
 *  another closes must read what that one wrote last */
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const done = last.then(work);
  last = done.catch(() => {});
  return done;
}

export const readNote = (store: DataStore, character: string, note: Note) =>
  inTurn(async () => (await store.readText(noteFile(note, character))) ?? '');

export const writeNote = (store: DataStore, character: string, note: Note, text: string) =>
  inTurn(() => store.writeText(noteFile(note, character), text));

export const deleteNote = (store: DataStore, character: string, note: Note) =>
  inTurn(() => store.deleteText(noteFile(note, character)));

/** Give a note's file its new place: renamed, or shared from now on (or no longer) */
export const moveNote = (store: DataStore, character: string, from: Note, to: Note) =>
  inTurn(async () => {
    const [old, next] = [noteFile(from, character), noteFile(to, character)];
    if (old === next) return;
    await store.writeText(next, (await store.readText(old)) ?? '');
    await store.deleteText(old);
  });

/** The notes a character sees: their own, then the shared ones */
export const loadNotes = (store: DataStore, character: string) =>
  inTurn(async (): Promise<{ notes: Note[]; current: Note }> => {
    const names = async (owner: string) => {
      const saved = await store.get<unknown>(metaFile(owner), 'tabs');
      return Array.isArray(saved) ? saved.filter((s): s is string => typeof s === 'string') : null;
    };
    const [own, shared] = [await names(character), await names(SHARED)];
    const notes = [
      ...(own ?? ['General']).map((name) => ({ name, shared: false })),
      ...(shared ?? []).map((name) => ({ name, shared: true })),
    ];
    if (notes.length === 0) notes.push({ name: 'General', shared: false });
    const active = await store.get<string>(metaFile(character), 'activeTab');
    const inShared = (await store.get<boolean>(metaFile(character), 'activeShared')) ?? false;
    const current =
      notes.find((n) => n.name === active && n.shared === inShared) ??
      notes.find((n) => n.name === active) ??
      notes[0];
    return { notes, current };
  });

export const saveNotes = (
  store: DataStore,
  character: string,
  notes: readonly Note[],
  current: Note
) =>
  inTurn(async () => {
    const names = (shared: boolean) => notes.filter((n) => n.shared === shared).map((n) => n.name);
    await store.set(metaFile(character), 'tabs', names(false));
    await store.set(metaFile(character), 'activeTab', current.name);
    await store.set(metaFile(character), 'activeShared', current.shared);
    // (No file before the first shared note)
    if (names(true).length > 0 || (await store.get(metaFile(SHARED), 'tabs')) !== null) {
      await store.set(metaFile(SHARED), 'tabs', names(true));
    }
  });

// --- the text ------------------------------------------------------------------

/** One line of a note, as the panel shows it */
export type NoteLine =
  | { kind: 'text' | 'heading'; text: string }
  | {
      kind: 'box';
      done: boolean;
      text: string;
      /** Spaces before it */
      indent: number;
      /** Characters before its text */
      lead: number;
    };

const BOX = /^(\s*)(?:[-*] )?\[([ xX]?)\]( ?)/;

export function readLine(line: string): NoteLine {
  const box = BOX.exec(line);
  if (box) {
    const lead = box[0].length;
    const done = box[2].toLowerCase() === 'x';
    return { kind: 'box', done, text: line.slice(lead), indent: box[1].length, lead };
  }
  if (/^\S.*:\s*$/.test(line)) return { kind: 'heading', text: line.replace(/:\s*$/, '') };
  return { kind: 'text', text: line };
}

/** The text with the box on line `index` ticked, or no longer */
export function tick(text: string, index: number): string {
  const lines = text.split('\n');
  const line = readLine(lines[index] ?? '');
  if (line.kind !== 'box') return text;
  lines[index] = lines[index].replace(/\[[ xX]?\]/, line.done ? '[ ]' : '[x]');
  return lines.join('\n');
}

/**
 * Enter at `at`, on a line with a box: the next line gets one too, and on an
 * empty one the box goes. Replace `from`..`at` with `insert`; null: a plain Enter.
 */
export function enterInBox(text: string, at: number): { from: number; insert: string } | null {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  const end = text.indexOf('\n', at);
  const line = readLine(text.slice(start, end < 0 ? undefined : end));
  if (line.kind !== 'box' || at - start < line.lead) return null;
  if (!line.text.trim()) return { from: start, insert: '' };
  const mark = /^\s*(?:[-*] )?/.exec(text.slice(start))![0];
  return { from: at, insert: `\n${mark}[ ] ` };
}
