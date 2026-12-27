import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DataStore } from '../contexts/DataStoreContext';
import {
  applyList,
  changePerson,
  EMPTY_BOOK,
  forgetPerson,
  learnFromWho,
  LIST_IDLE_MS,
  ListReader,
  sanitizeBook,
  type ListRead,
  type Person,
  type SocialBook,
} from '../lib/social';
import type { WhoSnapshot } from '../lib/whoPatterns';
import type { WhoTitleMapping } from '../types/whoTitleMap';

/** One for all characters: who is in which castle does not depend on who asks */
const FILE = 'social.json';

/** What is known of people, castles and guilds */
export function useSocial(
  dataStore: DataStore,
  snapshot: WhoSnapshot | null,
  resolveTitle: (title: string) => WhoTitleMapping | null
) {
  const [book, setBook] = useState<SocialBook>(EMPTY_BOOK);
  const [ready, setReady] = useState(false);
  const storeRef = useRef(dataStore);
  storeRef.current = dataStore;

  useEffect(() => {
    if (!dataStore.ready) return;
    storeRef.current
      .get<SocialBook>(FILE, 'book')
      .then((saved) => {
        setBook(sanitizeBook(saved));
        setReady(true);
      })
      // Not ready: a book that could not be read must not be written over
      .catch(console.error);
  }, [dataStore.ready]);

  const savedRef = useRef<SocialBook | null>(null);
  useEffect(() => {
    if (!ready) return;
    // The first one is what was just loaded
    if (savedRef.current && savedRef.current !== book) {
      storeRef.current.set(FILE, 'book', book).catch(console.error);
    }
    savedRef.current = book;
  }, [ready, book]);

  // (Once the book is there: a who list can come in before it)
  useEffect(() => {
    if (!ready || !snapshot) return;
    setBook((now) =>
      learnFromWho(now, snapshot, (title) => {
        const mapping = resolveTitle(title);
        return mapping?.confirmed ? mapping.playerName : null;
      })
    );
  }, [ready, snapshot, resolveTitle]);

  const readerRef = useRef(new ListReader());
  const idleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const take = useCallback((read: ListRead | null) => {
    if (read) setBook((now) => applyList(now, read));
  }, []);
  /** Every line of the game, with the spaces in front of it */
  const feedLine = useCallback(
    (line: string) => {
      const reader = readerRef.current;
      take(reader.feed(line, Date.now()));
      if (idleRef.current) clearTimeout(idleRef.current);
      idleRef.current = reader.reading
        ? setTimeout(() => take(reader.finish()), LIST_IDLE_MS)
        : null;
    },
    [take]
  );
  useEffect(
    () => () => {
      if (idleRef.current) clearTimeout(idleRef.current);
    },
    []
  );

  const change = useCallback(
    (name: string, patch: Partial<Omit<Person, 'name'>>) =>
      setBook((now) => changePerson(now, name, patch)),
    []
  );
  const forget = useCallback((name: string) => setBook((now) => forgetPerson(now, name)), []);

  return useMemo(
    () => ({ book, ready, feedLine, change, forget }),
    [book, ready, feedLine, change, forget]
  );
}
