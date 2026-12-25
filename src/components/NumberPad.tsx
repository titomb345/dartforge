/** The number pad's keys, drawn like the real one. Click a key to change what it sends. */

import { useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { DEFAULT_NUMPAD_MAPPINGS } from '../hooks/useAppSettings';
import { cn } from '../lib/cn';
import { LinkButton } from './AutomationBody';
import { TONE } from './AutomationParts';

const SQUARE = [7, 8, 9, 4, 5, 6, 1, 2, 3].map((n) => [`Numpad${n}`, String(n)] as const);
const WIDE = [
  ['Numpad0', '0'],
  ['NumpadDecimal', '.'],
  ['NumpadAdd', '+'],
  ['NumpadSubtract', '-'],
  ['NumpadMultiply', '*'],
  ['NumpadDivide', '/'],
] as const;

function PadKey({
  print,
  sends,
  wide = false,
  onChange,
}: {
  /** What is printed on it */
  print: string;
  sends: string;
  wide?: boolean;
  onChange: (sends: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const done = () => {
    if (typed !== null && typed.trim() !== sends) onChange(typed.trim());
    setTyped(null);
  };
  const box = cn(
    'relative flex rounded border border-b-2 bg-[#141414] font-mono text-[12px]',
    wide ? 'h-[25px] items-center gap-2 px-2' : 'h-[52px] items-center justify-center pt-1.5 px-1',
    typed === null ? 'border-[#3a3530] hover:border-[#8f887e]' : 'border-[#8f887e]'
  );
  const label = (
    <span
      className={cn(
        'font-sans text-[10px]',
        TONE.dim,
        wide ? 'w-2 shrink-0' : 'absolute left-1.5 top-[3px]'
      )}
    >
      {print}
    </span>
  );
  if (typed !== null)
    return (
      <span className={box}>
        {label}
        <input
          autoFocus
          value={typed}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={done}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Enter') done();
            else setTyped(null);
          }}
          aria-label={`What ${print} sends`}
          spellCheck={false}
          className={cn(
            'min-w-0 w-full bg-transparent text-[#e8e2d8] focus:outline-none',
            !wide && 'text-center'
          )}
        />
      </span>
    );
  return (
    <button
      type="button"
      onClick={() => setTyped(sends)}
      title={
        sends ? `${print} sends: ${sends}. Click to change it` : `${print} only types ${print}`
      }
      className={cn(box, 'cursor-pointer min-w-0 text-left transition-colors')}
    >
      {label}
      <span className={cn('truncate', sends ? TONE.text : TONE.off)}>{sends || '…'}</span>
    </button>
  );
}

export function NumberPad() {
  const { numpadMappings, updateNumpadMappings } = useAppSettingsContext();
  const [sure, setSure] = useState(false);
  const own = Object.entries(DEFAULT_NUMPAD_MAPPINGS).some(
    ([key, sends]) => (numpadMappings[key] ?? sends) !== sends
  );
  const key =
    (wide: boolean) =>
    ([code, print]: readonly [string, string]) => (
      <PadKey
        key={code}
        print={print}
        wide={wide}
        sends={numpadMappings[code] ?? DEFAULT_NUMPAD_MAPPINGS[code] ?? ''}
        onChange={(sends) => updateNumpadMappings({ ...numpadMappings, [code]: sends })}
      />
    );
  return (
    <div className="px-3 pt-1 pb-2" data-help-id="macros-numpad">
      <div className="flex gap-3">
        <div className="grid grid-cols-3 gap-1.5 w-[186px] shrink-0">{SQUARE.map(key(false))}</div>
        <div className="grid grid-cols-1 gap-1 flex-1 min-w-0 content-start">
          {WIDE.map(key(true))}
        </div>
      </div>
      <div className={cn('flex text-[12px] mt-1.5 font-sans', TONE.dim)}>
        <span className="flex-1">They work whatever you are typing</span>
        {own && (
          <LinkButton
            onClick={() => {
              if (sure) updateNumpadMappings({ ...DEFAULT_NUMPAD_MAPPINGS });
              setSure(!sure);
            }}
          >
            {sure ? 'Sure? All of them change back' : 'Back to the usual keys'}
          </LinkButton>
        )}
      </div>
    </div>
  );
}
