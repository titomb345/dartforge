/** Below the game's text: quick buttons, vitals, and the command line */

import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { QuickButtonFace } from '../components/QuickButtonFace';
import { PauseSign } from '../components/PauseSign';
import { VitalIcon } from '../components/VitalIcon';
import {
  ArrowRightIcon,
  ChevronUpIcon,
  MoonIcon,
  MoveIcon,
  SunIcon,
  SunriseIcon,
  SunsetIcon,
} from '../components/icons';
import type { PhoneButton, PhoneVital, PhoneWaiting } from '../lib/companion';
import { cn } from '../lib/cn';
import { link, type Told } from './link';
import { RunningButton } from './Running';
import { store, storedJson } from './storage';
import {
  buzz,
  cursorBehind,
  forgetPlace,
  freshCursor,
  refuse,
  send,
  setField,
  throughHistory,
} from './typing';

function QuickButton({ button: b, onDone }: { button: PhoneButton; onDone?: () => void }) {
  return (
    <button
      disabled={!b.enabled}
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (!link.canSend()) return refuse();
        buzz();
        link.pressButton(b.id);
        onDone?.();
      }}
      className={cn(
        'ph-key px-[11px] gap-1.5 text-[12px] whitespace-nowrap shrink-0 rounded-[7px]',
        onDone ? 'h-11' : 'h-[34px]',
        !b.enabled && 'ph-key-off line-through decoration-1'
      )}
    >
      {b.enabled ? (
        <QuickButtonFace label={b.label} color={b.color} isToggle={b.toggle} />
      ) : (
        b.label
      )}
    </button>
  );
}

/** One line of them, as many as fit whole; the rest are behind "+4" */
const QuickButtons = memo(function QuickButtons({
  buttons,
  wrap,
  end,
}: {
  buttons: PhoneButton[];
  /** There is room for more than one line */
  wrap: boolean;
  /** Stands at the far end of them */
  end: React.ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [fitting, setFitting] = useState(buttons.length);
  const [open, setOpen] = useState(false);
  const fit = () => {
    const box = row.current;
    if (!box) return;
    const keys = Array.from(box.querySelectorAll<HTMLElement>(':scope > button'));
    const more = keys.pop()!;
    keys.forEach((el) => (el.style.display = ''));
    more.style.display = 'none';
    let n = keys.length;
    if (!wrap && box.scrollWidth > box.clientWidth) {
      more.style.display = '';
      while (n > 0 && box.scrollWidth > box.clientWidth) keys[--n].style.display = 'none';
    }
    setFitting(n);
  };
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useLayoutEffect(() => fitRef.current());
  const any = buttons.length > 0;
  useEffect(() => {
    if (!row.current) return;
    const watch = new ResizeObserver(() => fitRef.current());
    watch.observe(row.current);
    return () => watch.disconnect();
  }, [any]);
  const rest = buttons.slice(fitting);
  const none = rest.length === 0;
  useEffect(() => {
    if (none) setOpen(false);
  }, [none]);
  if (!any) return end && <div className="mx-2">{end}</div>;
  return (
    <>
      <div
        id="quickbtns"
        ref={row}
        className={cn('flex-1 min-w-0 flex gap-1.5 mx-2', wrap ? 'flex-wrap' : 'overflow-hidden')}
      >
        {buttons.map((b) => (
          <QuickButton key={b.id} button={b} />
        ))}
        <button
          id="quick-more"
          aria-label={`${rest.length} more buttons`}
          aria-expanded={open}
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            buzz();
            setOpen(!open);
          }}
          className={cn(
            'ph-key h-[34px] px-3 text-[12px] shrink-0 rounded-[7px] text-text-label',
            open && 'bg-white/10'
          )}
        >
          +{rest.length}
        </button>
        {wrap && end && <div className="ml-auto">{end}</div>}
      </div>
      {!wrap && end && <div className="shrink-0 mr-2">{end}</div>}
      {open && !none && (
        <>
          <div data-stay className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div
            id="quick-rest"
            data-stay
            className="absolute z-20 inset-x-0 bottom-full mb-1 max-h-[50vh] overflow-y-auto overscroll-contain flex flex-wrap gap-2 p-2.5 rounded-lg bg-[#161616] border border-[#333]"
          >
            {rest.map((b) => (
              // (One that has steps stays in sight: its new one is what one looks for)
              <QuickButton key={b.id} button={b} onDone={() => !b.toggle && setOpen(false)} />
            ))}
          </div>
        </>
      )}
    </>
  );
});

