import { memo, useMemo, useRef, useState } from 'react';
import type { PinnablePanelProps } from '../types';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useBabelContext } from '../contexts/BabelContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { useSecondTick } from '../hooks/useSecondTick';
import { PANEL_ACCENT } from '../lib/accents';
import {
  FLUENT,
  UNANSWERED_LINES,
  knownLanguages,
  languageName,
  type BabelRunState,
  type Language,
} from '../lib/babel';
import { DEFAULT_BABEL_PHRASES } from '../lib/babelPhrases';
import { cn } from '../lib/cn';
import { panelRootClass, shortTime } from '../lib/panelUtils';
import { getTierForCount } from '../lib/skillTiers';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Countdown } from './Countdown';
import { BabelIcon, FolderIcon, GearIcon, PlayIcon, StopIcon } from './icons';
import { MenuButton, MenuDeleteItem, menuItemClass, menuLineClass } from './MenuButton';
import { PanelHeader } from './PanelHeader';
import { MudNumberInput, ToggleSwitch } from './shared';
import { RenameInput } from './TitleTabs';

const ACCENT = PANEL_ACCENT.babel;

type Tab = 'learn' | 'lines';
const TABS: Record<Tab, { label: string; title: string }> = {
  learn: { label: 'Learn', title: 'Your languages, and the one Babel is speaking' },
  lines: { label: 'Lines', title: 'What Babel says' },
};

/** "poor", "novice": the rank without its article */
const rank = (count: number) => getTierForCount(count).name.replace(/^an? /, '');

function Bar({ count, running = false }: { count: number; running?: boolean }) {
  return (
    <div className={cn('rounded-full bg-bg-secondary overflow-hidden', 'h-1')}>
      <div
        className={cn('h-full rounded-full', running ? 'opacity-75' : 'opacity-55')}
        style={{ width: `${Math.min(100, (count / FLUENT) * 100)}%`, background: ACCENT }}
      />
    </div>
  );
}

/** What has come of the run so far (ticks by itself) */
function RunStory({ run }: { run: BabelRunState }) {
  useSecondTick();
  const now = Date.now();
  const ago = (at: number) => `${shortTime(now - at)} ago`;
  const alone = run.unanswered && run.unanswered.lines >= UNANSWERED_LINES ? run.unanswered : null;
  return (
    <>
      <div className="flex gap-2">
        <span className="flex-1 min-w-0 text-text-label">
          {run.improves === 0
            ? 'No improvement yet'
            : `Improved ${run.improves === 1 ? 'once' : `${run.improves} times`}`}{' '}
          in {shortTime(now - run.since)}
        </span>
        {run.improvedAt !== null && <span className="text-text-dim">{ago(run.improvedAt)}</span>}
      </div>
      {alone ? (
        <div
          className="text-amber"
          title="A language is learned from someone who answers in it. Try another line, or stand by someone who speaks it."
        >
          Nobody has answered for {shortTime(now - alone.since)}
        </div>
      ) : (
        <div className="flex gap-2">
          <span className="flex-1 min-w-0 truncate text-text-label">
            {run.answer ? `${run.answer.who} answers` : 'No answer yet'}
          </span>
          {run.answer && <span className="text-text-dim">{ago(run.answer.at)}</span>}
        </div>
      )}
    </>
  );
}

function RunCard({ count, onStop }: { count: number | undefined; onStop: () => void }) {
  const { run, nextAt } = useBabelContext();
  if (!run.language) return null;
  const learning = count !== undefined && count < FLUENT;
  return (
    <div className="pb-2 mb-1.5 border-b border-border-subtle">
      <div className="flex items-baseline gap-2">
        <span className="flex-1 min-w-0 truncate text-[1.35em] text-text-heading">
          {languageName(run.language)}
        </span>
        {count !== undefined && (
          <span className="shrink-0 text-text-dim">
            {rank(count)} <span className="text-[1.35em] text-text-heading">{count}</span>
            {learning ? ` of ${FLUENT}` : ', fluent'}
          </span>
        )}
      </div>
      {learning && (
        <div className="mt-1 mb-1.5">
          <Bar count={count} running />
        </div>
      )}
      <RunStory run={run} />
      <div className="flex items-center gap-2 mt-1.5">
        <button
          onClick={onStop}
          className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-red/35 text-red hover:bg-red/10 cursor-pointer transition-colors"
        >
          <StopIcon size={9} /> Stop
        </button>
        <span className="text-text-dim">
          {nextAt === null ? (
            'Goes on when you are logged in'
          ) : (
            <>
              Next line in <Countdown at={nextAt} />
            </>
          )}
        </span>
      </div>
    </div>
  );
}

