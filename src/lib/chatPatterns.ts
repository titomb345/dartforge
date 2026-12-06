import type { ChatMessage, ChatType } from '../types/chat';
import { cleanLine } from './lineUtils';

// Say/Ask/Exclaim: "Name says/asks/exclaims [to target] in lang, 'msg'"
// "says to you", "asks you" (asks omits "to")
const SAY_RE = /^(\w+) (says|asks|exclaims)(?: (?:to )?(?:you|\w+))? in (\w+), '(.+)'$/;
const SAY_DIRECTED_RE = /^(\w+) (?:says|asks|exclaims) (?:to )?you in /;

// Shout/Yell: "Name shouts/yells in lang, 'msg'". Both are type 'shout' (one
// filter); isYell tells them apart for the label.
const SHOUT_RE = /^(\w+) (shouts|yells) in (\w+), '(.+)'$/;

// Speech with no language: Creators ("Sindri says, 'msg'"), and also animals
// and NPCs ("Duck says, 'Quack'"); the text can't tell them apart, so noisy
// ones are muted by name. Players always speak in a language.
const SAY_NO_LANG_RE = /^(\w+) (?:says|asks|exclaims)(?: (?:to )?(?:you|\w+))?, '(.+)'$/;
const SAY_NO_LANG_DIRECTED_RE = /^(\w+) (?:says|asks|exclaims) (?:to )?you, /;
const SHOUT_NO_LANG_RE = /^(\w+) (?:shouts|yells), '(.+)'$/;

// OOC: "Name says (OOC), 'msg'" — comma may or may not have trailing space
const OOC_RE = /^(\w+) says \(OOC\),\s*'(.+)'$/;

// Improve announcements: OOC messages containing "+" (e.g. "+", "spell casting +", "teaching+")
const OOC_IMPROVE_RE = /\+/;

// Tell (mental touch): "A mental touch tells you: 'msg -Sender'." — single or double quotes
const TELL_RE = /^A mental touch tells you:\s*['"](.+?)['"]\.?$/;

// SZ (voice): "A voice seems to say: 'msg -Sender'"
const SZ_RE = /^A voice seems to say: '(.+)'$/;

// Own messages
const OWN_SAY_RE = /^You (say|ask|exclaim) in (\w+), '(.+)'$/;
const OWN_SHOUT_RE = /^You (shout|yell) in (\w+), '(.+)'$/;
const OWN_OOC_RE = /^You say \(OOC\),\s*'(.+)'$/;

/**
 * Tells and SZs are anonymous — sender resolution is handled entirely by
 * user-defined signature mappings (OutputFilter.signatureResolver).
 * The raw message body is passed through as-is.
 */
function extractSender(msg: string): { sender: string; message: string } {
  return { message: msg, sender: 'Unknown' };
}

/** "Wazir yells ..." / "You yell ..." at the start of a message's line */
const YELL_RE = /^\w+ yells?\b/;

/**
 * Was this shout-type message a yell? Read from the line itself, so messages
 * saved before yells were told apart get the right label too.
 */
export function isYell(msg: Pick<ChatMessage, 'type' | 'raw'>): boolean {
  return msg.type === 'shout' && YELL_RE.test(msg.raw);
}

let nextId = 1;

/** Reset the ID counter (for tests or reconnect) */
export function resetChatIdCounter(): void {
  nextId = 1;
}

/** Set the ID counter to a specific value (used when restoring persisted messages) */
export function setChatIdCounter(value: number): void {
  nextId = value;
}

function make(
  type: ChatType,
  sender: string,
  message: string,
  raw: string,
  opts?: { language?: string; directed?: boolean; isOwn?: boolean }
): ChatMessage {
  return {
    id: nextId++,
    type,
    sender,
    message,
    raw,
    timestamp: new Date(),
    language: opts?.language,
    directed: opts?.directed,
    isOwn: opts?.isOwn,
  };
}

/**
 * Detect the start of a multi-line chat message: the line matches
 * a say/ask/exclaim/shout/yell/ooc opening but is missing the closing quote.
 */
const INCOMPLETE_CHAT_RE =
  /^(?:\w+ (?:says|asks|exclaims|shouts|yells)(?: (?:to )?(?:you|\w+))?(?: in \w+)?,\s*'|You (?:say|ask|exclaim|shout|yell) in \w+,\s*'|\w+ says \(OOC\),\s*'|You say \(OOC\),\s*')/;

export function isIncompleteChatLine(line: string): boolean {
  const cleaned = cleanLine(line);
  if (!cleaned || cleaned.endsWith("'")) return false;
  return INCOMPLETE_CHAT_RE.test(cleaned);
}

/**
 * Match a single ANSI-stripped, trimmed line against all chat patterns.
 * Returns a ChatMessage if matched, null otherwise.
 */
export function matchChatLine(line: string, activeCharacter: string | null): ChatMessage | null {
  // Strip leading "> " prompts (MUD sometimes prepends these)
  const cleaned = cleanLine(line);
  if (!cleaned) return null;

  let m: RegExpMatchArray | null;

  // --- Own messages first (so they don't get matched as NPC say) ---

  m = cleaned.match(OWN_SAY_RE);
  if (m) {
    return make('say', activeCharacter ?? 'You', m[3], cleaned, {
      language: m[2],
      isOwn: true,
    });
  }

  m = cleaned.match(OWN_SHOUT_RE);
  if (m) {
    return make('shout', activeCharacter ?? 'You', m[3], cleaned, {
      language: m[2],
      isOwn: true,
    });
  }

  m = cleaned.match(OWN_OOC_RE);
  if (m) {
    if (OOC_IMPROVE_RE.test(m[1])) return null; // skip improve announcements
    return make('ooc', activeCharacter ?? 'You', m[1], cleaned, { isOwn: true });
  }

  // --- Other players / NPCs ---

  m = cleaned.match(SAY_RE);
  if (m) {
    const directed = SAY_DIRECTED_RE.test(cleaned);
    return make('say', m[1], m[4], cleaned, { language: m[3], directed });
  }

  m = cleaned.match(SHOUT_RE);
  if (m) {
    return make('shout', m[1], m[4], cleaned, { language: m[3] });
  }

  m = cleaned.match(OOC_RE);
  if (m) {
    if (OOC_IMPROVE_RE.test(m[2])) return null; // skip improve announcements
    return make('ooc', m[1], m[2], cleaned);
  }

  m = cleaned.match(SAY_NO_LANG_RE);
  if (m) {
    return make('say', m[1], m[2], cleaned, { directed: SAY_NO_LANG_DIRECTED_RE.test(cleaned) });
  }

  m = cleaned.match(SHOUT_NO_LANG_RE);
  if (m) {
    return make('shout', m[1], m[2], cleaned);
  }

  m = cleaned.match(TELL_RE);
  if (m) {
    const { sender, message } = extractSender(m[1]);
    return make('tell', sender, message, cleaned);
  }

  m = cleaned.match(SZ_RE);
  if (m) {
    const { sender, message } = extractSender(m[1]);
    return make('sz', sender, message, cleaned);
  }

  return null;
}