const sayHour = (hour: number) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;

function Clock({ clock }: { clock: NonNullable<Told['clock']> }) {
  const { hour } = clock;
  const Sign =
    hour >= 4 && hour < 6
      ? SunriseIcon
      : hour >= 6 && hour < 18
        ? SunIcon
        : hour >= 18 && hour < 20
          ? SunsetIcon
          : MoonIcon;
  const [open, setOpen] = useState(false);
  return (
    <button
      onClick={() => setOpen(!open)}
      className="shrink-0 flex items-center gap-1.5 h-7 pl-2 text-text-label"
    >
      <span className="text-amber">
        <Sign size={14} />
      </span>
      {sayHour(hour)}
      {open && <span>{[clock.date, clock.holiday].filter(Boolean).join(' · ')}</span>}
    </button>
  );
}

/** Which vitals the player wants with or without their words, on this phone */
const WORDS_KEY = 'df-vitals-collapse';
/** Their color says it all, and they rarely matter: only a sign where it is narrow */
const QUIET = new Set(['aura', 'alignment']);

const Vitals = memo(function Vitals({
  vitals,
  clock,
  wide,
}: {
  vitals: PhoneVital[];
  clock: Told['clock'];
  wide: boolean;
}) {
  const [folded, setFolded] = useState(() => storedJson<Record<string, boolean>>(WORDS_KEY, {}));
  const row = useRef<HTMLDivElement>(null);
  // What does not fit gives up its words, the least important first and those
  // the player asked for last: half a word says nothing
  const fit = () => {
    const box = row.current;
    if (!box) return;
    const words = vitals
      .map((v) => ({ v, el: box.querySelector<HTMLElement>(`[data-words="${v.key}"]`) }))
      .sort(
        (a, b) =>
          Number(folded[a.v.key] === false) - Number(folded[b.v.key] === false) ||
          Number(a.v.danger) - Number(b.v.danger) ||
          Number(!QUIET.has(a.v.key)) - Number(!QUIET.has(b.v.key)) ||
          a.v.severity - b.v.severity
      );
    for (const { el } of words) if (el) el.style.display = '';
    for (const { el } of words) {
      if (box.scrollWidth <= box.clientWidth) return;
      if (el) el.style.display = 'none';
    }
  };
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useLayoutEffect(() => fitRef.current());
  const any = vitals.length > 0;
  useEffect(() => {
    if (!row.current) return;
    const watch = new ResizeObserver(() => fitRef.current());
    watch.observe(row.current);
    return () => watch.disconnect();
  }, [any]);
  if (!any && !clock) return null;
  // Not said here: as on the computer, and where it is narrow only what is not
  // as good as it gets
  const isFolded = (v: PhoneVital) =>
    folded[v.key] ?? (v.small || (!wide && (v.severity === 0 || QUIET.has(v.key))));
  return (
    <div className="flex items-center pr-2.5 pt-0.5 pb-1 text-[11.5px] whitespace-nowrap">
      <div
        id="vitals"
        ref={row}
        className="flex-1 min-w-0 flex items-center gap-0.5 pl-1.5 overflow-x-auto scrollbar-none"
      >
        {vitals.map((v) => (
          <button
            key={v.key}
            aria-label={`${v.key}: ${v.label}`}
            onClick={(e) => {
              const words = e.currentTarget.querySelector<HTMLElement>('[data-words]');
              // (Its words did not fit: they are what the tap is for)
              const squeezed = words?.style.display === 'none';
              const next = { ...folded, [v.key]: !squeezed && !isFolded(v) };
              setFolded(next);
              store(WORDS_KEY, JSON.stringify(next));
            }}
            className={cn(
              'shrink-0 flex items-center gap-[5px] h-7 px-1.5 rounded-[5px]',
              v.danger && 'status-readout-danger'
            )}
            style={{ color: v.color }}
          >
            <VitalIcon id={v.key} belief={v.belief} filled size={14} />
            {!isFolded(v) && <span data-words={v.key}>{v.label}</span>}
          </button>
        ))}
      </div>
      {clock && <Clock clock={clock} />}
    </div>
  );
});

