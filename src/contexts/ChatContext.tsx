import { createContext, useContext } from 'react';
import type { NameColors } from '../lib/nameColors';
import type { ChatMessage, ChatType, ChatFilters, OutgoingMessage } from '../types/chat';

export interface ChatState {
  /** Colors of names: picked by the player, and from the who list */
  nameColors: { picked: NameColors; who: NameColors; ready: boolean };
  /** Give a name a color for good; null: back to its own */
  pickNameColor: (name: string, color: string | null) => void;
  /** Somebody whose chat with the player the panel is asked to show */
  personToShow: string | null;
  showPerson: (name: string | null) => void;
  messages: ChatMessage[];
  filters: ChatFilters;
  mutedSenders: string[];
  soundAlerts: ChatFilters;
  newestFirst: boolean;
  hideOwnMessages: boolean;
  outgoingMessages: OutgoingMessage[];
  /** Every language pings (the list below is kept either way) */
  pingEvery: boolean;
  /** Languages that ping when pingEvery is off */
  pingLanguages: string[];
  /** Languages kept out of the chat window */
  hiddenLanguages: string[];
  setPingEveryLanguage: (every: boolean) => void;
  /** Put a language on the ping list or take it off */
  togglePingLanguage: (lang: string) => void;
  toggleHiddenLanguage: (lang: string) => void;
  /** Put a typed-in language on the ping list */
  addPingLanguage: (lang: string) => void;
  /** Take a language off both lists */
  forgetLanguage: (lang: string) => void;
  setAllFilters: (filters: ChatFilters) => void;
  toggleSoundAlert: (type: ChatType) => void;
  toggleNewestFirst: () => void;
  toggleHideOwnMessages: () => void;
  muteSender: (name: string) => void;
  unmuteSender: (name: string) => void;
  updateSender: (signature: string, playerName: string) => void;
  deleteMessage: (id: number) => void;
  addOutgoingMessage: (command: string) => void;
  deleteOutgoingMessage: (id: number) => void;
}

const ChatContext = createContext<ChatState | null>(null);

export const ChatProvider = ChatContext.Provider;

export function useChatContext(): ChatState {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChatContext must be used within a ChatProvider');
  return ctx;
}
