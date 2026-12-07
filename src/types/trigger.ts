/** Unique trigger identifier */
export type TriggerId = string;

/** How the trigger pattern is matched against MUD output lines */
export type TriggerMatchMode = 'substring' | 'exact' | 'regex';

/** Trigger scope — character-specific or shared across all characters */
export type TriggerScope = 'character' | 'global';

/** Whether the trigger body is plain text expansion or JavaScript */
export type BodyMode = 'text' | 'script';

/** An individual trigger definition */
export interface Trigger {
  id: TriggerId;
  /** Optional user-friendly label for display (falls back to pattern if empty) */
  name?: string;
  /** The pattern to match against incoming MUD output lines (ANSI-stripped) */
  pattern: string;
  /** How pattern is matched against output lines */
  matchMode: TriggerMatchMode;
  /** The response body. Supports $0, $1–$9, $line, $me, ;, /delay, /echo */
  body: string;
  /** Body interpretation mode: 'text' (default) or 'script' (JavaScript) */
  bodyMode?: BodyMode;
  /** Whether this trigger is active */
  enabled: boolean;
  /** User-assigned group for organization */
  group: string;
  /** Cooldown in milliseconds before this trigger can fire again (0 = no cooldown) */
  cooldownMs: number;
  /** Suppress the matched line from terminal output */
  gag: boolean;
  /** Optional highlight color for matched line (ANSI color code, e.g. "33" for yellow) */
  highlight: string | null;
  /**
   * Optional rewrite of the matched line as shown in the terminal. Supports the
   * same substitutions as the body ($0, $1–$9, $line, $me). null/empty = no
   * rewrite. Composes with highlight; ignored when the line is gagged.
   */
  replacement?: string | null;
  /** @deprecated Use soundName instead. Kept for backward compat migration. */
  soundAlert?: boolean;
  /** Name of the sound to play when this trigger fires (null = no sound) */
  soundName?: string | null;
  /** Enable multi-line buffering (start pattern + end pattern) */
  multiLine?: boolean;
  /** Regex pattern that signals the end of a multi-line buffer */
  endPattern?: string;
  /** Never written to disk: works this session, gone the next time DartForge opens */
  temporary?: boolean;
  /** When this trigger was created (ISO string) */
  createdAt: string;
  /** When this trigger was last modified (ISO string) */
  updatedAt: string;
}

/** Pre-fill data for creating a trigger from the terminal context menu */
export interface TriggerPrefill {
  pattern: string;
  matchMode: TriggerMatchMode;
  gag: boolean;
  body: string;
  group: string;
  bodyMode?: BodyMode;
  multiLine?: boolean;
  endPattern?: string;
}

/** Result of a trigger match — used by the trigger engine */
export interface TriggerMatch {
  trigger: Trigger;
  /** The full ANSI-stripped line that matched */
  line: string;
  /** The original line with ANSI codes intact */
  rawLine: string;
  /** Captured groups: $0 = matched text (or full line for exact), $1–$9 from regex */
  captures: string[];
}
