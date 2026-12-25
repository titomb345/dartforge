import { useCallback, useEffect, useRef, useState } from 'react';
import { useDataStore } from '../contexts/DataStoreContext';
import { useNotesContext } from '../contexts/NotesContext';
import {
  deleteNote,
  freeName,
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
  const unsaved = useRef<{ note: Note; character: string; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const waiting = unsaved.current;
    unsaved.current = null;
    if (!waiting) return;
    writeNote(storeRef.current, waiting.character, waiting.note, waiting.text).catch(console.error);
  }, []);

  // (Closing the panel or switching characters writes what is unsaved)
  useEffect(() => {
    if (!character) return;
    let gone = false;
    (async () => {
      const { notes, current } = await loadNotes(storeRef.current, character);
      const text = await readNote(storeRef.current, character, current);
      if (!gone) put({ character, notes, current, text });
    })().catch(console.error);
    return () => {
      gone = true;
      flush();
      put(null);
    };
  }, [character, flush, put]);

  const write = useCallback(
    (text: string) => {
      const now = stateRef.current;
      if (!now) return;
      put({ ...now, text });
      unsaved.current = { note: now.current, character: now.character, text };
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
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

  /** Show `current` of `notes`, with the text its file holds */
  const show = useCallback(
    async (notes: Note[], current: Note) => {
      const now = stateRef.current;
      if (!now) return;
      saveNotes(storeRef.current, now.character, notes, current).catch(console.error);
      const text = await readNote(storeRef.current, now.character, current);
      // (Another one was picked meanwhile, or another character plays)
      if (stateRef.current?.character !== now.character) return;
      put({ character: now.character, notes, current, text });
    },
    [put]
  );

  const select = useCallback(
    (note: Note) => {
      const now = stateRef.current;
      if (!now) return;
      flush();
      show(now.notes, note).catch(console.error);
    },
    [flush, show]
  );

  const create = useCallback(async () => {
    const now = stateRef.current;
    if (!now) return;
    flush();
    const note = { name: newName(now.notes), shared: false };
    // (A file of that name can be left from a note that was deleted elsewhere)
    await writeNote(storeRef.current, now.character, note, '');
    await show(
      [...now.notes.filter((n) => !n.shared), note, ...now.notes.filter((n) => n.shared)],
      note
    );
  }, [flush, show]);

  /** Rename a note, or show it for every character (or no longer) */
  const change = useCallback(
    async (note: Note, to: Partial<Note>) => {
      const now = stateRef.current;
      if (!now) return;
      const others = now.notes.filter((n) => n !== note);
      const name = (to.name ?? note.name).trim().slice(0, MAX_NOTE_NAME) || note.name;
      const next = { name: freeName(name, others), shared: to.shared ?? note.shared };
      flush();
      await moveNote(storeRef.current, now.character, note, next);
      const all = now.notes.map((n) => (n === note ? next : n));
      const notes = [...all.filter((n) => !n.shared), ...all.filter((n) => n.shared)];
      await show(notes, now.current === note ? next : now.current);
    },
    [flush, show]
  );

  const remove = useCallback(
    async (note: Note) => {
      const now = stateRef.current;
      if (!now) return;
      flush();
      const at = now.notes.indexOf(note);
      const rest = now.notes.filter((n) => n !== note);
      await deleteNote(storeRef.current, now.character, note);
      if (rest.length === 0) rest.push({ name: 'General', shared: false });
      await show(rest, now.current === note ? rest[Math.min(at, rest.length - 1)] : now.current);
    },
    [flush, show]
  );

  /** The notes in another order (shared ones stay after one's own) */
  const reorder = useCallback(
    (order: Note[]) => {
      const now = stateRef.current;
      if (!now) return;
      const notes = [...order.filter((n) => !n.shared), ...order.filter((n) => n.shared)];
      put({ ...now, notes });
      saveNotes(storeRef.current, now.character, notes, now.current).catch(console.error);
    },
    [put]
  );

  return { state, write, select, create, change, remove, reorder };
}