/** What the commands wait for, and which ones, where there is room for it */
function Waiting({ label, next, count }: PhoneWaiting) {
  const more = count - next.length;
  return (
    <div
      id="waiting"
      className="shrink-0 max-w-[36%] flex items-center pl-3 pr-3 text-[12px] whitespace-nowrap"
    >
      {count > 0 && (
        <span className="min-w-0 truncate mr-3 text-text-label">
          <span className="text-text-dim">next: </span>
          {next.join(', ')}
          {more > 0 && <span className="text-text-dim"> +{more}</span>}
        </span>
      )}
      <span className="text-amber">{label}</span>
    </div>
  );
}

export function GameBox({
  told,
  wide,
  wrap,
  buttons,
  pad,
  onPad,
  onHistory,
  running,
  onRunning,
  mouse,
}: {
  told: Told;
  wide: boolean;
  /** Room for more than one row of quick buttons */
  wrap: boolean;
  /** Room for quick buttons at all */
  buttons: boolean;
  /** The walking pad is out */
  pad: boolean;
  onPad: () => void;
  onHistory: () => void;
  /** The list of what runs is open */
  running: boolean;
  onRunning: () => void;
  /** With a keyboard: no need for buttons that stand in for its keys */
  mouse: boolean;
}) {
  useLayoutEffect(() => {
    if (told.password) freshCursor();
  }, [told.password]);
  const { waiting } = told;
  // (Said at the end of the line where that has room)
  const word =
    waiting && !wide
      ? `${waiting.label}, ${waiting.count > 0 ? `${waiting.count} waiting` : 'commands wait'}`
      : 'Command';
  return (
    <div className="ph-box shrink-0 min-w-0">
      {buttons && told.buttons.length + told.running.length > 0 && (
        <div className="flex items-start justify-end pt-[7px] pb-1">
          <QuickButtons
            buttons={told.buttons}
            wrap={wrap}
            end={
              told.running.length > 0 && (
                <RunningButton
                  running={told.running}
                  wide={wide}
                  open={running}
                  onOpen={onRunning}
                />
              )
            }
          />
        </div>
      )}
      <Vitals vitals={told.vitals} clock={told.clock} wide={wide} />
      <div
        data-waiting={waiting ? true : undefined}
        className={cn(
          'flex items-center h-12 border-t border-border-dim rounded-b-[inherit] transition-colors duration-200',
          waiting && 'bg-amber/[0.12]'
        )}
      >
        <button
          onClick={onHistory}
          aria-label="Commands sent before"
          className="relative w-10 h-full shrink-0 text-[16px] font-bold text-connected"
        >
          {waiting ? <PauseSign className="inset-0 m-auto w-[9px] h-[11px]" /> : '>'}
        </button>
        <input
          id="cmd-input"
          ref={setField}
          type={told.password ? 'password' : 'text'}
          placeholder={told.password ? 'Password' : word}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          onInput={(e) => {
            forgetPlace();
            // (Deleting may well end in front)
            if ((e.nativeEvent as InputEvent).inputType?.startsWith('insert')) cursorBehind();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') send();
            else if (e.key === 'ArrowUp') throughHistory(true);
            else if (e.key === 'ArrowDown') throughHistory(false);
            else return;
            e.preventDefault();
          }}
          className={cn(
            'flex-1 min-w-0 h-full bg-transparent outline-none text-text-primary',
            waiting && !wide ? 'placeholder:text-amber' : 'placeholder:text-[#666]'
          )}
        />
        {waiting && wide && <Waiting {...waiting} />}
        {!mouse && (
          <>
            <LineButton
              id="hist-up"
              label="The command before"
              onPress={() => throughHistory(true)}
            >
              <ChevronUpIcon size={18} />
            </LineButton>
            <LineButton
              id="pad-toggle"
              label={pad ? 'Hide the walking pad' : 'Show the walking pad'}
              onPress={onPad}
              on={pad}
            >
              <MoveIcon size={19} />
            </LineButton>
            <LineButton id="send-btn" label="Send" onPress={() => void send()} on>
              <ArrowRightIcon size={20} />
            </LineButton>
          </>
        )}
      </div>
    </div>
  );
}

/** It leaves the cursor on the line, and so the keyboard as it is */
function LineButton({
  id,
  label,
  onPress,
  on,
  children,
}: {
  id: string;
  label: string;
  onPress: () => void;
  on?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      id={id}
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        buzz();
        onPress();
      }}
      className={cn(
        'w-10 h-full shrink-0 grid place-items-center active:bg-white/10 rounded-md',
        on ? 'text-cyan' : 'text-[#999]'
      )}
    >
      {children}
    </button>
  );
}
