/**
 * The game's GMCP Comm.Channel.Text message read into a chat message.
 *
 *   { "channel": "say", "subtype": "say", "talker": "",
 *     "text": "Annie says in magic, 'Hello'" }             the whole line
 *   { "channel": "ooc", "talker": "Annie", "text": "hi" }  the words alone
 *   { "channel": "tell", "talker": "Gaborn", "text": "hi" }
 *   { "channel": "magic", "subtype": "zephyr" or "tell", "talker": "",
 *     "text": "hi -Annie" }
 *   { "channel": "system", "subtype": "announcement", "talker": "",
 *     "text": "Gaborn : hi" }
 *
 * Seen in the logs of Dec 13 to 24 2026: it has everything others say,
 * including speakers the text patterns can't tell from other lines ("Carrion
 * demon exclaims ..."). It lacks the player's own says and shouts, and whom
 * an own tell went to, so own messages are left to the text.
 */

import type { ChatMessage } from '../types/chat';
import {
  isImproveAnnouncement,
  makeChatMessage,
  matchAnnouncement,
  matchSpeech,
} from './chatPatterns';

/** `ownName`: the character playing, null when not known */
export function parseGmcpChat(data: string, ownName: string | null): ChatMessage | null {
  let raw: Record<string, unknown> | null;
  try {
    raw = JSON.parse(data) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  if (!raw || typeof raw.text !== 'string') return null;
  // A long message has the game's line breaks in it
  const text = raw.text.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const talker = typeof raw.talker === 'string' ? raw.talker.trim() : '';
  if (talker && talker.toLowerCase() === ownName?.toLowerCase()) return null;

  switch (raw.channel) {
    case 'say':
      // Not speech: emotes, and the bells and ship calls sent as shouts
      return raw.subtype === 'emote' ? null : matchSpeech(text);
    case 'ooc':
      if (isImproveAnnouncement(text)) return null;
      return makeChatMessage('ooc', talker || 'Unknown', text, `${talker} says (OOC), '${text}'`);
    case 'tell':
    case 'amulet':
      return makeChatMessage('tell', talker || 'Unknown', text, `${talker} tells you '${text}'`);
    case 'magic':
      return makeChatMessage(raw.subtype === 'zephyr' ? 'sz' : 'tell', 'Unknown', text, text);
    case 'system':
      return matchAnnouncement(`[announcement] ${text}`);
    default:
      return null;
  }
}

/** What makes a chat message from the text and one from GMCP the same */
export function chatTwinKey(msg: ChatMessage): string {
  return `${msg.type}|${msg.sender.toLowerCase()}|${msg.message.replace(/\s+/g, '')}`;
}
