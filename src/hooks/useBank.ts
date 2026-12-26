import { useCallback, useEffect, useRef, useState } from 'react';
import type { DataStore } from '../contexts/DataStoreContext';
import { parseRoomInfo } from '../lib/gmcpRoom';
import { bankPlace, learnBalance, sanitizeBanks, TellerReader, type Bank } from '../lib/bank';

const bankFile = (character: string) => `bank-${character.toLowerCase()}.json`;
const NO_BANKS: readonly Bank[] = [];

/** What the tellers last said each character has */
export function useBank(dataStore: DataStore, character: string | null) {
  /** Null until this character's file is read */
  const [held, setHeld] = useState<{ character: string; banks: readonly Bank[] } | null>(null);
  const heldRef = useRef(held);
  const storeRef = useRef(dataStore);
  storeRef.current = dataStore;

  useEffect(() => {
    heldRef.current = null;
    setHeld(null);
    if (!dataStore.ready || !character) return;
    let current = true;
    storeRef.current
      .get(bankFile(character), 'banks')
      .then((saved) => {
        if (!current) return;
        heldRef.current = { character, banks: sanitizeBanks(saved) };
        setHeld(heldRef.current);
      })
      // Not held: a file that could not be read must not be written over
      .catch(console.error);
    return () => {
      current = false;
    };
  }, [dataStore.ready, character]);

  const readerRef = useRef(new TellerReader());
  const placeRef = useRef<string | null>(null);
  // (Another character stands somewhere else)
  useEffect(() => {
    placeRef.current = null;
  }, [character]);

  const feedRoom = useCallback((data: string) => {
    const info = parseRoomInfo(data);
    placeRef.current = info && bankPlace(info.title);
  }, []);

  /** Every line of the game */
  const feedLine = useCallback((line: string) => {
    const said = readerRef.current.feed(line);
    const now = heldRef.current;
    if (!said || !now || said.to.toLowerCase() !== now.character.toLowerCase()) return;
    const banks = learnBalance(now.banks, said, placeRef.current, Date.now());
    if (banks === now.banks) return;
    heldRef.current = { ...now, banks };
    setHeld(heldRef.current);
    storeRef.current.set(bankFile(now.character), 'banks', banks).catch(console.error);
  }, []);

  return { banks: held?.banks ?? NO_BANKS, feedLine, feedRoom };
}
