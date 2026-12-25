import { useEffect, useRef, useState } from 'react';
import { BabelRun, FLUENT, languageName } from '../lib/babel';
import { useLatestRef } from './useLatestRef';

/** Follows a Babel run (lib/babel.ts) and ends it when the language is fluent */
export function useBabel({
  enabled,
  language,
  character,
  count,
  stopAtFluent,
  stop,
  echo,
}: {
  enabled: boolean;
  language: string;
  character: string | null;
  /** Improvements in the language, undefined while not known */
  count: number | undefined;
  stopAtFluent: boolean;
  stop: () => void;
  echo: (text: string) => void;
}): BabelRun {
  const [run] = useState(() => new BabelRun());
  const stopRef = useLatestRef(stop);
  const echoRef = useLatestRef(echo);
  /** Not fluent when last looked: one that was from the start is spoken for others */
  const learningRef = useRef(false);

  // It speaks for the character it was started with, never for the next one
  const speakerRef = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled) speakerRef.current = null;
    else if (character) {
      const other = speakerRef.current !== null && speakerRef.current !== character;
      speakerRef.current = other ? null : character;
      if (other) stopRef.current();
    }
  }, [enabled, character, stopRef]);

  useEffect(() => {
    learningRef.current = false;
    if (enabled && language) run.start(language);
    else run.stop();
  }, [run, enabled, language, character]);

  useEffect(() => {
    if (!enabled || count === undefined) return;
    if (count < FLUENT) learningRef.current = true;
    else if (learningRef.current && stopAtFluent) {
      learningRef.current = false;
      echoRef.current(`Babel stopped: your ${languageName(language)} is fluent (${count}).`);
      stopRef.current();
    }
  }, [enabled, language, count, stopAtFluent, echoRef, stopRef]);

  return run;
}
