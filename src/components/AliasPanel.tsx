import { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { useAliasContext } from '../contexts/AliasContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { expandInput } from '../lib/aliasEngine';
import { formatCommandPreview } from '../lib/commandUtils';
import { useFilteredGroups } from '../lib/useFilteredGroups';
import { charDisplayName } from '../lib/panelUtils';
import type { Alias, AliasBodyMode, AliasId, AliasMatchMode, AliasScope } from '../types/alias';
import { PlusIcon, ChevronDownIcon, ChevronUpIcon, AliasIcon } from './icons';
import { PanelHeader } from './PanelHeader';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { FilterPill } from './FilterPill';
import { MudInput, MudTextarea, MudButton } from './shared';
import { ScriptEditor } from './ScriptEditor';
import { TemporaryBadge, TemporaryCheckbox } from './TemporaryControls';
import { SyntaxHelpTable, SCRIPT_API_HELP_ROWS, SCRIPT_ACCENT } from './SyntaxHelpTable';
import type { HelpRow } from './SyntaxHelpTable';

interface AliasPanelProps {
  onClose: () => void;
}

const MATCH_MODE_LABELS: Record<AliasMatchMode, string> = {
  exact: 'Exact',
  prefix: 'Prefix',
  regex: 'Regex',
};

// --- Alias Row ---

function AliasRow({
  alias,
  scope,
  onEdit,
}: {
  alias: Alias;
  scope: AliasScope;
  onEdit: (id: AliasId) => void;
}) {
  const { toggleAlias, deleteAlias } = useAliasContext();

  return (
    <div
      className="group flex items-center gap-1.5 px-2 py-1.5 hover:bg-bg-secondary rounded transition-[background] duration-150 cursor-pointer"
      onClick={() => onEdit(alias.id)}
    >
      <ConfirmDeleteButton onDelete={() => deleteAlias(alias.id, scope)} />
      <span
        className={`text-[11px] font-mono flex-1 truncate ${
          alias.name
            ? 'text-text-primary'
            : alias.matchMode === 'exact'
              ? 'text-[#a78bfa]'
              : alias.matchMode === 'prefix'
                ? 'text-[#f59e0b]'
                : 'text-[#22d3ee]'
        }`}
        title={
          alias.name
            ? `${alias.name}\nPattern: ${alias.pattern}\n${alias.matchMode} match`
            : `${alias.pattern}\n${alias.matchMode} match`
        }
      >
        {alias.name || alias.pattern}
      </span>
      {alias.temporary && <TemporaryBadge />}
      {alias.bodyMode === 'script' && (
        <span
          title="JavaScript script mode"
          className="text-[8px] font-mono px-1 py-px rounded border border-[#8be9fd]/40 text-[#8be9fd] bg-[#8be9fd]/10 shrink-0"
        >
          JS
        </span>
      )}
      <button
        onClick={(e) => {
          e.stopPropagation();
          toggleAlias(alias.id, scope);
        }}
        title={alias.enabled ? 'Disable alias' : 'Enable alias'}
        className={`text-[9px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 shrink-0 ${
          alias.enabled
            ? 'text-green border-green/40 bg-green/10'
            : 'text-text-dim border-border-dim bg-transparent'
        }`}
      >
        {alias.enabled ? 'on' : 'off'}
      </button>
    </div>
  );
}

// --- Syntax Help ---

const ALIAS_ACCENT = '#a78bfa';

const ALIAS_HELP_ROWS: HelpRow[] = [
  {
    token: '$1 $2 .. $9',
    desc: 'Positional arguments (space-separated)',
    example: 'aa goblin  \u2192  $1 = goblin',
  },
  { token: '$*', desc: 'All arguments after the trigger' },
  { token: '$-', desc: 'All arguments except the last' },
  { token: '$!', desc: 'The last argument only' },
  {
    token: '$opposite1..9',
    desc: 'Opposite direction of $N arg',
    example: 'door n  \u2192  $opposite1 = s',
  },
  { token: '$me', desc: 'Your active character name (lowercase)' },
  { token: '$Me', desc: 'Your active character name (Capitalized)' },
  {
    token: '$varName',
    desc: 'User-defined variable (set via /var)',
    example: '/var target goblin  \u2192  $target = goblin',
  },
  {
    token: ';; (default)',
    desc: 'Command separator \u2014 sends multiple commands (configurable in Settings)',
    example: 'kill $1;;loot corpse',
  },
  { token: '\\;;', desc: 'Literal separator (escaped with \\)' },
  {
    token: '/delay <ms>',
    desc: 'Pause between commands (milliseconds)',
    example: 'cast shield;;/delay 1500;;cast armor',
  },
  {
    token: '/echo <text>',
    desc: 'Print text locally (not sent to MUD)',
    example: '/echo --- Starting combo ---',
  },
  {
    token: '/spam <N> <cmd>',
    desc: 'Repeat a command N times (max 1000)',
    example: '/spam 5 cast heal',
  },
  { token: '/var <name> <val>', desc: 'Set a variable', example: '/var foe $1  →  $foe = goblin' },
  {
    token: '/convert <amt>',
    desc: 'Convert currency and display locally',
    example: '/convert 3ri 5dn',
  },
];

const ALIAS_HELP_FOOTER = (
  <>
    <span className="text-text-label">Match modes:</span>{' '}
    <span className="font-mono" style={{ color: ALIAS_ACCENT }}>
      Exact
    </span>{' '}
    = trigger only, no arguments.{' '}
    <span className="font-mono" style={{ color: ALIAS_ACCENT }}>
      Prefix
    </span>{' '}
    = trigger + arguments ($1, $2, etc.).{' '}
    <span className="font-mono" style={{ color: ALIAS_ACCENT }}>
      Regex
    </span>{' '}
    = pattern match, capture groups become $1, $2.
  </>
);

function BodySyntaxHelp() {
  return (
    <SyntaxHelpTable rows={ALIAS_HELP_ROWS} accentColor={ALIAS_ACCENT} footer={ALIAS_HELP_FOOTER} />
  );
}

const ALIAS_SCRIPT_HELP_ROWS: HelpRow[] = [
  ...SCRIPT_API_HELP_ROWS,
  { token: '$1 .. $9', desc: 'Positional arguments' },
  { token: 'args', desc: 'Full argument string (like $* in text mode)' },
  { token: 'argList', desc: 'Arguments as an array' },
  { token: '$me / $Me', desc: 'Character name (lower / Capitalized)' },
];

function ScriptSyntaxHelp() {
  return (
    <SyntaxHelpTable
      rows={ALIAS_SCRIPT_HELP_ROWS}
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

// --- Alias Editor ---

function AliasEditor({
  alias,
  scope: initialScope,
  activeCharacter,
  onSave,
  onCancel,
}: {
  alias: Alias | null; // null = creating new
  scope: AliasScope;
  activeCharacter: string | null;
  onSave: (
    data: {
      name?: string;
      pattern: string;
      matchMode: AliasMatchMode;
      body: string;
      group: string;
      bodyMode?: AliasBodyMode;
      temporary?: boolean;
    },
    scope: AliasScope,
    existingId?: AliasId
  ) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(alias?.name ?? '');
  const [pattern, setPattern] = useState(alias?.pattern ?? '');
  const [matchMode, setMatchMode] = useState<AliasMatchMode>(alias?.matchMode ?? 'prefix');
  const [body, setBody] = useState(alias?.body ?? '');
  const [group, setGroup] = useState(alias?.group ?? '');
  const [scope, setScope] = useState<AliasScope>(initialScope);
  const [bodyMode, setBodyMode] = useState<AliasBodyMode>(alias?.bodyMode ?? 'text');
  const [temporary, setTemporary] = useState(alias?.temporary ?? false);
  const [testInput, setTestInput] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const patternRef = useRef<HTMLInputElement>(null);
  const { commandSeparator } = useAppSettingsContext();

  useEffect(() => {
    patternRef.current?.focus();
  }, []);

  // Live expansion preview
  const preview = useMemo(() => {
    if (!testInput.trim()) return null;
    // Build a temp alias for preview
    const tempAlias: Alias = {
      id: 'preview',
      pattern,
      matchMode,
      body,
      enabled: true,
      group: '',
      createdAt: '',
      updatedAt: '',
    };
    try {
      const opts = { activeCharacter, separator: commandSeparator };
      const result = expandInput(testInput, [tempAlias], opts);
      const expand = (input: string) => expandInput(input, [tempAlias], opts).commands;
      return formatCommandPreview(result.commands, expand).join('\n');
    } catch {
      return '[expansion error]';
    }
  }, [testInput, pattern, matchMode, body, activeCharacter, commandSeparator]);

  // A character alias can only be saved with a character logged in
  const canSave =
    pattern.trim().length > 0 &&
    body.trim().length > 0 &&
    (scope !== 'character' || !!activeCharacter);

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
          bodyMode,
          // undefined, not false, so unticking clears the flag without writing it to disk
          temporary: temporary || undefined,
        },
        scope,
        alias?.id
      );
    }
  };

  return (
    <div className="border border-[#a78bfa]/30 rounded-lg mx-2 my-2 bg-bg-secondary overflow-hidden flex flex-col min-h-0">
      {/* Editor header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border-subtle shrink-0">
        <span className="text-[11px] font-semibold text-text-heading">
          {alias ? 'Edit Alias' : 'New Alias'}
        </span>
        <div className="flex gap-1">
          <MudButton variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </MudButton>
          <MudButton
            accent="purple"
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
                    bodyMode,
                    temporary: temporary || undefined,
                  },
                  scope,
                  alias?.id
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
          {/* Name */}
          <div>
            <label className="text-[10px] text-text-dim mb-0.5 block">Name (optional)</label>
            <MudInput
              accent="purple"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={handleFieldKeyDown}
              placeholder="e.g., e (auto-door)"
              className="w-full"
            />
          </div>

          {/* Pattern + Match mode */}
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-[10px] text-text-dim mb-0.5 block">Pattern</label>
              <MudInput
                ref={patternRef}
                accent="purple"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                onKeyDown={handleFieldKeyDown}
                placeholder="e.g., aa"
                className="w-full"
              />
            </div>
            <div className="w-[90px]">
              <label className="text-[10px] text-text-dim mb-0.5 block">Match</label>
              <select
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value as AliasMatchMode)}
                className="w-full text-[11px] px-1.5 py-1 rounded border border-border-dim bg-bg-input text-text-primary focus:outline-none focus:border-[#a78bfa]/40 transition-colors duration-150 cursor-pointer"
              >
                {(['exact', 'prefix', 'regex'] as const).map((m) => (
                  <option key={m} value={m}>
                    {MATCH_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Body */}
          <div>
            <div className="flex items-center gap-1 mb-0.5">
              <label className="text-[10px] text-text-dim">Body</label>
              <div className="flex gap-0.5 ml-1">
                <button
                  type="button"
                  onClick={() => setBodyMode('text')}
                  className={`text-[9px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 ${
                    bodyMode === 'text'
                      ? 'text-[#a78bfa] border-[#a78bfa]/40 bg-[#a78bfa]/10'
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
                className="flex items-center gap-0.5 text-[9px] text-[#a78bfa]/70 hover:text-[#a78bfa] cursor-pointer transition-colors duration-150 ml-auto"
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
                  placeholder={`// JavaScript — use await for async calls\nif ($1 === 'start') {\n  await send('cast shield');\n} else {\n  echo('Usage: ${pattern} start|stop');\n}`}
                />
              </div>
            ) : (
              <MudTextarea
                accent="purple"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="attack $1;kill $1"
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
                accent="purple"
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
                      ? 'border-[#a78bfa]/40 text-[#a78bfa] bg-[#a78bfa]/10'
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
                      ? 'border-[#a78bfa]/40 text-[#a78bfa] bg-[#a78bfa]/10'
                      : 'border-border-dim text-text-dim hover:text-text-label'
                  }`}
                >
                  Char
                </button>
              </div>
            </div>
          </div>

          <TemporaryCheckbox checked={temporary} onChange={setTemporary} accent={ALIAS_ACCENT} />

          {/* Live preview (text mode only — can't safely preview scripts) */}
          {bodyMode !== 'script' && (
            <div className="border-t border-[#444] pt-2">
              <label className="text-[10px] text-text-dim mb-0.5 block">Test expansion</label>
              <MudInput
                accent="purple"
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                placeholder={
                  pattern
                    ? matchMode === 'exact'
                      ? pattern
                      : `${pattern} goblin`
                    : 'type a test command...'
                }
                className="w-full"
              />
              {preview && (
                <div className="mt-1 px-2 py-1 rounded bg-bg-primary border border-border-dim">
                  <pre className="text-[10px] font-mono text-green whitespace-pre-wrap">
                    {preview}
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

export function AliasPanel({ onClose }: AliasPanelProps) {
  const {
    characterAliases,
    globalAliases,
    enableSpeedwalk,
    setEnableSpeedwalk,
    createAlias,
    updateAlias,
    deleteAlias,
    setGroupEnabled,
  } = useAliasContext();
  const { activeCharacter } = useSkillTrackerContext();

  const [scope, setScope] = useState<AliasScope>('global');
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [editingId, setEditingId] = useState<AliasId | null>(null);
  const [creating, setCreating] = useState(false);
  const { collapsedAliasGroups, updateCollapsedAliasGroups, panelFontSize } =
    useAppSettingsContext();
  const collapsedGroups = useMemo(() => new Set(collapsedAliasGroups), [collapsedAliasGroups]);

  const aliases = scope === 'character' ? characterAliases : globalAliases;
  const aliasList = useMemo(() => Object.values(aliases), [aliases]);

  const { groups, grouped: groupedAliases } = useFilteredGroups(aliasList, groupFilter, searchText);

  const editingAlias = editingId ? (aliases[editingId] ?? null) : null;

  const handleSave = useCallback(
    (
      data: {
        name?: string;
        pattern: string;
        matchMode: AliasMatchMode;
        body: string;
        group: string;
        bodyMode?: AliasBodyMode;
        temporary?: boolean;
      },
      saveScope: AliasScope,
      existingId?: AliasId
    ) => {
      if (existingId) {
        // If scope changed, delete from old scope and create in new scope
        if (saveScope !== scope) {
          deleteAlias(existingId, scope);
          createAlias(data, saveScope);
        } else {
          updateAlias(existingId, data, saveScope);
        }
      } else {
        createAlias(data, saveScope);
      }
      setEditingId(null);
      setCreating(false);
    },
    [scope, createAlias, updateAlias, deleteAlias]
  );

  const titleText = `Aliases${activeCharacter && scope === 'character' ? ` (${charDisplayName(activeCharacter)})` : scope === 'global' ? ' (Global)' : ''}`;

  return (
    <div className="w-[400px] h-full bg-bg-primary border-l border-border-subtle flex flex-col overflow-hidden">
      <PanelHeader icon={<AliasIcon size={12} />} title={titleText} onClose={onClose}>
        <button
          onClick={() => {
            setCreating(true);
            setEditingId(null);
          }}
          title="New alias"
          className="flex items-center gap-1 rounded text-[10px] cursor-pointer px-1.5 py-[2px] border border-border-dim text-text-dim hover:text-[#a78bfa] hover:border-[#a78bfa]/40 transition-colors duration-150"
        >
          <PlusIcon size={9} />
          New Alias
        </button>
      </PanelHeader>

      {/* Scope toggle + speedwalk */}
      <div className="flex items-center gap-1.5 px-2 py-2 border-b border-border-subtle shrink-0">
        <FilterPill
          label="Global"
          active={scope === 'global'}
          accent="purple"
          onClick={() => {
            setScope('global');
            setGroupFilter(null);
          }}
        />
        <FilterPill
          label="Character"
          active={scope === 'character'}
          accent="purple"
          onClick={() => {
            setScope('character');
            setGroupFilter(null);
          }}
        />
        <div className="flex-1" />
        <button
          onClick={() => setEnableSpeedwalk(!enableSpeedwalk)}
          title={enableSpeedwalk ? 'Speedwalk ON (e.g., 3n2e)' : 'Speedwalk OFF'}
          className={`text-[9px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 ${
            enableSpeedwalk
              ? 'text-green border-green/40 bg-green/10'
              : 'text-text-dim border-border-dim bg-transparent'
          }`}
        >
          SW
        </button>
      </div>

      {/* Group filter pills */}
      {groups.length > 1 && (
        <div className="flex items-center gap-1 px-2 py-2 border-b border-border-subtle flex-wrap shrink-0">
          <FilterPill
            label="All"
            active={groupFilter === null}
            accent="purple"
            onClick={() => setGroupFilter(null)}
          />
          {groups.map((g) => (
            <FilterPill
              key={g}
              label={g}
              active={groupFilter === g}
              accent="purple"
              onClick={() => setGroupFilter(groupFilter === g ? null : g)}
            />
          ))}
        </div>
      )}

      {/* Search */}
      <div className="px-2 py-1.5 border-b border-border-subtle shrink-0">
        <div className="relative">
          <MudInput
            accent="purple"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter aliases..."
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
      {(creating || editingAlias) && (
        <AliasEditor
          // Remount per alias: the editor copies the alias into its own state once,
          // so reusing it for another alias would save the old text over the new one.
          key={editingId ?? 'new'}
          alias={editingAlias}
          scope={scope}
          activeCharacter={activeCharacter}
          onSave={handleSave}
          onCancel={() => {
            setCreating(false);
            setEditingId(null);
          }}
        />
      )}

      {/* Alias list */}
      <div
        className="panel-content flex-1 overflow-y-auto px-1 py-2"
        style={{ fontSize: panelFontSize + 'px' }}
      >
        {aliasList.length === 0 && !creating && (
          <div className="px-2 text-xs text-text-dim">
            {scope === 'character' && !activeCharacter
              ? 'Log in to manage character aliases.'
              : 'No aliases yet. Click + to create one.'}
          </div>
        )}

        {groupedAliases.map(([groupName, groupAliases]) => {
          const isCollapsed = collapsedGroups.has(groupName);
          const showHeader = groupFilter === null && groups.length > 1;
          const allEnabled = groupAliases.every((a) => a.enabled);
          return (
            <div key={groupName} className="mb-3">
              {showHeader && (
                <div className="flex items-center gap-1 mb-1 px-2">
                  <button
                    onClick={() => {
                      const next = new Set(collapsedGroups);
                      if (next.has(groupName)) next.delete(groupName);
                      else next.add(groupName);
                      updateCollapsedAliasGroups([...next]);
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
                        ({groupAliases.length})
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
                groupAliases.map((alias) => (
                  <AliasRow
                    key={alias.id}
                    alias={alias}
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
