/** The Settings panel's front page: its lines, and what each says about how things are set now */

import type { ChatFilters } from '../types/chat';

export const SETTINGS_GROUPS = [
  {
    name: 'Playing',
    pages: [
      ['characters', 'Characters'],
      ['login', 'After login'],
      ['commands', 'Command line'],
      ['itself', 'By itself'],
      ['blocked', 'Being blocked'],
    ],
  },
  {
    name: 'What you see',
    pages: [
      ['look', 'Look'],
      ['text', 'Game text'],
      ['map', 'Map'],
      ['counters', 'Counters'],
    ],
  },
  { name: 'What you hear', pages: [['sounds', 'Sounds and alerts']] },
  {
    name: 'Your files',
    pages: [
      ['logs', 'Session logs'],
      ['keep', 'How much to keep'],
      ['backups', 'Backups'],
      ['folder', 'Where it is kept'],
    ],
  },
  { name: 'Elsewhere', pages: [['phone', 'On your phone']] },
] as const;

export type SettingsPage = (typeof SETTINGS_GROUPS)[number]['pages'][number][0];
export const PAGE_NAMES = Object.fromEntries(
  SETTINGS_GROUPS.flatMap((g) => g.pages.map(([id, name]) => [id, name]))
) as Record<SettingsPage, string>;

/** Pages for what only the desktop app can do */
export const DESKTOP_PAGES: readonly SettingsPage[] = ['logs', 'backups', 'phone'];

export interface SettingsNow {
  autoLoginEnabled: boolean;
  autoLoginCharacters: readonly ({ name: string } | null)[];
  postSyncEnabled: boolean;
  postSyncCommands: string;
  commandSeparator: string;
  commandEchoEnabled: boolean;
  whoAutoRefreshEnabled: boolean;
  whoRefreshMinutes: number;
  alignmentTrackingEnabled: boolean;
  alignmentTrackingMinutes: number;
  equipAutoRefreshEnabled: boolean;
  equipRefreshMinutes: number;
  statsCheckEnabled: boolean;
  statsCheckMinutes: number;
  antiIdleEnabled: boolean;
  antiIdleCommand: string;
  antiIdleMinutes: number;
  actionBlockingEnabled: boolean;
  fontFamily: string;
  fontSize: number;
  panelFontSize: number;
  /** Any color of the game's changed */
  ownColors: boolean;
  antiSpamEnabled: boolean;
  stripPromptsEnabled: boolean;
  boardDatesEnabled: boolean;
  townMapperEnabled: boolean;
  counterHotThreshold: number;
  counterColdThreshold: number;
  soundAlerts: ChatFilters;
  customSounds: readonly unknown[];
  sessionLoggingEnabled: boolean;
  /** Not counted yet: null */
  logs: number | null;
  terminalScrollback: number;
  chatHistorySize: number;
  autoBackupEnabled: boolean;
  /** Null: the usual one */
  dataDir: string | null;
  companionEnabled: boolean;
}

const count = (n: number) => n.toLocaleString('en-US');
const some = (parts: readonly (string | false)[], none: string) =>
  parts.filter(Boolean).join(', ') || none;

export const CHAT_SOUND_ROWS = [
  { type: 'tell', name: 'Tells', chime: 'chime2' },
  { type: 'sz', name: 'Zephyrs (SZ)', chime: 'chime2' },
  { type: 'say', name: 'Says', chime: 'chime1' },
  { type: 'shout', name: 'Shouts and yells', chime: 'chime1' },
  { type: 'ooc', name: 'OOC', chime: 'chime1' },
] as const;

function saySounds(on: ChatFilters, own: number): string {
  const heard = CHAT_SOUND_ROWS.filter((r) => on[r.type]);
  const chat =
    heard.length === CHAT_SOUND_ROWS.length
      ? 'sounds for all chat'
      : heard.length === 0
        ? 'no sounds for chat'
        : `sounds for ${heard.map((r) => (r.type === 'ooc' ? 'OOC' : r.type === 'sz' ? 'SZ' : `${r.type}s`)).join(', ')}`;
  return some([chat, own > 0 && `${own} of your own`], '');
}

