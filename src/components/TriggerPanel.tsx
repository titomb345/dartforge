import { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { useTriggerContext } from '../contexts/TriggerContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { matchTriggers, expandTriggerBody } from '../lib/triggerEngine';
import { formatCommandPreview } from '../lib/commandUtils';
import { useFilteredGroups } from '../lib/useFilteredGroups';
import { charDisplayName } from '../lib/panelUtils';
import type {
  BodyMode,
  Trigger,
  TriggerId,
  TriggerMatchMode,
  TriggerPrefill,
  TriggerScope,
} from '../types/trigger';
import { PlusIcon, ChevronDownIcon, ChevronUpIcon, PlayIcon, TriggerIcon } from './icons';
import { PanelHeader } from './PanelHeader';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { FilterPill } from './FilterPill';
import { MudInput, MudTextarea, MudButton, MudNumberInput, ToggleSwitch } from './shared';
import { ScriptEditor } from './ScriptEditor';
import { TemporaryBadge, TemporaryCheckbox } from './TemporaryControls';
import { SyntaxHelpTable, SCRIPT_API_HELP_ROWS, SCRIPT_ACCENT } from './SyntaxHelpTable';
import type { HelpRow } from './SyntaxHelpTable';
import { GAG_GROUPS, NPC_GAG_DISPLAY_PATTERNS } from '../lib/gagPatterns';
import type { GagGroupId } from '../lib/gagPatterns';

interface TriggerPanelProps {
  onClose: () => void;
  /** Play a sound by name through the same library a firing trigger uses. */
  onTestSound: (soundName: string) => void;
}

const MATCH_MODE_LABELS: Record<TriggerMatchMode, string> = {
  substring: 'Substring',
  exact: 'Exact',
  regex: 'Regex',
};

const HIGHLIGHT_PRESETS: { label: string; code: string; hex: string }[] = [
  { label: 'Yellow', code: '33', hex: '#ffff00' },
  { label: 'Red', code: '31', hex: '#ff5555' },
  { label: 'Green', code: '32', hex: '#50fa7b' },
  { label: 'Cyan', code: '36', hex: '#8be9fd' },
  { label: 'Magenta', code: '35', hex: '#ff79c6' },
  { label: 'White', code: '1;37', hex: '#ffffff' },
];

const PRESET_CODES = new Set(HIGHLIGHT_PRESETS.map((p) => p.code));

/** Convert hex fg/bg to an ANSI 24-bit color code string. */
function hexToAnsi(fg: string | null, bg: string | null): string | null {
  const parts: string[] = [];
  if (fg) {
    const r = parseInt(fg.slice(1, 3), 16),
      g = parseInt(fg.slice(3, 5), 16),
      b = parseInt(fg.slice(5, 7), 16);
    parts.push(`38;2;${r};${g};${b}`);
  }
  if (bg) {
    const r = parseInt(bg.slice(1, 3), 16),
      g = parseInt(bg.slice(3, 5), 16),
      b = parseInt(bg.slice(5, 7), 16);
    parts.push(`48;2;${r};${g};${b}`);
  }
  return parts.length > 0 ? parts.join(';') : null;
}

/** Parse an ANSI code string back to hex fg/bg values. Returns null for non-24-bit codes. */
function ansiToHex(code: string): { fg: string | null; bg: string | null } | null {
  const fgMatch = code.match(/38;2;(\d+);(\d+);(\d+)/);
  const bgMatch = code.match(/48;2;(\d+);(\d+);(\d+)/);
  if (!fgMatch && !bgMatch) return null;
  const toHex = (r: string, g: string, b: string) =>
    '#' + [r, g, b].map((v) => parseInt(v).toString(16).padStart(2, '0')).join('');
  return {
    fg: fgMatch ? toHex(fgMatch[1], fgMatch[2], fgMatch[3]) : null,
    bg: bgMatch ? toHex(bgMatch[1], bgMatch[2], bgMatch[3]) : null,
  };
}

// --- Trigger Row ---

function TriggerRow({
  trigger,
  scope,
  onEdit,
}: {
  trigger: Trigger;
  scope: TriggerScope;
  onEdit: (id: TriggerId) => void;
}) {
  const { toggleTrigger, deleteTrigger } = useTriggerContext();

  return (
    <div
      className="group flex items-center gap-1.5 px-2 py-1.5 hover:bg-bg-secondary rounded transition-[background] duration-150 cursor-pointer"
      onClick={() => onEdit(trigger.id)}
    >
      <ConfirmDeleteButton onDelete={() => deleteTrigger(trigger.id, scope)} />
      <span
        className={`text-[11px] font-mono flex-1 truncate ${
          trigger.name
            ? 'text-text-primary'
            : trigger.matchMode === 'substring'
              ? 'text-[#ff79c6]'
              : trigger.matchMode === 'exact'
                ? 'text-[#f59e0b]'
                : 'text-[#22d3ee]'
        }`}
        title={
          trigger.name
            ? `${trigger.name}\nPattern: ${trigger.pattern}\n${trigger.matchMode} match`
            : `${trigger.pattern}\n${trigger.matchMode} match`
        }
      >
        {trigger.name || trigger.pattern}
      </span>
      {trigger.temporary && <TemporaryBadge />}
      {trigger.multiLine && (
        <span
          title="Multi-line trigger"
          className="text-[8px] font-mono px-1 py-px rounded border border-[#bd93f9]/40 text-[#bd93f9] bg-[#bd93f9]/10 shrink-0"
        >
          ML
        </span>
      )}
      {trigger.bodyMode === 'script' && (
        <span
          title="JavaScript script mode"
          className="text-[8px] font-mono px-1 py-px rounded border border-[#8be9fd]/40 text-[#8be9fd] bg-[#8be9fd]/10 shrink-0"
        >
          JS
        </span>
      )}
      {trigger.gag && (
        <span
          title="Gag (line suppressed)"
          className="text-[8px] font-mono px-1 py-px rounded border border-[#f59e0b]/40 text-[#f59e0b] bg-[#f59e0b]/10 shrink-0"
        >
          G
        </span>
      )}
      {!trigger.gag && trigger.replacement && (
        <span
          title="Rewrites the matched line"
          className="text-[8px] font-mono px-1 py-px rounded border border-[#50fa7b]/40 text-[#50fa7b] bg-[#50fa7b]/10 shrink-0"
        >
          RW
        </span>
      )}
      <button
        onClick={(e) => {
          e.stopPropagation();
          toggleTrigger(trigger.id, scope);
        }}
        title={trigger.enabled ? 'Disable trigger' : 'Enable trigger'}
        className={`text-[9px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 shrink-0 ${
          trigger.enabled
            ? 'text-green border-green/40 bg-green/10'
            : 'text-text-dim border-border-dim bg-transparent'
        }`}
      >
        {trigger.enabled ? 'on' : 'off'}
      </button>
    </div>
  );
}

// --- Syntax Help ---

const TRIGGER_ACCENT = '#ff79c6';

const TRIGGER_HELP_ROWS: HelpRow[] = [
  { token: '$0', desc: 'The matched text (full match for regex, matched portion for substring)' },
  {
    token: '$1 $2 .. $9',
    desc: 'Regex capture groups',
    example: "Pattern: (\\w+) tells you '(.+)'  →  $1 = name, $2 = message",
  },
  { token: '$line', desc: 'The full matched line (ANSI-stripped)' },
  { token: '$me', desc: 'Your active character name (lowercase)' },
  { token: '$Me', desc: 'Your active character name (Capitalized)' },
  {
    token: '$varName',
    desc: 'User-defined variable (set via /var)',
    example: '/var target goblin  \u2192  $target = goblin',
  },
  {
    token: ';; (default)',
    desc: 'Command separator — sends multiple commands (configurable in Settings)',
    example: '/echo Alert!;;say hello',
  },
  { token: '\\;;', desc: 'Literal separator (escaped with \\)' },
  {
    token: '/delay <ms>',
    desc: 'Pause between commands (milliseconds)',
    example: '/delay 1000;;cast heal',
  },
  {
    token: '/echo <text>',
    desc: 'Print text locally (not sent to MUD)',
    example: '/echo [TRIGGER] Combat started',
  },
  {
    token: '/spam <N> <cmd>',
    desc: 'Repeat a command N times (max 1000)',
    example: '/spam 3 say hello',
  },
  {
    token: '/var <name> <val>',
    desc: 'Set a variable (track state from triggers)',
    example: '/var foe $1  →  $foe tracks attacker',
  },
  { token: '/convert <amt>', desc: 'Convert currency and display locally', example: '/convert $0' },
];

const TRIGGER_HELP_FOOTER = (
  <>
    <span className="text-text-label">Match modes:</span>{' '}
    <span className="font-mono" style={{ color: TRIGGER_ACCENT }}>
      Substring
    </span>{' '}
    = pattern appears anywhere in line (case-insensitive).{' '}
    <span className="font-mono" style={{ color: TRIGGER_ACCENT }}>
      Exact
    </span>{' '}
    = entire line must match exactly.{' '}
    <span className="font-mono" style={{ color: TRIGGER_ACCENT }}>
      Regex
    </span>{' '}
    = regular expression, capture groups become $1, $2.
  </>
);

function BodySyntaxHelp() {
  return (
    <SyntaxHelpTable
      rows={TRIGGER_HELP_ROWS}
      accentColor={TRIGGER_ACCENT}
      footer={TRIGGER_HELP_FOOTER}
    />
  );
}

const TRIGGER_SCRIPT_HELP_ROWS: HelpRow[] = [
  ...SCRIPT_API_HELP_ROWS,
  { token: '$0', desc: 'Full regex match (or matched substring)' },
  { token: '$1 .. $9', desc: 'Regex capture groups' },
  { token: '$line', desc: 'Full ANSI-stripped line' },
  { token: '$me / $Me', desc: 'Character name (lower / Capitalized)' },
];

function ScriptSyntaxHelp() {
  return (
    <SyntaxHelpTable
      rows={TRIGGER_SCRIPT_HELP_ROWS}
      accentColor={SCRIPT_ACCENT}
      footer={
        <>
          <span className="text-text-label">Script mode:</span> Body is JavaScript with{' '}
          <span className="font-mono" style={{ color: SCRIPT_ACCENT }}>
            await
          </span>{' '}
          support. Global script functions are available. Errors are printed to the terminal in red.
        </>
      }
    />
  );
}

// --- Trigger Editor ---

function TriggerEditor({
  trigger,
  prefill,
  scope: initialScope,
  activeCharacter,
  onSave,
  onCancel,
  onTestSound,
}: {
  trigger: Trigger | null; // null = creating new
  prefill?: TriggerPrefill | null;
  scope: TriggerScope;
  activeCharacter: string | null;
  onSave: (
    data: {
      name?: string;
      pattern: string;
      matchMode: TriggerMatchMode;
      body: string;
      group: string;
      cooldownMs: number;
      gag: boolean;
      highlight: string | null;
      replacement: string | null;
      soundName?: string | null;
      bodyMode?: BodyMode;
      multiLine?: boolean;
      endPattern?: string;
      temporary?: boolean;
    },
    scope: TriggerScope,
    existingId?: TriggerId
  ) => void;
  onCancel: () => void;
  onTestSound: (soundName: string) => void;
}) {
  const [name, setName] = useState(trigger?.name ?? '');
  const [pattern, setPattern] = useState(trigger?.pattern ?? prefill?.pattern ?? '');
  const [matchMode, setMatchMode] = useState<TriggerMatchMode>(
    trigger?.matchMode ?? prefill?.matchMode ?? 'substring'
  );
  const [body, setBody] = useState(trigger?.body ?? prefill?.body ?? '');
  const [group, setGroup] = useState(trigger?.group ?? prefill?.group ?? '');
  const [scope, setScope] = useState<TriggerScope>(initialScope);
  const [cooldownMs, setCooldownMs] = useState(trigger?.cooldownMs ?? 0);
  const [gag, setGag] = useState(trigger?.gag ?? prefill?.gag ?? false);
  const [highlight, setHighlight] = useState<string | null>(trigger?.highlight ?? null);
  const [replacement, setReplacement] = useState(trigger?.replacement ?? '');
  const [soundName, setSoundName] = useState<string | null>(
    trigger?.soundName ?? (trigger?.soundAlert ? 'chime1' : null)
  );
  const { customSounds } = useAppSettingsContext();
  const soundNames = useMemo(() => {
    const names = ['chime1', 'chime2'];
    for (const s of customSounds) {
      if (s.name !== 'chime1' && s.name !== 'chime2') names.push(s.name);
    }
    return names;
  }, [customSounds]);
  const [bodyMode, setBodyMode] = useState<BodyMode>(
    trigger?.bodyMode ?? prefill?.bodyMode ?? 'text'
  );
  const [multiLine, setMultiLine] = useState(trigger?.multiLine ?? false);
  const [endPattern, setEndPattern] = useState(trigger?.endPattern ?? '');
  const [temporary, setTemporary] = useState(trigger?.temporary ?? false);
  const { commandSeparator } = useAppSettingsContext();

  // Custom highlight color state
  const initCustom =
    trigger?.highlight && !PRESET_CODES.has(trigger.highlight)
      ? ansiToHex(trigger.highlight)
      : null;
  const [customMode, setCustomMode] = useState(initCustom !== null);
  const [customFg, setCustomFg] = useState<string>(initCustom?.fg ?? '#ffffff');
  const [customBg, setCustomBg] = useState<string>(initCustom?.bg ?? '#000000');
  const [customFgEnabled, setCustomFgEnabled] = useState(
    initCustom?.fg !== null && initCustom !== null
  );
  const [customBgEnabled, setCustomBgEnabled] = useState(
    initCustom?.bg !== null && initCustom !== null
  );
  const [testInput, setTestInput] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const patternRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    patternRef.current?.focus();
  }, []);

  // Live match + expansion preview
  const preview = useMemo(() => {
    if (!testInput.trim() || !pattern.trim()) return null;
    const tempTrigger: Trigger = {
      id: 'preview',
      pattern,
      matchMode,
      body,
      enabled: true,
      group: '',
      cooldownMs: 0,
      gag: false,
      highlight: null,
      createdAt: '',
      updatedAt: '',
    };
    try {
      const { matches } = matchTriggers(testInput, testInput, [tempTrigger]);
      if (matches.length === 0) return { matched: false, text: 'No match' };
      const commands = expandTriggerBody(body, matches[0], activeCharacter, commandSeparator);
      const text = formatCommandPreview(commands).join('\n');
      return { matched: true, text: text || '(no commands)' };
    } catch {
      return { matched: false, text: '[error]' };
    }
  }, [testInput, pattern, matchMode, body, activeCharacter, commandSeparator]);

  // A character trigger can only be saved with a character logged in
  const canSave = pattern.trim().length > 0 && (scope !== 'character' || !!activeCharacter);

  const handleFieldKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && canSave) {
      e.preventDefault();
      onSave(
        {
          name: name.trim() || undefined,
          pattern: pattern.trim(),
          matchMode,
          body,
          group: group.trim() || 'General',
          cooldownMs,
          gag,
          highlight,
          replacement: replacement.trim() || null,
          soundName,
          bodyMode,
          ...(multiLine ? { multiLine: true, endPattern: endPattern.trim() } : {}),
          // undefined, not false, so unticking clears the flag without writing it to disk
          temporary: temporary || undefined,
        },
        scope,
        trigger?.id
      );
    }
  };

  return (
    <div className="border border-[#ff79c6]/30 rounded-lg mx-2 my-2 bg-bg-secondary overflow-hidden flex flex-col min-h-0">
      {/* Editor header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border-subtle shrink-0">
        <span className="text-[11px] font-semibold text-text-heading">
          {trigger ? 'Edit Trigger' : 'New Trigger'}
        </span>
        <div className="flex gap-1">
          <MudButton variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </MudButton>
          <MudButton
            accent="pink"
            size="sm"
            onClick={() => {
              if (canSave)
                onSave(
                  {
                    name: name.trim() || undefined,
                    pattern: pattern.trim(),
                    matchMode,
                    body,
                    group: group.trim() || 'General',
                    cooldownMs,
                    gag,
                    highlight,
                    replacement: replacement.trim() || null,
                    soundName,
                    bodyMode,
                    ...(multiLine ? { multiLine: true, endPattern: endPattern.trim() } : {}),
                    temporary: temporary || undefined,
                  },
                  scope,
                  trigger?.id
                );
            }}
            disabled={!canSave}
          >
            Save
          </MudButton>
        </div>
      </div>

      <div className="overflow-y-auto min-h-0">
        <div className="p-3 flex flex-col gap-2.5">
          {/* Name (optional) */}
          <div>
            <label className="text-[10px] text-text-dim mb-0.5 block">Name</label>
            <MudInput
              accent="pink"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={handleFieldKeyDown}
              placeholder="Optional label"
              className="w-full"
            />
          </div>

          {/* Pattern + Match mode */}
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-[10px] text-text-dim mb-0.5 block">Pattern</label>
              <MudInput
                ref={patternRef}
                accent="pink"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                onKeyDown={handleFieldKeyDown}
                placeholder="e.g., You are hungry"
                className="w-full"
              />
            </div>
            <div className="w-[100px]">
              <label className="text-[10px] text-text-dim mb-0.5 block">Match</label>
              <select
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value as TriggerMatchMode)}
                className="w-full text-[11px] px-1.5 py-1 rounded border border-border-dim bg-bg-input text-text-primary focus:outline-none focus:border-[#ff79c6]/40 transition-colors duration-150 cursor-pointer"
              >
                {(['substring', 'exact', 'regex'] as const).map((m) => (
                  <option key={m} value={m}>
                    {MATCH_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Multi-line toggle + end pattern */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMultiLine(!multiLine)}
              title={
                multiLine
                  ? 'Multi-line ON — buffers lines between start and end patterns'
                  : 'Multi-line OFF — matches single lines only'
              }
              className={`text-[9px] font-mono px-2 py-1 rounded border cursor-pointer transition-colors duration-150 ${
                multiLine
                  ? 'text-[#bd93f9] border-[#bd93f9]/40 bg-[#bd93f9]/10'
                  : 'text-text-dim border-border-dim bg-transparent hover:text-text-label'
              }`}
            >
              Multi-line
            </button>
            {multiLine && (
              <div className="flex-1">
                <MudInput
                  accent="pink"
                  value={endPattern}
                  onChange={(e) => setEndPattern(e.target.value)}
                  onKeyDown={handleFieldKeyDown}
                  placeholder="End pattern regex, e.g. '$"
                  className="w-full"
                />
              </div>
            )}
          </div>

          {multiLine && (
            <div className="text-[9px] text-text-dim bg-bg-primary rounded border border-border-dim px-2 py-1.5 leading-relaxed">
              <span className="text-[#bd93f9]">Multi-line mode:</span> Pattern above is the{' '}
              <strong>start</strong> pattern. Lines are buffered until the{' '}
              <strong>end pattern</strong> (regex) matches. The joined text is then matched against
              the start pattern for captures ($0, $1, etc.). With gag on, every line from start to
              end is hidden. Max 20 lines.
            </div>
          )}

          {/* Body */}
          <div>
            <div className="flex items-center gap-1 mb-0.5">
              <label className="text-[10px] text-text-dim">Response body</label>
              <div className="flex gap-0.5 ml-1">
                <button
                  type="button"
                  onClick={() => setBodyMode('text')}
                  className={`text-[9px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 ${
                    bodyMode === 'text'
                      ? 'text-[#ff79c6] border-[#ff79c6]/40 bg-[#ff79c6]/10'
                      : 'text-text-dim border-border-dim bg-transparent hover:text-text-secondary'
                  }`}
                >
                  Text
                </button>
                <button
                  type="button"
                  onClick={() => setBodyMode('script')}
                  className={`text-[9px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 ${
                    bodyMode === 'script'
                      ? 'text-[#8be9fd] border-[#8be9fd]/40 bg-[#8be9fd]/10'
                      : 'text-text-dim border-border-dim bg-transparent hover:text-text-secondary'
                  }`}
                >
                  Script
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowHelp((v) => !v)}
                className="flex items-center gap-0.5 text-[9px] text-[#ff79c6]/70 hover:text-[#ff79c6] cursor-pointer transition-colors duration-150 ml-auto"
              >
                {showHelp ? 'hide help' : 'syntax help'}
                {showHelp ? <ChevronUpIcon size={7} /> : <ChevronDownIcon size={7} />}
              </button>
            </div>
            {showHelp && (bodyMode === 'script' ? <ScriptSyntaxHelp /> : <BodySyntaxHelp />)}
            {bodyMode === 'script' ? (
              <div style={{ height: 150 }}>
                <ScriptEditor
                  value={body}
                  onChange={setBody}
                  placeholder="// JavaScript — use await for async calls\nawait send('cast heal');\necho('Healing triggered by: ' + $0);"
                />
              </div>
            ) : (
              <MudTextarea
                accent="pink"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="/echo [ALERT] $line"
                rows={5}
                className="w-full"
              />
            )}
          </div>

          {/* Group + Scope row */}
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-[10px] text-text-dim mb-0.5 block">Group</label>
              <MudInput
                accent="pink"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                onKeyDown={handleFieldKeyDown}
                placeholder="General"
                className="w-full"
              />
            </div>
            <div className="w-[110px]">
              <label className="text-[10px] text-text-dim mb-0.5 block">Scope</label>
              <div className="flex gap-0.5">
                <button
                  onClick={() => setScope('global')}
                  className={`flex-1 text-[10px] py-1 rounded-l border cursor-pointer transition-colors duration-150 ${
                    scope === 'global'
                      ? 'border-[#ff79c6]/40 text-[#ff79c6] bg-[#ff79c6]/10'
                      : 'border-border-dim text-text-dim hover:text-text-label'
                  }`}
                >
                  Global
                </button>
                <button
                  onClick={() => setScope('character')}
                  disabled={!activeCharacter}
                  title={activeCharacter ? undefined : 'Log in to a character first'}
                  className={`flex-1 text-[10px] py-1 rounded-r border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150 ${
                    scope === 'character'
                      ? 'border-[#ff79c6]/40 text-[#ff79c6] bg-[#ff79c6]/10'
                      : 'border-border-dim text-text-dim hover:text-text-label'
                  }`}
                >
                  Char
                </button>
              </div>
            </div>
          </div>

          {/* Options row: cooldown, gag, highlight, sound */}
          <div className="flex gap-2 flex-wrap">
            <div className="w-[80px]">
              <label className="text-[10px] text-text-dim mb-0.5 block">Cooldown</label>
              <div className="flex items-center gap-1">
                <MudNumberInput
                  accent="pink"
                  min={0}
                  step={100}
                  value={cooldownMs}
                  onChange={setCooldownMs}
                  onKeyDown={handleFieldKeyDown}
                  className="w-full"
                />
                <span className="text-[9px] text-text-dim shrink-0">ms</span>
              </div>
            </div>
            <div className="flex items-end gap-2 flex-1">
              <button
                onClick={() => setGag(!gag)}
                title={gag ? 'Gag ON — line will be suppressed' : 'Gag OFF — line shown normally'}
                className={`text-[9px] font-mono px-2 py-1 rounded border cursor-pointer transition-colors duration-150 ${
                  gag
                    ? 'text-[#f59e0b] border-[#f59e0b]/40 bg-[#f59e0b]/10'
                    : 'text-text-dim border-border-dim bg-transparent hover:text-text-label'
                }`}
              >
                Gag
              </button>
              <div>
                <label className="text-[10px] text-text-dim mb-0.5 block">Sound</label>
                <div className="flex items-stretch gap-1">
                  <select
                    value={soundName ?? ''}
                    onChange={(e) => setSoundName(e.target.value || null)}
                    title="Sound to play when trigger fires"
                    className={`text-[9px] font-mono px-2 py-1 rounded border cursor-pointer transition-colors duration-150 bg-transparent ${
                      soundName
                        ? 'text-[#8be9fd] border-[#8be9fd]/40 bg-[#8be9fd]/10'
                        : 'text-text-dim border-border-dim'
                    }`}
                  >
                    <option value="">None</option>
                    {soundNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <MudButton
                    type="button"
                    accent="cyan"
                    size="sm"
                    onClick={() => soundName && onTestSound(soundName)}
                    disabled={!soundName}
                    title={soundName ? `Play ${soundName}` : 'Pick a sound to test it'}
                    className="flex items-center gap-1"
                  >
                    <PlayIcon size={8} />
                    Test
                  </MudButton>
                </div>
              </div>
            </div>
          </div>

          {/* Highlight color */}
          <div>
            <label className="text-[10px] text-text-dim mb-0.5 block">Highlight</label>
            <div className="flex items-center gap-1 flex-wrap">
              <button
                onClick={() => {
                  setHighlight(null);
                  setCustomMode(false);
                }}
                className={`text-[9px] font-mono px-2 py-0.5 rounded border cursor-pointer transition-colors duration-150 ${
                  highlight === null
                    ? 'text-text-label border-[#ff79c6]/40 bg-[#ff79c6]/10'
                    : 'text-text-dim border-border-dim bg-transparent hover:text-text-label'
                }`}
              >
                None
              </button>
              {HIGHLIGHT_PRESETS.map((preset) => (
                <button
                  key={preset.code}
                  onClick={() => {
                    setHighlight(preset.code);
                    setCustomMode(false);
                  }}
                  className={`text-[9px] font-mono px-2 py-0.5 rounded border cursor-pointer transition-colors duration-150 ${
                    !customMode && highlight === preset.code
                      ? 'border-[#ff79c6]/40 bg-[#ff79c6]/10'
                      : 'border-border-dim bg-transparent hover:text-text-label'
                  }`}
                  style={{ color: preset.hex }}
                >
                  {preset.label}
                </button>
              ))}
              <button
                onClick={() => {
                  setCustomMode(true);
                  // Pre-fill from current preset if active
                  if (highlight && PRESET_CODES.has(highlight)) {
                    const preset = HIGHLIGHT_PRESETS.find((p) => p.code === highlight);
                    if (preset) {
                      setCustomFg(preset.hex);
                      setCustomFgEnabled(true);
                    }
                  }
                  // Apply current custom state
                  const code = hexToAnsi(
                    customFgEnabled ? customFg : null,
                    customBgEnabled ? customBg : null
                  );
                  setHighlight(code);
                }}
                className={`text-[9px] font-mono px-2 py-0.5 rounded border cursor-pointer transition-colors duration-150 ${
                  customMode
                    ? 'text-[#ff79c6] border-[#ff79c6]/40 bg-[#ff79c6]/10'
                    : 'text-text-dim border-border-dim bg-transparent hover:text-text-label'
                }`}
              >
                Custom
              </button>
            </div>

            {/* Custom fg/bg color pickers */}
            {customMode && (
              <div className="mt-2 flex flex-col gap-2">
                <div className="flex gap-3">
                  {/* Foreground */}
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        const next = !customFgEnabled;
                        setCustomFgEnabled(next);
                        setHighlight(
                          hexToAnsi(next ? customFg : null, customBgEnabled ? customBg : null)
                        );
                      }}
                      className={`text-[8px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 ${
                        customFgEnabled
                          ? 'text-[#ff79c6] border-[#ff79c6]/40 bg-[#ff79c6]/10'
                          : 'text-text-dim border-border-dim'
                      }`}
                    >
                      FG
                    </button>
                    <input
                      type="color"
                      value={customFg}
                      onChange={(e) => {
                        setCustomFg(e.target.value);
                        if (customFgEnabled)
                          setHighlight(
                            hexToAnsi(e.target.value, customBgEnabled ? customBg : null)
                          );
                      }}
                      className="w-5 h-5 rounded border border-border-dim cursor-pointer bg-transparent p-0"
                      style={{ opacity: customFgEnabled ? 1 : 0.3 }}
                    />
                    <span
                      className="text-[9px] font-mono text-text-dim"
                      style={{ opacity: customFgEnabled ? 1 : 0.4 }}
                    >
                      {customFg}
                    </span>
                  </div>
                  {/* Background */}
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        const next = !customBgEnabled;
                        setCustomBgEnabled(next);
                        setHighlight(
                          hexToAnsi(customFgEnabled ? customFg : null, next ? customBg : null)
                        );
                      }}
                      className={`text-[8px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 ${
                        customBgEnabled
                          ? 'text-[#ff79c6] border-[#ff79c6]/40 bg-[#ff79c6]/10'
                          : 'text-text-dim border-border-dim'
                      }`}
                    >
                      BG
                    </button>
                    <input
                      type="color"
                      value={customBg}
                      onChange={(e) => {
                        setCustomBg(e.target.value);
                        if (customBgEnabled)
                          setHighlight(
                            hexToAnsi(customFgEnabled ? customFg : null, e.target.value)
                          );
                      }}
                      className="w-5 h-5 rounded border border-border-dim cursor-pointer bg-transparent p-0"
                      style={{ opacity: customBgEnabled ? 1 : 0.3 }}
                    />
                    <span
                      className="text-[9px] font-mono text-text-dim"
                      style={{ opacity: customBgEnabled ? 1 : 0.4 }}
                    >
                      {customBg}
                    </span>
                  </div>
                </div>
                {/* Preview */}
                {(customFgEnabled || customBgEnabled) && (
                  <div
                    className="px-2 py-1 rounded border border-border-dim text-[10px] font-mono"
                    style={{
                      color: customFgEnabled ? customFg : undefined,
                      backgroundColor: customBgEnabled ? customBg : undefined,
                    }}
                  >
                    The quick brown fox jumps over the lazy dog
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Rewrite (substitute the displayed line) */}
          <div>
            <label className="text-[10px] text-text-dim mb-0.5 block">
              Rewrite line <span className="text-text-dim/60">(optional)</span>
            </label>
            <MudInput
              accent="pink"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={handleFieldKeyDown}
              placeholder="leave blank to show line as-is"
              className="w-full"
            />
            <div className="text-[9px] text-text-dim mt-0.5 leading-snug">
              Replaces the matched line in the terminal. Supports $0, $1–$9, $line, $me. Combines
              with Highlight; ignored if Gag is on.
            </div>
          </div>

          <TemporaryCheckbox checked={temporary} onChange={setTemporary} accent={TRIGGER_ACCENT} />

          {/* Live preview (text mode only — can't safely preview scripts) */}
          {bodyMode !== 'script' && (
            <div className="border-t border-[#444] pt-2">
              <label className="text-[10px] text-text-dim mb-0.5 block">Test line</label>
              <MudInput
                accent="pink"
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                placeholder={
                  pattern
                    ? `e.g., ${pattern.includes('(') ? 'A sample MUD output line' : pattern}`
                    : 'paste a MUD output line...'
                }
                className="w-full"
              />
              {preview && (
                <div className="mt-1 px-2 py-1 rounded bg-bg-primary border border-border-dim">
                  <pre
                    className={`text-[10px] font-mono whitespace-pre-wrap ${preview.matched ? 'text-green' : 'text-text-dim'}`}
                  >
                    {preview.text}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// --- Main Panel ---

export function TriggerPanel({ onClose, onTestSound }: TriggerPanelProps) {
  const {
    characterTriggers,
    globalTriggers,
    createTrigger,
    updateTrigger,
    deleteTrigger,
    setGroupEnabled,
    triggerPrefill,
    setTriggerPrefill,
  } = useTriggerContext();
  const { activeCharacter } = useSkillTrackerContext();
  const { gagGroups, updateGagGroups, gaggedNpcs, updateGaggedNpcs, panelFontSize } =
    useAppSettingsContext();

  const [scope, setScope] = useState<TriggerScope>('global');
  const [gagsExpanded, setGagsExpanded] = useState(false);
  const [expandedGagGroup, setExpandedGagGroup] = useState<GagGroupId | null>(null);
  const [npcGagInput, setNpcGagInput] = useState('');
  const [npcPatternsExpanded, setNpcPatternsExpanded] = useState(false);

  const addNpcGag = useCallback(() => {
    const name = npcGagInput.trim();
    if (name && !gaggedNpcs.some((n) => n.toLowerCase() === name.toLowerCase())) {
      updateGaggedNpcs([...gaggedNpcs, name]);
    }
    setNpcGagInput('');
  }, [npcGagInput, gaggedNpcs, updateGaggedNpcs]);
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [editingId, setEditingId] = useState<TriggerId | null>(null);
  const [creating, setCreating] = useState(false);
  const { collapsedTriggerGroups, updateCollapsedTriggerGroups } = useAppSettingsContext();
  const collapsedGroups = useMemo(() => new Set(collapsedTriggerGroups), [collapsedTriggerGroups]);

  // Open editor when prefill arrives from context menu
  useEffect(() => {
    if (triggerPrefill) {
      setCreating(true);
      setEditingId(null);
    }
  }, [triggerPrefill]);

  const triggers = scope === 'character' ? characterTriggers : globalTriggers;
  const triggerList = useMemo(() => Object.values(triggers), [triggers]);

  const { groups, grouped: groupedTriggers } = useFilteredGroups(
    triggerList,
    groupFilter,
    searchText
  );

  const editingTrigger = editingId ? (triggers[editingId] ?? null) : null;

  const handleSave = useCallback(
    (
      data: {
        name?: string;
        pattern: string;
        matchMode: TriggerMatchMode;
        body: string;
        group: string;
        cooldownMs: number;
        gag: boolean;
        highlight: string | null;
        soundName?: string | null;
        bodyMode?: BodyMode;
        multiLine?: boolean;
        endPattern?: string;
        temporary?: boolean;
      },
      saveScope: TriggerScope,
      existingId?: TriggerId
    ) => {
      if (existingId) {
        // If scope changed, delete from old scope and create in new scope
        if (saveScope !== scope) {
          deleteTrigger(existingId, scope);
          createTrigger(data, saveScope);
        } else {
          updateTrigger(existingId, data, saveScope);
        }
      } else {
        createTrigger(data, saveScope);
      }
      setEditingId(null);
      setCreating(false);
    },
    [scope, createTrigger, updateTrigger, deleteTrigger]
  );

  const titleText = `Triggers${activeCharacter && scope === 'character' ? ` (${charDisplayName(activeCharacter)})` : scope === 'global' ? ' (Global)' : ''}`;

  return (
    <div className="w-[420px] h-full bg-bg-primary border-l border-border-subtle flex flex-col overflow-hidden">
      <PanelHeader icon={<TriggerIcon size={12} />} title={titleText} onClose={onClose}>
        <button
          onClick={() => {
            setCreating(true);
            setEditingId(null);
          }}
          title="New trigger"
          className="flex items-center gap-1 rounded text-[10px] cursor-pointer px-1.5 py-[2px] border border-border-dim text-text-dim hover:text-[#ff79c6] hover:border-[#ff79c6]/40 transition-colors duration-150"
        >
          <PlusIcon size={9} />
          New Trigger
        </button>
      </PanelHeader>

      {/* Scope toggle */}
      <div className="flex items-center gap-1.5 px-2 py-2 border-b border-border-subtle shrink-0">
        <FilterPill
          label="Global"
          active={scope === 'global'}
          accent="pink"
          onClick={() => {
            setScope('global');
            setGroupFilter(null);
          }}
        />
        <FilterPill
          label="Character"
          active={scope === 'character'}
          accent="pink"
          onClick={() => {
            setScope('character');
            setGroupFilter(null);
          }}
        />
      </div>

      {/* Gag Groups — collapsible section */}
      <div className="border-b border-border-subtle shrink-0">
        <button
          onClick={() => setGagsExpanded((v) => !v)}
          className="flex items-center justify-between w-full px-3 py-1.5 cursor-pointer hover:bg-bg-hover/50 transition-colors duration-100"
        >
          <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-dim">
            Gag Groups
          </span>
          <span className="text-text-dim text-[9px]">
            {gagsExpanded ? <ChevronUpIcon size={9} /> : <ChevronDownIcon size={9} />}
          </span>
        </button>
        {gagsExpanded && (
          <div className="px-3 pb-2 space-y-1">
            {GAG_GROUPS.map((group) => {
              const enabled = gagGroups[group.id];
              const isExpanded = expandedGagGroup === group.id;
              return (
                <div key={group.id}>
                  <div className="flex items-center gap-2">
                    <ToggleSwitch
                      checked={enabled}
                      onChange={() => updateGagGroups({ ...gagGroups, [group.id]: !enabled })}
                      accent="#ff79c6"
                    />
                    <button
                      onClick={() => updateGagGroups({ ...gagGroups, [group.id]: !enabled })}
                      className="text-[11px] text-text-label font-medium w-[60px] shrink-0 text-left cursor-pointer hover:text-[#ff79c6] transition-colors duration-150"
                    >
                      {group.label}
                    </button>
                    <button
                      onClick={() => setExpandedGagGroup(isExpanded ? null : group.id)}
                      className="text-[10px] text-text-dim truncate flex-1 text-left cursor-pointer hover:text-text-label transition-colors duration-150 flex items-center gap-1"
                    >
                      <span className="truncate">{group.description}</span>
                      <span className="text-[9px] font-mono text-text-dim shrink-0">
                        ({group.patterns.length})
                      </span>
                      <span
                        className="shrink-0 transition-transform duration-200"
                        style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                      >
                        <ChevronDownIcon size={7} />
                      </span>
                    </button>
                  </div>
                  <div
                    className="grid transition-[grid-template-rows] duration-200 ease-in-out"
                    style={{ gridTemplateRows: isExpanded ? '1fr' : '0fr' }}
                  >
                    <div className="overflow-hidden">
                      <div className="mt-1 mb-1.5 max-h-[160px] overflow-y-auto rounded border border-border-dim bg-bg-input px-2 py-1.5">
                        {group.patterns.map((re, i) => (
                          <div
                            key={i}
                            className="text-[10px] font-mono text-text-dim leading-relaxed truncate"
                            title={re.source}
                          >
                            {re.source}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* NPC Gag */}
            <div className="mt-2 pt-2 border-t border-border-dim">
              <div className="text-[10px] font-semibold text-text-label mb-1">NPC Gag</div>
              <div className="text-[9px] text-text-dim mb-1.5 leading-snug">
                Gag all speech and emotes from specific NPCs in the terminal and chat panel.
              </div>
              <button
                onClick={() => setNpcPatternsExpanded((v) => !v)}
                className="text-[9px] text-text-dim mb-1.5 flex items-center gap-1 cursor-pointer hover:text-text-label transition-colors duration-150"
              >
                <span>Matched patterns ({NPC_GAG_DISPLAY_PATTERNS.length})</span>
                <span
                  className="transition-transform duration-200"
                  style={{ transform: npcPatternsExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                >
                  <ChevronDownIcon size={7} />
                </span>
              </button>
              <div
                className="grid transition-[grid-template-rows] duration-200 ease-in-out"
                style={{ gridTemplateRows: npcPatternsExpanded ? '1fr' : '0fr' }}
              >
                <div className="overflow-hidden">
                  <div className="mb-1.5 px-1.5 py-1 rounded bg-bg-input border border-border-dim break-all leading-relaxed space-y-0.5">
                    {NPC_GAG_DISPLAY_PATTERNS.map((p, i) => (
                      <div key={i} className="text-[9px] font-mono text-text-dim">
                        {p}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 mb-1.5">
                <input
                  type="text"
                  value={npcGagInput}
                  onChange={(e) => setNpcGagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addNpcGag();
                  }}
                  placeholder="NPC name..."
                  className="flex-1 min-w-0 text-[11px] font-mono bg-bg-input border border-border-dim rounded px-1.5 py-0.5 text-text-primary placeholder:text-text-dim outline-none focus:border-pink/50"
                />
                <button
                  onClick={addNpcGag}
                  disabled={!npcGagInput.trim()}
                  className="text-[10px] font-mono px-2 py-0.5 rounded border border-pink/40 text-pink cursor-pointer hover:bg-pink/10 transition-colors disabled:opacity-30 disabled:cursor-default"
                >
                  Add
                </button>
              </div>
              {gaggedNpcs.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {gaggedNpcs.map((name) => (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1 text-[10px] font-mono bg-pink/10 border border-pink/30 text-pink rounded px-1.5 py-0.5"
                    >
                      {name}
                      <button
                        onClick={() => updateGaggedNpcs(gaggedNpcs.filter((n) => n !== name))}
                        className="text-pink/60 hover:text-pink cursor-pointer leading-none"
                        title={`Remove ${name}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Group filter pills */}
      {groups.length > 1 && (
        <div className="flex items-center gap-1 px-2 py-2 border-b border-border-subtle flex-wrap shrink-0">
          <FilterPill
            label="All"
            active={groupFilter === null}
            accent="pink"
            onClick={() => setGroupFilter(null)}
          />
          {groups.map((g) => (
            <FilterPill
              key={g}
              label={g}
              active={groupFilter === g}
              accent="pink"
              onClick={() => setGroupFilter(groupFilter === g ? null : g)}
            />
          ))}
        </div>
      )}

      {/* Search */}
      <div className="px-2 py-1.5 border-b border-border-subtle shrink-0">
        <div className="relative">
          <MudInput
            accent="pink"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter triggers..."
            className="w-full"
          />
          {searchText && (
            <button
              onClick={() => setSearchText('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-text-dim hover:text-text-label text-[11px] cursor-pointer"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Editor (inline) */}
      {(creating || editingTrigger) && (
        <TriggerEditor
          key={triggerPrefill ? `prefill-${triggerPrefill.pattern}` : (editingId ?? 'new')}
          trigger={editingTrigger}
          prefill={creating ? triggerPrefill : null}
          scope={scope}
          activeCharacter={activeCharacter}
          onSave={(...args) => {
            handleSave(...args);
            setTriggerPrefill(null);
          }}
          onCancel={() => {
            setCreating(false);
            setEditingId(null);
            setTriggerPrefill(null);
          }}
          onTestSound={onTestSound}
        />
      )}

      {/* Trigger list */}
      <div
        className="panel-content flex-1 overflow-y-auto px-1 py-2"
        style={{ fontSize: panelFontSize + 'px' }}
      >
        {triggerList.length === 0 && !creating && (
          <div className="px-2 text-xs text-text-dim">
            {scope === 'character' && !activeCharacter
              ? 'Log in to manage character triggers.'
              : 'No triggers yet. Click + to create one.'}
          </div>
        )}

        {groupedTriggers.map(([groupName, groupTriggers]) => {
          const isCollapsed = collapsedGroups.has(groupName);
          const showHeader = groupFilter === null && groups.length > 1;
          const allEnabled = groupTriggers.every((t) => t.enabled);
          return (
            <div key={groupName} className="mb-3">
              {showHeader && (
                <div className="group/hdr flex items-center gap-1 mb-1 px-2">
                  <button
                    onClick={() => {
                      const next = new Set(collapsedGroups);
                      if (next.has(groupName)) next.delete(groupName);
                      else next.add(groupName);
                      updateCollapsedTriggerGroups([...next]);
                    }}
                    className="flex items-center gap-1 flex-1 min-w-0 text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555] cursor-pointer hover:text-text-label transition-colors duration-150"
                  >
                    <span
                      className="shrink-0 transition-transform duration-200"
                      style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
                    >
                      <ChevronDownIcon size={8} />
                    </span>
                    <span className="truncate">{groupName}</span>
                    {isCollapsed && (
                      <span className="text-[9px] font-normal normal-case tracking-normal text-text-dim ml-1 shrink-0">
                        ({groupTriggers.length})
                      </span>
                    )}
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setGroupEnabled(groupName, !allEnabled, scope);
                    }}
                    title={
                      allEnabled ? `Disable all in "${groupName}"` : `Enable all in "${groupName}"`
                    }
                    className={`text-[8px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 shrink-0 ${
                      allEnabled
                        ? 'text-green border-green/40 bg-green/10'
                        : 'text-text-dim border-border-dim bg-transparent hover:text-text-label'
                    }`}
                  >
                    {allEnabled ? 'on' : 'off'}
                  </button>
                </div>
              )}
              {(!showHeader || !isCollapsed) &&
                groupTriggers.map((trigger) => (
                  <TriggerRow
                    key={trigger.id}
                    trigger={trigger}
                    scope={scope}
                    onEdit={(id) => {
                      setEditingId(editingId === id ? null : id);
                      setCreating(false);
                    }}
                  />
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