function LanguageRow({ language, onStart }: { language: Language; onStart: () => void }) {
  return (
    <button
      onClick={onStart}
      title={`Say lines in ${language.name}`}
      className="group flex items-center gap-2 w-full py-[3px] text-left cursor-pointer rounded-sm hover:bg-bg-secondary"
    >
      <span className="shrink-0 text-text-label group-hover:text-text-heading">
        <PlayIcon size={9} />
      </span>
      <span className="w-[8em] shrink-0 truncate text-text-primary">{language.name}</span>
      <span className="flex-1 min-w-0">
        <Bar count={language.count} />
      </span>
      <span className="w-[5.8em] shrink-0 truncate text-text-dim">{rank(language.count)}</span>
      <span className="w-[1.8em] shrink-0 text-right tabular-nums text-text-label">
        {language.count}
      </span>
    </button>
  );
}

function LearnTab() {
  const { updateBabelEnabled, updateBabelLanguage } = useAppSettingsContext();
  const { run } = useBabelContext();
  const { skillData } = useSkillTrackerContext();
  const { learning, fluent } = useMemo(() => knownLanguages(skillData.skills), [skillData.skills]);
  const start = (id: string) => {
    updateBabelLanguage(id);
    updateBabelEnabled(true);
  };
  const others = (list: Language[]) => list.filter((l) => l.id !== run.language);
  const count = [...learning, ...fluent].find((l) => l.id === run.language)?.count;
  return (
    <>
      <RunCard count={count} onStop={() => updateBabelEnabled(false)} />
      {learning.length + fluent.length === 0 && (
        <div className="text-text-dim">
          No languages known yet. They come with your skills when you log in.
        </div>
      )}
      {others(learning).map((l) => (
        <LanguageRow key={l.id} language={l} onStart={() => start(l.id)} />
      ))}
      {others(fluent).length > 0 && (
        <div className={cn(others(learning).length > 0 && 'mt-2')}>
          <div className="text-[0.9em] text-text-dim">Fluent ({others(fluent).length})</div>
          <div className="text-text-dim">
            {others(fluent).map((l, i) => (
              <span key={l.id}>
                {i > 0 && ', '}
                <button
                  onClick={() => start(l.id)}
                  title={`${l.count} improvements. Click to say lines in it, for someone else to learn`}
                  className="text-text-label hover:text-text-heading hover:underline cursor-pointer"
                >
                  {l.name}
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function LinesTab({ lines, setLines }: { lines: string[]; setLines: (lines: string[]) => void }) {
  const { babelLine, updateBabelLine } = useAppSettingsContext();
  /** The row being edited; the row after the last is a new line */
  const [editing, setEditing] = useState<number | null>(null);
  const lastRef = useRef(babelLine);
  if (babelLine) lastRef.current = babelLine;
  const one = babelLine !== '';
  const only = (line: string) => updateBabelLine(line);

  const done = (index: number, text: string | null) => {
    setEditing(null);
    if (!text || text === lines[index]) return;
    const next = [...lines];
    next[index] = text;
    if (one && (lines[index] === babelLine || index === lines.length)) only(text);
    setLines(next);
  };
  const modes = [
    { on: !one, label: 'Any of them', pick: () => only('') },
    {
      on: one,
      label: 'Only one',
      pick: () => only(lines.includes(lastRef.current) ? lastRef.current : (lines[0] ?? '')),
    },
  ];
  const input = (index: number, value: string) => (
    <RenameInput
      value={value}
      label={value ? 'Edit line' : 'New line'}
      className="border-border-dim"
      onDone={(text) => done(index, text)}
    />
  );
  return (
    <>
      <div className="flex gap-3 mb-1.5">
        {modes.map(({ on, label, pick }) => (
          <button
            key={label}
            onClick={pick}
            aria-pressed={on}
            className={cn(
              'border-b cursor-pointer',
              on ? 'text-text-heading' : 'text-text-dim border-transparent hover:text-text-label'
            )}
            style={on ? { borderColor: ACCENT } : undefined}
          >
            {label}
          </button>
        ))}
        <button
          onClick={() => setEditing(lines.length)}
          title="Add a line of your own"
          className="ml-auto text-text-dim hover:text-text-primary cursor-pointer"
        >
          + Add
        </button>
      </div>
      {editing === lines.length && input(lines.length, '')}
      {lines.map((line, i) => {
        const chosen = one && line === babelLine;
        if (editing === i) return <div key={i}>{input(i, line)}</div>;
        return (
          <div key={i} className="group flex items-center gap-1.5">
            <button
              onClick={() => (one ? only(line) : setEditing(i))}
              title={one ? `Say only this: ${line}` : line}
              className="flex-1 min-w-0 flex items-center gap-2 py-px text-left cursor-pointer"
            >
              {one && (
                <span
                  className="shrink-0 w-[7px] h-[7px] rounded-full border border-text-dim"
                  style={chosen ? { background: ACCENT, borderColor: ACCENT } : undefined}
                />
              )}
              <span
                className={cn(
                  'truncate',
                  chosen ? 'text-text-primary' : one ? 'text-text-dim' : 'text-text-label'
                )}
              >
                {line}
              </span>
            </button>
            <span className="hidden group-hover:flex items-center gap-1.5">
              <button
                onClick={() => setEditing(i)}
                className="text-[0.9em] text-text-dim hover:text-text-primary cursor-pointer"
              >
                Edit
              </button>
              {lines.length > 1 && (
                <ConfirmDeleteButton onDelete={() => setLines(lines.filter((_, n) => n !== i))} />
              )}
            </span>
          </div>
        );
      })}
    </>
  );
}

export const BabelPanel = memo(function BabelPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const {
    babelEnabled,
    babelIntervalSeconds,
    babelLine,
    babelPhrases,
    babelStopAtFluent,
    updateBabelIntervalSeconds,
    updateBabelLine,
    updateBabelPhrases,
    updateBabelStopAtFluent,
    panelFontSize,
  } = useAppSettingsContext();
  const [tab, setTab] = useState<Tab>('learn');
  const fileRef = useRef<HTMLInputElement>(null);
  const own = babelPhrases.length > 0;

  /** None: the built-in ones */
  const setLines = (lines: string[]) => {
    updateBabelPhrases(lines);
    const left = lines.length > 0 ? lines : DEFAULT_BABEL_PHRASES;
    // (An edited line is chosen anew by the tab, before this)
    const gone = babelLine !== '' && !left.includes(babelLine);
    if (gone && left.length !== (own ? babelPhrases : DEFAULT_BABEL_PHRASES).length) {
      updateBabelLine('');
    }
  };
  const loadFile = (file: File | undefined) => {
    void file?.text().then((text) => {
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) return;
      updateBabelPhrases(lines);
      if (!lines.includes(babelLine)) updateBabelLine('');
    });
  };

  return (
    <div className={panelRootClass(mode === 'pinned')}>
      <PanelHeader
        icon={<BabelIcon size={12} />}
        title={
          <span className="flex items-center gap-2.5">
            {(Object.keys(TABS) as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                aria-pressed={tab === t}
                title={TABS[t].title}
                className={cn(
                  'border-b cursor-pointer',
                  tab === t
                    ? 'text-text-heading'
                    : 'text-text-dim border-transparent hover:text-text-label'
                )}
                style={tab === t ? { borderColor: ACCENT } : undefined}
              >
                {TABS[t].label}
              </button>
            ))}
          </span>
        }
        badge={
          <MenuButton icon={<GearIcon size={11} />} title="Babel settings">
            {(close) => (
              <>
                <label className="flex items-center justify-between gap-2 px-2 py-1 text-text-label">
                  Seconds between lines
                  <MudNumberInput
                    accent="pink"
                    size="sm"
                    min={10}
                    max={120}
                    value={babelIntervalSeconds}
                    onChange={updateBabelIntervalSeconds}
                    disabled={babelEnabled}
                    className="w-[48px] text-center"
                  />
                </label>
                <div className="px-2 pb-1 text-[10px] text-text-dim">
                  {babelEnabled
                    ? 'Stop Babel to change it.'
                    : 'A language improves every 30 seconds at best.'}
                </div>
                <label className="flex items-center justify-between gap-2 px-2 py-1 text-text-label">
                  Stop when fluent ({FLUENT})
                  <ToggleSwitch
                    checked={babelStopAtFluent}
                    onChange={updateBabelStopAtFluent}
                    accent={ACCENT}
                  />
                </label>
                <div className={menuLineClass} />
                <button
                  onClick={() => {
                    fileRef.current?.click();
                    close();
                  }}
                  title="A text file with one line of speech on each line. It takes the place of the lines you have"
                  className={menuItemClass}
                >
                  <FolderIcon size={11} /> Load lines from a file
                </button>
                {own && (
                  <MenuDeleteItem
                    label="Back to the built-in lines"
                    onDelete={() => {
                      updateBabelPhrases([]);
                      if (!DEFAULT_BABEL_PHRASES.includes(babelLine)) updateBabelLine('');
                      close();
                    }}
                  />
                )}
              </>
            )}
          </MenuButton>
        }
        panel="babel"
        mode={mode}
      />
      <input
        ref={fileRef}
        type="file"
        accept=".txt"
        aria-label="File with lines"
        onChange={(e) => {
          loadFile(e.target.files?.[0]);
          e.target.value = '';
        }}
        className="hidden"
      />
      <div
        className="panel-content flex-1 overflow-y-auto px-3 py-2 font-mono leading-[1.45]"
        style={{ fontSize: panelFontSize + 'px' }}
      >
        {tab === 'learn' ? (
          <LearnTab />
        ) : (
          <LinesTab lines={own ? babelPhrases : DEFAULT_BABEL_PHRASES} setLines={setLines} />
        )}
      </div>
    </div>
  );
});
