import type { ChatMessage, ChatType } from '../types/chat';
import { cleanLine } from './lineUtils';

// Say/Ask/Exclaim: "Name says/asks/exclaims [to target] in lang, 'msg'"
// "says to you", "asks you" (asks omits "to")
const SAY_RE = /^([\w'-]+) (says|asks|exclaims)(?: (?:to )?[\w'-]+)? in (\w+), '(.+)'$/;
const SAY_DIRECTED_RE = /^([\w'-]+) (?:says|asks|exclaims) (?:to )?you in /;

// Shout/Yell: "Name shouts/yells in lang, 'msg'". Both are type 'shout' (one
// filter); isYell tells them apart for the label.
const SHOUT_RE = /^([\w'-]+) (shouts|yells) in (\w+), '(.+)'$/;

// Speech with no language: Creators ("Sindri says, 'msg'"), and also animals
// and NPCs ("Duck says, 'Quack'"); the text can't tell them apart, so noisy
// ones are muted by name. Players always speak in a language.
const SAY_NO_LANG_RE = /^([\w'-]+) (?:says|asks|exclaims)(?: (?:to )?[\w'-]+)?, '(.+)'$/;
const SAY_NO_LANG_DIRECTED_RE = /^([\w'-]+) (?:says|asks|exclaims) (?:to )?you, /;
const SHOUT_NO_LANG_RE = /^([\w'-]+) (?:shouts|yells), '(.+)'$/;

// OOC: "Name says (OOC), 'msg'" — comma may or may not have trailing space
const OOC_RE = /^([\w'-]+) says \(OOC\),\s*'(.+)'$/;

// To the whole game, from a Creator: "[announcement] Gaborn : msg"
const ANNOUNCEMENT_RE = /^\[announcement\] (?:([\w'-]+) : )?(.+)$/;

/** An announcement, as text or from GMCP: kept as OOC, and shown as what it is */
export function matchAnnouncement(line: string): ChatMessage | null {
  const m = line.match(ANNOUNCEMENT_RE);
  return m && makeChatMessage('ooc', m[1] ?? 'Game', m[2], line);
}

export const isAnnouncement = (msg: ChatMessage) =>
  msg.type === 'ooc' && msg.raw.startsWith('[announcement]');

// Improve announcements on OOC: "+", "spell casting +", "teaching+", "parry ++ (212)".
// Not every line with a plus in it: "anyone have 2+ ropes to spare?" is talk
const OOC_IMPROVE_RE = /^(?=.*\+)\+? ?[\w#' -]{0,35} ?\+*(?: \(?\d+\)?)?$/;

// Tell (mental touch): "A mental touch tells you: 'msg -Sender'." — single or double quotes
const TELL_RE = /^A mental touch tells you:\s*['"](.+?)['"]\.?$/;

// Tell by name: "Gaborn tells you 'msg'", and one ending in "?" "Gaborn asks
// you 'msg?'". A shopkeeper's has a comma ("Felora
// tells you, 'Here's what I've got:'") and is not one.
const NAMED_TELL_RE = /^([\w'-]+) (?:tells|asks) you '(.+)'$/;
const OWN_TELL_RE = /^You (?:tell|ask) ([\w'-]+) '(.+)'$/;

// SZ (voice): "A voice seems to say: 'msg -Sender'"
const SZ_RE = /^A voice seems to say: '(.+)'$/;

// Own messages
// "You say in common, 'hi'", "You ask Sora in common, 'hi?'", "You say, 'hi'"
const OWN_SAY_RE =
  /^You (?:say|ask|exclaim)(?:(?: to)? (?!in \w+,)([\w'-]+(?: [\w'-]+)*?))?(?: in (\w+))?, '(.+)'$/;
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

// Any speech, by a speaker of any name. Only for a line known to be speech:
// "The black knight says in common, 'msg'"
const ANY_SPEECH_RE =
  /^(.+?) (says|asks|exclaims|shouts|yells)(?: (?:to )?([^,]+?))??(?: in (\w+))?, '(.+)'$/;

/** "Wazir yells ..." / "You yell ..." at the start of a message's line */
const YELL_RE = /^[^,]+? yells?\b/;

/**
 * Was this shout-type message a yell? Read from the line itself, so messages
 * saved before yells were told apart get the right label too.
 */
export function isYell(msg: Pick<ChatMessage, 'type' | 'raw'>): boolean {
  return msg.type === 'shout' && YELL_RE.test(msg.raw);
}

/** Does a message end in this signature? One of letters only is a word of its own. */
export function signedWith(message: string, signature: string): boolean {
  if (!signature || !message.endsWith(signature)) return false;
  const before = message[message.length - signature.length - 1] ?? ' ';
  return !(/\w/.test(signature[0]) && /\w/.test(before));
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

export function makeChatMessage(
  type: ChatType,
  sender: string,
  message: string,
  raw: string,
  opts?: { language?: string; directed?: boolean; isOwn?: boolean; to?: string }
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
    ...(opts?.to && { to: opts.to }),
  };
}

/** OOC that only announces an improvement ("parry+"): kept out of chat */
export function isImproveAnnouncement(message: string): boolean {
  return OOC_IMPROVE_RE.test(message.trim());
}

/** Read a line known to be someone else's speech (a say or shout from GMCP) */
export function matchSpeech(line: string): ChatMessage | null {
  const m = line.match(ANY_SPEECH_RE);
  if (!m || m[1] === 'You') return null;
  const shout = m[2] === 'shouts' || m[2] === 'yells';
  return makeChatMessage(shout ? 'shout' : 'say', m[1], m[5], line, {
    language: m[4],
    directed: !shout && m[3] === 'you',
  });
}

/**
 * Detect the start of a multi-line chat message: the line matches
 * a say/ask/exclaim/shout/yell/ooc opening but is missing the closing quote.
 */
const INCOMPLETE_CHAT_RE =
  /^(?:[\w'-]+ (?:says|asks|exclaims|shouts|yells)(?: (?:to )?[\w'-]+)?(?: in \w+)?,\s*'|You (?:say|ask|exclaim|shout|yell)(?:(?: to)? [\w' -]+?)??(?: in \w+)?,\s*'|[\w'-]+ says \(OOC\),\s*'|You say \(OOC\),\s*'|[\w'-]+ (?:tells|asks) you '|You (?:tell|ask) [\w'-]+ ')/;

export function isIncompleteChatLine(line: string): boolean {
  const cleaned = cleanLine(line);
  if (!cleaned || cleaned.endsWith("'")) return false;
  return INCOMPLETE_CHAT_RE.test(cleaned);
}

/** The game breaks its lines at about this width */
const LINE_WIDTH = 78;

/**
 * Is `next` the rest of a message whose line happened to end in an apostrophe
 * ("...got stolen from Healers'" / "Hall last month.'")? Only where the next
 * word had no room on the line, which is why the game broke it.
 */
export function goesOnAfter(line: string, next: string, activeCharacter: string | null): boolean {
  if (!next.endsWith("'")) return false;
  if (line.length + 1 + next.split(' ')[0].length <= LINE_WIDTH) return false;
  return !matchChatLine(next, activeCharacter) && !isIncompleteChatLine(next);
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

  const announcement = matchAnnouncement(cleaned);
  if (announcement) return announcement;

  // --- Own messages first (so they don't get matched as NPC say) ---

  m = cleaned.match(OWN_SAY_RE);
  if (m) {
    return makeChatMessage('say', activeCharacter ?? 'You', m[3], cleaned, {
      language: m[2],
      isOwn: true,
      to: m[1],
    });
  }

  m = cleaned.match(OWN_SHOUT_RE);
  if (m) {
    return makeChatMessage('shout', activeCharacter ?? 'You', m[3], cleaned, {
      language: m[2],
      isOwn: true,
    });
  }

  m = cleaned.match(OWN_OOC_RE);
  if (m) {
    if (isImproveAnnouncement(m[1])) return null; // skip improve announcements
    return makeChatMessage('ooc', activeCharacter ?? 'You', m[1], cleaned, { isOwn: true });
  }

  m = cleaned.match(OWN_TELL_RE);
  if (m) {
    return makeChatMessage('tell', activeCharacter ?? 'You', m[2], cleaned, {
      isOwn: true,
      to: m[1],
    });
  }

  // --- Other players / NPCs ---

  m = cleaned.match(SAY_RE);
  if (m) {
    const directed = SAY_DIRECTED_RE.test(cleaned);
    return makeChatMessage('say', m[1], m[4], cleaned, { language: m[3], directed });
  }

  m = cleaned.match(SHOUT_RE);
  if (m) {
    return makeChatMessage('shout', m[1], m[4], cleaned, { language: m[3] });
  }

  m = cleaned.match(OOC_RE);
  if (m) {
    if (isImproveAnnouncement(m[2])) return null; // skip improve announcements
    return makeChatMessage('ooc', m[1], m[2], cleaned);
  }

  m = cleaned.match(SAY_NO_LANG_RE);
  if (m) {
    return makeChatMessage('say', m[1], m[2], cleaned, {
      directed: SAY_NO_LANG_DIRECTED_RE.test(cleaned),
    });
  }

  m = cleaned.match(SHOUT_NO_LANG_RE);
  if (m) {
    return makeChatMessage('shout', m[1], m[2], cleaned);
  }

  m = cleaned.match(NAMED_TELL_RE);
  if (m) {
    return makeChatMessage('tell', m[1], m[2], cleaned);
  }

  m = cleaned.match(TELL_RE);
  if (m) {
    const { sender, message } = extractSender(m[1]);
    return makeChatMessage('tell', sender, message, cleaned);
  }

  m = cleaned.match(SZ_RE);
  if (m) {
    const { sender, message } = extractSender(m[1]);
    return makeChatMessage('sz', sender, message, cleaned);
  }

  return null;
}
