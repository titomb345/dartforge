import { useEffect, useRef } from 'react';
import {
  goOnWith,
  loadAutos,
  mayGoOn,
  runningAutos,
  saveAutos,
  type AutoEngines,
} from '../lib/autoKeep';
import { useLatestRef } from './useLatestRef';

/** After a login: the login's own commands go first, and the settings are read by then (ms) */
const SETTLE_MS = 3_000;
const SAVE_EVERY_MS = 60_000;
/** A connection that ends this soon after "quit" ended by it (ms) */
const QUITTING_MS = 10_000;

interface Options {
  /** Who is in, once the game or the login said so; null with nobody in */
  character: string | null;
  engines: AutoEngines;
  /** The login said "reconnecting to old object", or the window was only reloaded */
  stillIn: React.RefObject<boolean>;
  /** Runs a command as if it was typed */
  run: (command: string) => Promise<unknown>;
  say: (text: string) => void;
}

/** Lets the /auto commands go on after a reconnect (autoKeep.ts). Returns `noteSent`. */
export function useAutoKeep(options: Options): (command: string) => void {
  const { character, engines } = options;
  const latest = useLatestRef(options);
  /** Whose are written down now. Not before they were started again after a login. */
  const keepsFor = useRef<string | null>(null);
  const quitAt = useRef(-Infinity);

  const running = JSON.stringify(runningAutos(engines));

  useEffect(() => {
    if (!character) return;
    quitAt.current = -Infinity;
    const timer = setTimeout(() => {
      const { stillIn, engines, run, say } = latest.current;
      const kept = loadAutos(character);
      keepsFor.current = character;
      if (kept && mayGoOn(kept, !!stillIn.current, Date.now())) {
        say(`Going on after the reconnect: ${Object.keys(kept.autos).join(', ')}`);
        void goOnWith(kept.autos, engines, run);
      } else saveAutos(character, runningAutos(engines), Date.now());
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      if (keepsFor.current !== character) return;
      keepsFor.current = null;
      const kept = loadAutos(character);
      const quit = Date.now() - quitAt.current < QUITTING_MS;
      if (kept) saveAutos(character, quit ? {} : kept.autos, Date.now());
    };
  }, [character, latest]);

  useEffect(() => {
    const save = () => {
      if (character && keepsFor.current === character)
        saveAutos(character, JSON.parse(running), Date.now());
    };
    save();
    if (running === '{}') return;
    const timer = setInterval(save, SAVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [character, running]);

  return useRef((command: string) => {
    if (/^quit$/i.test(command.trim())) quitAt.current = Date.now();
  }).current;
}
