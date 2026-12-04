import type { ChatMessage } from '../types/chat';

/**
 * Per-language chat rules: which languages play the speech sound, and which
 * are kept out of the chat window altogether. Only says and shouts carry a
 * language. Speech with no language (Creators, animals, NPCs), OOC, tells
 * and SZs are never held back by these rules.
 */
export interface ChatLanguageRules {
  /** Every language pings. The ping list is kept either way, so switching
   *  this off brings the list back as it was */
  pingEvery: boolean;
  /** Languages that ping when pingEvery is off */
  pingLanguages: string[];
  /** Languages never added to the chat window (or its saved history) */
  hiddenLanguages: string[];
}

/** The ping list before anyone has changed it */
export const DEFAULT_PING_LANGUAGES = ['common', 'magic'];

/** Always listed first in the Languages section */
const PINNED_LANGUAGES = ['common', 'magic'];

/** The message's language, lowercased, or null when it has none */
export function messageLanguage(msg: Pick<ChatMessage, 'type' | 'language'>): string | null {
  if (msg.type !== 'say' && msg.type !== 'shout') return null;
  return msg.language ? msg.language.toLowerCase() : null;
}

/** True when the message is in a language kept out of the chat window */
export function isHiddenLanguage(
  msg: Pick<ChatMessage, 'type' | 'language'>,
  hiddenLanguages: string[]
): boolean {
  const lang = messageLanguage(msg);
  return lang != null && hiddenLanguages.includes(lang);
}

/** True when the message's language may play the speech sound */
export function languagePings(
  msg: Pick<ChatMessage, 'type' | 'language'>,
  rules: Pick<ChatLanguageRules, 'pingEvery' | 'pingLanguages'>
): boolean {
  const lang = messageLanguage(msg);
  if (lang == null || rules.pingEvery) return true;
  return rules.pingLanguages.includes(lang);
}

/** True when this language plays the speech sound under the rules */
export function pingsFor(
  lang: string,
  rules: Pick<ChatLanguageRules, 'pingEvery' | 'pingLanguages'>
): boolean {
  return rules.pingEvery || rules.pingLanguages.includes(lang.toLowerCase());
}

/**
 * Put a language on the ping list or take it off. Only the list changes;
 * whether every language pings is its own switch.
 */
export function togglePingLanguage(pingLanguages: string[], lang: string): string[] {
  const l = lang.toLowerCase();
  return pingLanguages.includes(l) ? pingLanguages.filter((k) => k !== l) : [...pingLanguages, l];
}

/** Add a language to the ping list (a name typed in) */
export function addPingLanguage(pingLanguages: string[], lang: string): string[] {
  const l = lang.trim().toLowerCase().replace(/\s+/g, '_');
  if (!l || pingLanguages.includes(l)) return pingLanguages;
  return [...pingLanguages, l];
}

/** Drop a language from both lists (a typed-in name, or one no longer wanted) */
export function forgetLanguage(
  rules: Pick<ChatLanguageRules, 'pingLanguages' | 'hiddenLanguages'>,
  lang: string
): Pick<ChatLanguageRules, 'pingLanguages' | 'hiddenLanguages'> {
  const l = lang.toLowerCase();
  return {
    pingLanguages: rules.pingLanguages.filter((k) => k !== l),
    hiddenLanguages: rules.hiddenLanguages.filter((k) => k !== l),
  };
}

/** Add or remove a language from the hidden list */
export function toggleHiddenLanguage(hiddenLanguages: string[], lang: string): string[] {
  const l = lang.toLowerCase();
  return hiddenLanguages.includes(l)
    ? hiddenLanguages.filter((k) => k !== l)
    : [...hiddenLanguages, l];
}

/** Languages someone has spoken in these chat messages */
export function heardLanguages(messages: ChatMessage[]): Set<string> {
  const heard = new Set<string>();
  for (const m of messages) {
    const lang = messageLanguage(m);
    if (lang) heard.add(lang);
  }
  return heard;
}

/**
 * Every language worth listing: common and magic first, then the rest seen
 * in the chat window or named in a rule, alphabetically. There is no
 * built-in list of DartMUD languages on purpose: some are secret, and a
 * language should only show up once you've run into it.
 */
export function knownLanguages(
  messages: ChatMessage[],
  rules: Pick<ChatLanguageRules, 'pingLanguages' | 'hiddenLanguages'>
): string[] {
  const seen = heardLanguages(messages);
  for (const l of rules.pingLanguages) seen.add(l);
  for (const l of rules.hiddenLanguages) seen.add(l);
  for (const l of PINNED_LANGUAGES) seen.delete(l);
  return [...PINNED_LANGUAGES, ...[...seen].sort()];
}

/**
 * A language that is only listed because of the rules (typed in, or
 * hidden): deleting it takes it off the list. Common, magic and languages
 * spoken in the chat history always stay.
 */
export function canForgetLanguage(lang: string, heard: Set<string>): boolean {
  return !PINNED_LANGUAGES.includes(lang) && !heard.has(lang);
}

/** Sanitize a stored language list (lowercased, no blanks or repeats) */
export function cleanLanguageList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== 'string') continue;
    const l = v.trim().toLowerCase();
    if (l && !out.includes(l)) out.push(l);
  }
  return out;
}
