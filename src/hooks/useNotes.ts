import { useCallback, useEffect, useRef, useState } from 'react';
import { useDataStore } from '../contexts/DataStoreContext';
import { useNotesContext } from '../contexts/NotesContext';
import { whenAsked } from '../lib/unsaved';
import {
  deleteNote,
  freeNote,
  loadNotes,
  MAX_NOTE_NAME,
  moveNote,
  newName,
  readNote,
  saveNotes,
  writeNote,
  type Note,
} from '../lib/notes';

const SAVE_DELAY_MS = 500;

interface Loaded {
  character: string;
  notes: Note[];
  current: Note;
  text: string;
}

/** The notes `character` sees, the one on show and its text (null until loaded) */
export function useNotes(character: string | null) {
  const store = useDataStore();
  const storeRef = useRef(store);
  storeRef.current = store;
  const { pendingAppend, consumeAppend } = useNotesContext();
  const [state, setState] = useState<Loaded | null>(null);
  /** What `state` is or is about to be, for what runs between two renders */
  const stateRef = useRef<Loaded | null>(null);
  const put = useCallback((next: Loaded | null) => {
    stateRef.current = next;
    setState(next);
  }, []);

  /** Text typed and not yet written */
  const unsaved = useRef<{
    note: Note;
    character: string;
    dir: string | null;
    text: string;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const waiting = unsaved.current;
    unsaved.current = null;
    // (Another data folder has notes of its own)
    if (!waiting || waiting.dir !== storeRef.current.activeDataDir) return;
    return writeNote(storeRef.current, waiting.character, waiting.note, waiting.text).catch(
      console.error
    );
  }, []);

  // (When the window closes, the data folder changes or a backup is restored)
  useEffect(() => whenAsked(flush), [flush]);

  // (Closing the panel or switching characters writes what is unsaved)
  const dir = store.activeDataDir;
  useEffect(() => {
    if (!character) return;
    let gone = false;
    (async () => {
      const { notes, current } = await loadNotes(storeRef.current, character);
      const text = (await readNote(storeRef.current, character, current)) ?? '';
      if (!gone) put({ character, notes, current, text });
    })().catch(console.error);
    window.addEventListener?.('pagehide', flush);
    return () => {
      gone = true;
      window.removeEventListener?.('pagehide', flush);
      flush();
      put(null);
    };
  }, [character, dir, flush, put]);

  const write = useCallback(
    (text: string) => {
      const now = stateRef.current;
      if (!now) return;
      put({ ...now, text });
      const { activeDataDir: dir } = storeRef.current;
      unsaved.current = { note: now.current, character: now.character, dir, text };
      // (Not started anew: somebody who goes on typing is saved on the way)
      timer.current ??= setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush, put]
  );

  // "Open in Notes" on the game screen
  const loaded = state !== null;
  useEffect(() => {
    if (!loaded || !pendingAppend) return;
    const added = consumeAppend();
    const text = stateRef.current?.text;
    if (added) write(text ? `${text}\n${added}` : added);
  }, [loaded, pendingAppend, consumeAppend, write]);

  /** Put these on show and in the list of notes; the text stays unless given */
  const list = useCallback(
    (now: Loaded, notes: Note[], current: Note, text = now.text) => {
      const sorted = [...notes.filter((n) => !n.shared), ...notes.filter((n) => n.shared)];
      put({ character: now.character, notes: sorted, current, text });
      saveNotes(storeRef.current, now.character, sorted, current, now.notes).catch(console.error);
    },
    [put]
  );

  const select = useCallback(
    async (note: Note) => {
      const { character } = stateRef.current ?? {};
      if (!character) return;
      flush();
      const text = (await readNote(storeRef.current, character, note)) ?? '';
      const now = stateRef.current;
      // (Gone meanwhile, or another character plays)
      if (now?.character !== character || !now.notes.includes(note)) return;
      flush();
      list(now, now.notes, note, text);
    },
    [flush, list]
  );

  const create = useCallback(async () => {
    const { character, notes } = stateRef.current ?? {};
    if (!character || !notes) return;
    const wanted = { name: newName(notes), shared: false };
    const note = await freeNote(storeRef.current, character, wanted, notes);
    await writeNote(storeRef.current, character, note, '');
    const now = stateRef.current;
    if (now?.character !== character) return;
    flush();
    const own = now.notes.filter((n) => !n.shared);
    list(now, [...own, note, ...now.notes.filter((n) => n.shared)], note, '');
  }, [flush, list]);

  /** Rename a note, or show it for every character (or no longer) */
  const change = useCallback(
    async (note: Note, to: Partial<Note>) => {
      const before = stateRef.current;
      if (!before) return;
      const { character } = before;
      const next = await freeNote(
        storeRef.current,
        character,
        {
          name: (to.name ?? note.name).trim().slice(0, MAX_NOTE_NAME) || note.name,
          shared: to.shared ?? note.shared,
        },
        before.notes.filter((n) => n !== note),
        note
      );
      /** The list with one in the place of the other, what is typed from now on too */
      const swap = (from: Note, by: Note) => {
        const now = stateRef.current;
        if (now?.character !== character || !now.notes.includes(from)) return false;
        const notes = now.notes.map((n) => (n === from ? by : n));
        list(now, notes, now.current === from ? by : now.current);
        return true;
      };
      flush();
      if (!swap(note, next)) return;
      try {
        await moveNote(storeRef.current, character, note, next);
      } catch (e) {
        // Its text is where it was, so its name must be too
        const waiting = unsaved.current;
        if (waiting?.note === next) waiting.note = note;
        swap(next, note);
        throw e;
      }
    },
    [flush, list]
  );

  const remove = useCallback(
    async (note: Note) => {
      const before = stateRef.current;
      if (!before?.notes.includes(note)) return;
      const { character } = before;
      const without = (now: Loaded) => {
        const rest = now.notes.filter((n) => n !== note);
        return rest.length > 0 ? rest : [{ name: 'General', shared: false }];
      };
      flush();
      if (before.current !== note) list(before, without(before), before.current);
      else {
        const rest = without(before);
        const current = rest[Math.min(before.notes.indexOf(note), rest.length - 1)];
        const text = (await readNote(storeRef.current, character, current)) ?? '';
        const now = stateRef.current;
        if (now?.character !== character) return;
        const left = without(now);
        // (Nothing typed into it meanwhile may bring its file back)
        if (unsaved.current?.note === note) unsaved.current = null;
        list(now, left, left.find((n) => n.name === current.name) ?? left[0], text);
      }
      await deleteNote(storeRef.current, character, note);
    },
    [flush, list]
  );

  /** The notes in another order (shared ones stay after one's own) */
  const reorder = useCallback(
    (order: Note[]) => {
      const now = stateRef.current;
      if (!now) return;
      list(now, order, now.current);
    },
    [list]
  );

  return { state, write, select, create, change, remove, reorder };
}
