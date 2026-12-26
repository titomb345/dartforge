import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { QuickButton, QuickButtonStep } from '../types';
import { toggleFromSteps, toggleSteps, variableFor } from '../lib/quickButtons';
import { cn } from '../lib/cn';
import { MudInput, ColorPicker, COLOR_PRESETS } from './shared';
import { QuickButtonFace, quickButtonClass } from './QuickButtonFace';
import { ScriptEditor } from './ScriptEditor';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { PlusIcon } from './icons';

interface QuickButtonEditorProps {
  button: QuickButton | null;
  anchorRect: DOMRect | null;
  /** The step of a toggle to open on */
  startStep?: number | null;
  /** `stepNow`: where a step it had stands now (the first when it is gone;
   *  null: it was no toggle) */
  onSave: (data: Omit<QuickButton, 'id'>, stepNow: (before: number) => number | null) => void;
  onCancel: () => void;
}

/** Two choices side by side, the one that holds underlined */
function Choice<T extends string | boolean>({
  options,
  value,
  onChange,
}: {
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex gap-3">
      {options.map(([option, name]) => (
        <button
          key={name}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={cn(
            'text-[11px] pb-0.5 border-b cursor-pointer transition-colors',
            value === option
              ? 'text-text-primary border-cyan'
              : 'text-text-muted border-transparent hover:text-text-primary'
          )}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

function Field({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <span className="shrink-0 w-[62px] pt-[5px] text-[11px] text-text-muted">{name}</span>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

/** What a button says, its color and what it does: a plain one, or one step */
function FaceFields({
  label,
  color,
  body,
  bodyMode,
  labelName,
  labelHint,
  labelRef,
  bodyHint,
  onChange,
  onSave,
}: Pick<QuickButtonStep, 'label' | 'color' | 'body' | 'bodyMode'> & {
  labelName: string;
  labelHint: string;
  labelRef: React.Ref<HTMLInputElement>;
  bodyHint: string;
  onChange: (change: Partial<QuickButtonStep>) => void;
  onSave: () => void;
}) {
  return (
    <>
      <Field name="Label">
        <MudInput
          ref={labelRef}
          value={label}
          onChange={(e) => onChange({ label: e.target.value })}
          placeholder={labelHint}
          aria-label={labelName}
          size="sm"
          className="w-full"
          maxLength={20}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSave();
          }}
        />
      </Field>
      <Field name="Color">
        {/* (The ring of the chosen one stands out to the left) */}
        <div className="pt-[3px] pl-[3px]">
          <ColorPicker value={color} onChange={(hex) => onChange({ color: hex })} />
        </div>
      </Field>
      <Field name="Do this">
        <div className="flex items-baseline justify-between gap-2 pt-1 mb-1.5">
          <Choice
            options={
              [
                ['commands', 'Commands'],
                ['script', 'Script'],
              ] as const
            }
            value={bodyMode}
            onChange={(mode) => onChange({ bodyMode: mode })}
          />
          <span className="text-[10px] text-text-dim truncate">
            {bodyMode === 'commands' ? 'One per line' : 'send(), echo(), delay()'}
          </span>
        </div>
        {bodyMode === 'script' ? (
          <div style={{ height: 150 }}>
            <ScriptEditor
              value={body}
              onChange={(text) => onChange({ body: text })}
              placeholder={bodyHint}
              onSave={onSave}
            />
          </div>
        ) : (
          <textarea
            value={body}
            onChange={(e) => onChange({ body: e.target.value })}
            placeholder={bodyHint}
            spellCheck={false}
            rows={4}
            className="block w-full font-mono text-[11px] bg-bg-input border border-border-dim rounded px-2 py-1 text-text-primary placeholder:text-text-dim focus:outline-none focus:border-cyan/40 resize-y"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.ctrlKey) onSave();
            }}
          />
        )}
      </Field>
    </>
  );
}

/* ── Steps of a toggle ────────────────────────────────────────── */

type EditedStep = QuickButtonStep & { key: number };
let lastStepKey = 0;
const editedStep = (step: QuickButtonStep): EditedStep => ({ ...step, key: ++lastStepKey });
const blankStep = (color: string) =>
  editedStep({ label: '', color, body: '', bodyMode: 'commands' });

/** Off and on, as a new toggle starts */
const newSteps = () => [blankStep(COLOR_PRESETS[1].hex), blankStep(COLOR_PRESETS[0].hex)];

const smallClass =
  'text-[11px] text-text-muted hover:text-text-primary cursor-pointer disabled:opacity-30 disabled:cursor-default transition-colors';

/** The large window for a script takes the clicks and the Escape */
const scriptWindowOpen = () => document.querySelector('[data-script-window]') !== null;

/* ── Main Editor ──────────────────────────────────────────────── */

export function QuickButtonEditor({
  button,
  anchorRect,
  startStep,
  onSave,
  onCancel,
}: QuickButtonEditorProps) {
  // Simple button state
  const [label, setLabel] = useState(button?.label ?? '');
  const [color, setColor] = useState(button?.color ?? COLOR_PRESETS[0].hex);
  const [body, setBody] = useState(button?.body ?? '');
  const [bodyMode, setBodyMode] = useState<'commands' | 'script'>(button?.bodyMode ?? 'commands');

  // Toggle mode
  const [isToggle, setIsToggle] = useState(!!button?.toggle);
  const [variable, setVariable] = useState(button?.toggle?.variable ?? '');
  const [steps, setSteps] = useState<EditedStep[]>(() =>
    button?.toggle ? toggleSteps(button.toggle).map(editedStep) : newSteps()
  );
  const [shownKey, setShownKey] = useState((steps[startStep ?? 0] ?? steps[0]).key);
  const shown = Math.max(
    0,
    steps.findIndex((s) => s.key === shownKey)
  );
  const current = steps[shown];
  const editStep = (key: number, change: Partial<QuickButtonStep>) =>
    setSteps((all) => all.map((s) => (s.key === key ? { ...s, ...change } : s)));
  const moveStep = (from: number, by: 1 | -1) =>
    setSteps((all) => {
      const next = [...all];
      [next[from], next[from + by]] = [next[from + by], next[from]];
      return next;
    });
  const labelRef = useRef<HTMLInputElement>(null);
  const showStep = (key: number) => {
    setShownKey(key);
    setTimeout(() => labelRef.current?.focus(), 0);
  };
  const addStep = () => {
    const unused = COLOR_PRESETS.find((c) => !steps.some((s) => s.color === c.hex));
    const step = blankStep((unused ?? COLOR_PRESETS[0]).hex);
    setSteps([...steps, step]);
    showStep(step.key);
  };

  /** The steps the toggle had, wherever they are moved */
  const [keysBefore] = useState(() => (button?.toggle ? steps.map((s) => s.key) : null));

  // The first step of a button turned into a toggle is what the button was
  const chooseKind = (toggle: boolean) => {
    setIsToggle(toggle);
    const untouched = steps.every((s) => !s.label && !s.body);
    if (toggle && untouched && (label.trim() || body.trim()))
      editStep(steps[0].key, { label, color, body, bodyMode });
  };

  const popoverRef = useRef<HTMLDivElement>(null);
  const contents = JSON.stringify([label, color, body, bodyMode, isToggle, variable, steps]);
  const [contentsAtFirst] = useState(contents);
  const changedRef = useRef(false);
  changedRef.current = contents !== contentsAtFirst;

  useEffect(() => {
    setTimeout(() => labelRef.current?.focus(), 50);
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      // (A click beside it must not cost what was typed: Cancel does that)
      if (changedRef.current || scriptWindowOpen()) return;
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onCancel();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onCancel]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // (An open "Del?" takes the first one)
      if (e.key === 'Escape' && !e.defaultPrevented && !scriptWindowOpen()) onCancel();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onCancel]);

  const canSave = isToggle
    ? steps.every((s) => s.label.trim().length > 0)
    : label.trim().length > 0;
  const editorWidth = 360;

  const handleSave = () => {
    if (isToggle) {
      if (!canSave) return;
      const saved = steps.map(
        ({ key: _, ...s }): QuickButtonStep => ({
          ...s,
          label: s.label.trim(),
          when: s.when?.trim() || undefined,
        })
      );
      // The root label and color are the first step's
      onSave(
        {
          label: saved[0].label,
          color: saved[0].color,
          body: '',
          bodyMode: 'commands',
          enabled: button?.enabled ?? true,
          toggle: toggleFromSteps(variable.trim() || variableFor(saved[0].label), saved),
        },
        (before) =>
          keysBefore &&
          Math.max(
            0,
            steps.findIndex((s) => s.key === keysBefore[before])
          )
      );
    } else {
      if (!label.trim()) return;
      onSave(
        {
          label: label.trim(),
          color,
          body,
          bodyMode,
          enabled: button?.enabled ?? true,
          toggle: undefined, // (it may have been one)
        },
        () => null
      );
    }
  };

  const [, resized] = useState(0);
  useEffect(() => {
    const again = () => resized((n) => n + 1);
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, []);

  // Position popover above the anchor (the button bar lives near the bottom)
  const style: React.CSSProperties = { position: 'fixed', zIndex: 9999 };
  if (anchorRect) {
    // (In a window made smaller since, where the button was may be outside)
    const anchorTop = Math.min(anchorRect.top, window.innerHeight - 90);
    const spaceBelow = window.innerHeight - anchorRect.bottom;
    if (spaceBelow > 380) {
      style.top = anchorRect.bottom + 4;
      style.maxHeight = spaceBelow - 12;
    } else {
      style.bottom = window.innerHeight - anchorTop + 4;
      style.maxHeight = anchorTop - 12;
    }
    style.left = Math.max(8, Math.min(anchorRect.left, window.innerWidth - editorWidth - 8));
  } else {
    style.top = '50%';
    style.left = '50%';
    style.transform = 'translate(-50%, -50%)';
    style.maxHeight = 'calc(100vh - 40px)';
  }

  return createPortal(
    <div
      ref={popoverRef}
      style={{ ...style, width: editorWidth }}
      className="bg-bg-primary border border-border rounded-lg shadow-lg overflow-y-auto"
    >
      <div className="flex items-baseline justify-between px-3 pt-2.5 pb-2 border-b border-border-dim">
        <span className="text-[12px] font-semibold text-text-primary">
          {button ? 'Edit button' : 'New button'}
        </span>
        <Choice
          options={
            [
              [false, 'Button'],
              [true, 'Toggle'],
            ] as const
          }
          value={isToggle}
          onChange={chooseKind}
        />
      </div>

      {/* The button as it will stand on the bar; of a toggle every step, to
          pick the one to edit */}
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2.5 border-b border-border-dim">
        {isToggle ? (
          <>
            {steps.map((s, i) => (
              <button
                key={s.key}
                type="button"
                aria-pressed={i === shown}
                onClick={() => showStep(s.key)}
                title={`Step ${i + 1} of ${steps.length}`}
                className={cn(quickButtonClass, i === shown && 'ring-1 ring-text-muted')}
              >
                {s.label.trim() ? (
                  <QuickButtonFace label={s.label.trim()} color={s.color} isToggle />
                ) : (
                  <span className="text-text-dim">step {i + 1}</span>
                )}
              </button>
            ))}
            <button
              type="button"
              onClick={addStep}
              title="Add step"
              className="flex items-center justify-center w-5 h-[22px] rounded-[5px] text-text-dim hover:text-text-heading hover:bg-white/5 cursor-pointer"
            >
              <PlusIcon size={10} />
            </button>
          </>
        ) : (
          <span className={cn(quickButtonClass, '!cursor-default')}>
            {label.trim() ? (
              <QuickButtonFace label={label.trim()} color={color} isToggle={false} />
            ) : (
              <span className="text-text-dim">label</span>
            )}
          </span>
        )}
      </div>

      {isToggle ? (
        <>
          <div
            key={current.key}
            data-step={shown}
            className="flex flex-col gap-2.5 px-3 py-3 border-b border-border-dim"
          >
            <FaceFields
              label={current.label}
              color={current.color}
              body={current.body}
              bodyMode={current.bodyMode}
              labelName={`Label of step ${shown + 1}`}
              labelHint={['e.g. AFK: off', 'e.g. AFK: on'][shown] ?? 'Name: value'}
              labelRef={labelRef}
              bodyHint={current.bodyMode === 'script' ? "echo('AFK mode on');" : 'set who to on'}
              onChange={(change) => editStep(current.key, change)}
              onSave={handleSave}
            />
            <Field name="Shown if">
              <MudInput
                value={current.when ?? ''}
                onChange={(e) => editStep(current.key, { when: e.target.value })}
                placeholder="the game says this (optional)"
                aria-label={`Text that means step ${shown + 1}`}
                title="When a line from the game contains this text, the button shows this step, without running it. * stands for any one word"
                size="sm"
                className="w-full"
              />
            </Field>
            <div className="flex items-center gap-3 pl-[70px]">
              <button
                type="button"
                className={smallClass}
                disabled={shown === 0}
                onClick={() => moveStep(shown, -1)}
              >
                Step left
              </button>
              <button
                type="button"
                className={smallClass}
                disabled={shown === steps.length - 1}
                onClick={() => moveStep(shown, 1)}
              >
                Step right
              </button>
              {steps.length > 2 && (
                <span className="ml-auto">
                  <ConfirmDeleteButton
                    onDelete={() => {
                      setShownKey(steps[shown === 0 ? 1 : shown - 1].key);
                      setSteps(steps.filter((s) => s.key !== current.key));
                    }}
                    variant="fixed"
                    size={11}
                    title="Delete this step"
                  />
                </span>
              )}
            </div>
          </div>
          <div className="px-3 pt-3">
            <Field name="Variable">
              <MudInput
                value={variable}
                onChange={(e) => setVariable(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                placeholder={variableFor(steps[0].label)}
                aria-label="Variable"
                size="sm"
                className="w-full"
                maxLength={30}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSave();
                }}
              />
              <span className="block mt-1 text-[10px] leading-snug text-text-dim">
                Each click runs the next step and sets this to its number, 0 to {steps.length - 1},
                for your scripts. Leave it empty for a name of its own
              </span>
            </Field>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-2.5 px-3 pt-3">
          <FaceFields
            label={label}
            color={color}
            body={body}
            bodyMode={bodyMode}
            labelName="Label"
            labelHint="e.g. Heal"
            labelRef={labelRef}
            bodyHint={bodyMode === 'script' ? "await send('cast heal');" : 'cast heal\nlook'}
            onChange={(change) => {
              if (change.label !== undefined) setLabel(change.label);
              if (change.color !== undefined) setColor(change.color);
              if (change.body !== undefined) setBody(change.body);
              if (change.bodyMode !== undefined) setBodyMode(change.bodyMode);
            }}
            onSave={handleSave}
          />
        </div>
      )}

      <div className="flex items-center justify-end gap-1.5 px-3 py-3">
        {!canSave && (
          <span className="mr-auto text-[10px] text-text-dim">
            {isToggle ? 'Every step needs a label' : 'Needs a label'}
          </span>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="h-6 px-3 rounded-[5px] text-[11px] text-text-label bg-white/5 hover:bg-white/10 cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={!canSave}
          className="h-6 px-3 rounded-[5px] text-[11px] font-semibold text-bg-primary bg-cyan hover:brightness-110 disabled:opacity-30 disabled:cursor-default cursor-pointer"
        >
          {button ? 'Save' : 'Add'}
        </button>
      </div>
    </div>,
    document.body
  );
}