/** The folder's name says enough: "C:/Users/x/Dropbox/DM/Dartforge" is "in Dropbox" */
export function sayFolder(dir: string | null): string {
  if (!dir) return 'the usual folder';
  const parts = dir.split(/[\\/]+/).filter(Boolean);
  const cloud = parts.find((p) => /^(dropbox|onedrive|google drive|icloud\w*)\b/i.test(p));
  return cloud ? `in ${cloud}` : (parts[parts.length - 1] ?? dir);
}

export function saySettings(s: SettingsNow): Record<SettingsPage, string> {
  const names = s.autoLoginCharacters.flatMap((c) => (c?.name ? [c.name] : [])).join(', ');
  const after = s.postSyncCommands.split('\n').filter((l) => l.trim()).length;
  return {
    characters: names
      ? `${s.autoLoginEnabled ? 'signs in by itself' : 'you sign in'}: ${names}`
      : 'none yet',
    login:
      s.postSyncEnabled && after > 0
        ? `sends ${after} ${after === 1 ? 'line' : 'lines'}`
        : 'sends nothing',
    commands: `commands apart with ${s.commandSeparator}${s.commandEchoEnabled ? ', shown in the game text' : ''}`,
    itself: some(
      [
        s.whoAutoRefreshEnabled && `who ${s.whoRefreshMinutes} min`,
        s.alignmentTrackingEnabled && `alignment ${s.alignmentTrackingMinutes} min`,
        s.equipAutoRefreshEnabled && `held ${s.equipRefreshMinutes} min`,
        s.statsCheckEnabled && `stats ${s.statsCheckMinutes} min`,
        s.antiIdleEnabled && `${s.antiIdleCommand} ${s.antiIdleMinutes} min`,
      ],
      'nothing'
    ),
    blocked: s.actionBlockingEnabled ? 'commands wait their turn' : 'commands go out at once',
    look: some(
      [`${s.fontFamily} ${s.fontSize}`, `panels ${s.panelFontSize}`, s.ownColors && 'your colors'],
      ''
    ),
    text: some(
      [
        s.antiSpamEnabled && 'spam folded',
        s.stripPromptsEnabled && 'prompts hidden',
        s.boardDatesEnabled && 'real dates',
      ],
      'as the game sends it'
    ),
    map: s.townMapperEnabled ? 'town maps on' : 'only the world map',
    counters: some(
      [
        s.counterHotThreshold > 0 && `hot from ${s.counterHotThreshold}`,
        s.counterColdThreshold > 0 && `cold up to ${s.counterColdThreshold}`,
      ],
      'no hot and cold marks'
    ),
    sounds: saySounds(s.soundAlerts, s.customSounds.length),
    logs: some(
      [s.sessionLoggingEnabled ? 'on' : 'off', s.logs !== null && `${count(s.logs)} kept`],
      ''
    ),
    keep: `${count(s.terminalScrollback)} lines, ${count(s.chatHistorySize)} messages`,
    backups: s.autoBackupEnabled ? 'every hour' : 'only before a restore',
    folder: sayFolder(s.dataDir),
    phone: s.companionEnabled ? 'on' : 'off',
  };
}

/** Of a backup ("2026-12-25T08-45-29"): "Today 8:45 AM" */
export function sayStamp(stamp: string, now = new Date()): string {
  const m = /^(\d+)-(\d+)-(\d+)T(\d+)-(\d+)/.exec(stamp);
  if (!m) return stamp;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const at = new Date(y, mo - 1, d, h, mi);
  const days = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(y, mo - 1, d).getTime()) /
      86_400_000
  );
  const day =
    days === 0
      ? 'Today'
      : days === 1
        ? 'Yesterday'
        : at.toLocaleDateString('en-US', {
            weekday: days < 7 ? 'long' : undefined,
            month: days < 7 ? undefined : 'long',
            day: days < 7 ? undefined : 'numeric',
            year: days < 7 || y === now.getFullYear() ? undefined : 'numeric',
          });
  return `${day} ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

/** A sound's name in playSound("...") must do as a file's too */
export const soundNameFrom = (file: string) =>
  (file.split(/[\\/]/).pop() ?? '')
    .replace(/\.[^.]*$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

export function soundNameError(name: string, taken: readonly string[]): string | null {
  if (!name) return 'Give it a name';
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) return 'Only letters, digits, - and _';
  if (['chime1', 'chime2', ...taken].some((t) => t.toLowerCase() === name.toLowerCase()))
    return `There is a “${name}” already`;
  return null;
}
