import { useState, useCallback, useEffect, useRef } from 'react';
import { useDataStore } from '../contexts/DataStoreContext';
import { alertUser } from '../lib/platform';
import { setChatIdCounter, signedWith } from '../lib/chatPatterns';
import type { ChatMessage, ChatType, ChatFilters, OutgoingMessage } from '../types/chat';
import type { SoundLibrary } from './useSoundLibrary';
import {
  cleanLanguageList,
  DEFAULT_PING_LANGUAGES,
  addPingLanguage as addPingIn,
  isHiddenLanguage,
  languagePings,
  toggleHiddenLanguage as toggleHiddenIn,
  forgetLanguage as forgetIn,
  togglePingLanguage as togglePingIn,
} from '../lib/chatLanguages';
import { joinRecent, savedKey, trimChat } from '../lib/chatView';

const SETTINGS_FILE = 'settings.json';
const CHAT_HISTORY_FILE = 'chat-history.json';
/** Messages since the history was last written: that file runs to megabytes,
 *  this one is small enough to save at every message */
const CHAT_RECENT_FILE = 'chat-recent.json';
/** More than this and they are folded into the history */
const MAX_RECENT = 300;
const CHAT_SENT_FILE = 'chat-sent.json';
const MAX_SENT = 5000;
const MAX_MESSAGES = 500;
/** Pre-1.16 keys — chat history used to be shared by every character. */
const LEGACY_MESSAGES_KEY = 'messages';
const LEGACY_OUTGOING_KEY = 'outgoing';
const messagesKey = (char: string) => `messages:${char}`;
const outgoingKey = (char: string) => `outgoing:${char}`;

const DEFAULT_FILTERS: ChatFilters = {
  say: false,
  shout: false,
  ooc: true,
  tell: true,
  sz: true,
};

const DEFAULT_SOUND_ALERTS: ChatFilters = {
  say: true,
  shout: true,
  ooc: true,
  tell: true,
  sz: true,
};

/** Serialize ChatMessage[] for JSON storage (Date → ISO string). */
function serializeMessages(
  msgs: ChatMessage[]
): Array<Omit<ChatMessage, 'timestamp'> & { timestamp: string }> {
  return msgs.map((m) => ({ ...m, timestamp: m.timestamp.toISOString() }));
}

/** Deserialize stored messages back to ChatMessage[] (ISO string → Date). */
function deserializeMessages(raw: Array<Record<string, unknown>> | null): ChatMessage[] {
  if (!raw || !Array.isArray(raw)) return [];
  return raw
    .map((r) => {
      const ts = typeof r.timestamp === 'string' ? new Date(r.timestamp) : new Date();
      if (isNaN(ts.getTime())) return null;
      return { ...r, timestamp: ts } as ChatMessage;
    })
    .filter((m): m is ChatMessage => m != null);
}

let outgoingIdCounter = 1;

function serializeOutgoing(
  msgs: OutgoingMessage[]
): Array<Omit<OutgoingMessage, 'timestamp'> & { timestamp: string }> {
  return msgs.map((m) => ({ ...m, timestamp: m.timestamp.toISOString() }));
}

function deserializeOutgoing(raw: Array<Record<string, unknown>> | null): OutgoingMessage[] {
  if (!raw || !Array.isArray(raw)) return [];
  return raw
    .map((r) => {
      const ts = typeof r.timestamp === 'string' ? new Date(r.timestamp) : new Date();
      if (isNaN(ts.getTime())) return null;
      return { id: r.id as number, command: r.command as string, timestamp: ts };
    })
    .filter((m): m is OutgoingMessage => m != null);
}

export function useChatMessages(
  activeCharacter: string | null,
  maxMessages = MAX_MESSAGES,
  notificationsRef?: React.RefObject<ChatFilters | null>,
  soundLibraryRef?: React.RefObject<SoundLibrary>,
  gaggedNpcsRef?: React.RefObject<string[]>
) {
  const dataStore = useDataStore();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [filters, setFilters] = useState<ChatFilters>({ ...DEFAULT_FILTERS });
  const [mutedSenders, setMutedSenders] = useState<string[]>([]);
  const [soundAlerts, setSoundAlerts] = useState<ChatFilters>({ ...DEFAULT_SOUND_ALERTS });
  const [newestFirst, setNewestFirst] = useState(true);
  const [hideOwnMessages, setHideOwnMessages] = useState(true);
  const [outgoingMessages, setOutgoingMessages] = useState<OutgoingMessage[]>([]);
  // Per-language rules (null = every language pings)
  const [pingRules, setPingRules] = useState({
    pingEvery: true,
    pingLanguages: [...DEFAULT_PING_LANGUAGES],
  });
  const [hiddenLanguages, setHiddenLanguages] = useState<string[]>([]);
  const loaded = useRef(false);
  const historyLoaded = useRef(false);
  /** The newest id in the history file; those after it are in the recent file */
  const writtenId = useRef(0);
  const recentCount = useRef(0);
  /** An old message changed or went: the history must be written again */
  const rewrite = useRef(false);
  /** Saves happen one after the other, and a load waits for them */
  const saving = useRef<Promise<void>>(Promise.resolve());
  const outgoingLoaded = useRef(false);
  /** What came in while the history was loading */
  const heldRef = useRef<ChatMessage[]>([]);
  /** Deleted, and perhaps still in a list that is about to be written */
  const deletedIds = useRef(new Set<number>());
  /** Character key the in-memory history belongs to. */
  const historyCharRef = useRef<string | null>(null);
  const dataStoreRef = useRef(dataStore);
  dataStoreRef.current = dataStore;
  const maxMessagesRef = useRef(maxMessages);
  maxMessagesRef.current = maxMessages;

  const charKey = activeCharacter ? activeCharacter.toLowerCase() : null;

  // Refs for current values (used in handleChatMessage callback)
  const mutedSendersRef = useRef(mutedSenders);
  mutedSendersRef.current = mutedSenders;
  const soundAlertsRef = useRef(soundAlerts);
  soundAlertsRef.current = soundAlerts;
  const pingRulesRef = useRef(pingRules);
  pingRulesRef.current = pingRules;
  const hiddenLanguagesRef = useRef(hiddenLanguages);
  hiddenLanguagesRef.current = hiddenLanguages;

  // Load persisted chat settings
  useEffect(() => {
    if (!dataStore.ready) return;
    const ds = dataStoreRef.current; // via the ref: a data-dir switch does not reload
    (async () => {
      try {
        const savedFilters = await ds.get<ChatFilters>(SETTINGS_FILE, 'chatFilters');
        if (savedFilters) setFilters(savedFilters);
        const savedMuted = await ds.get<string[]>(SETTINGS_FILE, 'chatMutedSenders');
        if (savedMuted) setMutedSenders(savedMuted);
        const savedAlerts = await ds.get<ChatFilters>(SETTINGS_FILE, 'chatSoundAlerts');
        if (savedAlerts) setSoundAlerts(savedAlerts);
        const savedNewest = await ds.get<boolean>(SETTINGS_FILE, 'chatNewestFirst');
        if (savedNewest != null) setNewestFirst(savedNewest);
        const savedHideOwn = await ds.get<boolean>(SETTINGS_FILE, 'chatHideOwnMessages');
        if (savedHideOwn != null) setHideOwnMessages(savedHideOwn);
        // Missing or null: every language pings
        const savedPingList = cleanLanguageList(await ds.get(SETTINGS_FILE, 'chatPingLanguages'));
        const savedPingEvery = await ds.get<boolean>(SETTINGS_FILE, 'chatPingEvery');
        setPingRules({
          // A list saved without the switch meant "only these" (test builds)
          pingEvery: typeof savedPingEvery === 'boolean' ? savedPingEvery : savedPingList == null,
          pingLanguages: savedPingList ?? [...DEFAULT_PING_LANGUAGES],
        });
        setHiddenLanguages(
          cleanLanguageList(await ds.get(SETTINGS_FILE, 'chatHiddenLanguages')) ?? []
        );
      } catch (e) {
        console.error('Failed to load chat settings:', e);
      }
      loaded.current = true;
    })();
  }, [dataStore.ready]);

  // Load the active character's chat history, swapping logs when the character
  // changes. Nothing is persisted until a character is known, so the handful of
  // lines seen at the login prompt never land in someone else's log.
  useEffect(() => {
    if (!dataStore.ready) return;
    const ds = dataStoreRef.current;
    const max = maxMessagesRef.current;

    historyLoaded.current = false;
    outgoingLoaded.current = false;
    historyCharRef.current = charKey;
    heldRef.current = [];

    if (!charKey) return;

    let cancelled = false;
    (async () => {
      try {
        await saving.current; // of the character before
        if (cancelled) return;
        let raw = await ds.get<Array<Record<string, unknown>>>(
          CHAT_HISTORY_FILE,
          messagesKey(charKey)
        );
        const rawRecent = await ds.get<Array<Record<string, unknown>>>(
          CHAT_RECENT_FILE,
          messagesKey(charKey)
        );
        // Sent commands were kept in the history file. They are copied, not
        // moved: an older version still finds them there
        let rawOut =
          (await ds.get<Array<Record<string, unknown>>>(CHAT_SENT_FILE, outgoingKey(charKey))) ??
          (await ds.get<Array<Record<string, unknown>>>(CHAT_HISTORY_FILE, outgoingKey(charKey)));

        // Chat history used to be shared by every character. The first
        // character to load after upgrading adopts it (that's whoever was last
        // played) and the shared keys are retired.
        if (raw == null && rawOut == null) {
          const legacyIn = await ds.get<Array<Record<string, unknown>>>(
            CHAT_HISTORY_FILE,
            LEGACY_MESSAGES_KEY
          );
          const legacyOut = await ds.get<Array<Record<string, unknown>>>(
            CHAT_HISTORY_FILE,
            LEGACY_OUTGOING_KEY
          );
          if (legacyIn != null || legacyOut != null) {
            raw = legacyIn;
            rawOut = legacyOut;
            await ds.set(CHAT_HISTORY_FILE, messagesKey(charKey), legacyIn ?? []);
            await ds.set(CHAT_HISTORY_FILE, outgoingKey(charKey), legacyOut ?? []);
            await ds.delete(CHAT_HISTORY_FILE, LEGACY_MESSAGES_KEY);
            await ds.delete(CHAT_HISTORY_FILE, LEGACY_OUTGOING_KEY);
            await ds.save(CHAT_HISTORY_FILE);
          }
        }

        if (cancelled) return;

        // Trim to current max, then set the ID counters past the highest
        // restored ID so new messages can't collide with the loaded log.
        const recent = deserializeMessages(rawRecent);
        const history = deserializeMessages(raw);
        const joined = joinRecent(history, recent);
        const trimmed = trimChat(joined, max);
        const lastId = trimmed.reduce((m, msg) => Math.max(m, msg.id), 0);
        // What came in meanwhile, after it (saved with the next save, as new)
        const held = heldRef.current.splice(0).map((msg, i) => ({ ...msg, id: lastId + 1 + i }));
        // What the last session left in the recent file can stay there while it
        // simply goes on where the history ends. If not (the app stopped while
        // folding, or an older version wrote the history), it is folded in now
        rewrite.current =
          recent.length > MAX_RECENT || recent.some((m, i) => m !== joined[history.length + i]);
        recentCount.current = recent.length;
        // (What is folded in only counts as written once it is)
        const known = new Set(history.map(savedKey));
        const unwritten = recent.length > 0 && trimmed.find((m) => !known.has(savedKey(m)));
        writtenId.current = unwritten ? unwritten.id - 1 : lastId;
        setChatIdCounter(lastId + held.length + 1);
        setMessages(held.length > 0 ? [...trimmed, ...held] : trimmed);

        const restoredOut = deserializeOutgoing(rawOut);
        const trimmedOut = restoredOut.slice(-Math.min(max, MAX_SENT));
        outgoingIdCounter = trimmedOut.reduce((m, msg) => Math.max(m, msg.id), 0) + 1;
        setOutgoingMessages(trimmedOut);
      } catch (e) {
        console.error('Failed to load chat history:', e);
        if (!cancelled) {
          setMessages([]);
          setOutgoingMessages([]);
        }
      }
      if (!cancelled) {
        historyLoaded.current = true;
        outgoingLoaded.current = true;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [dataStore.ready, charKey]);

  // Persist chat history when messages change
  useEffect(() => {
    if (!historyLoaded.current) return;
    const char = historyCharRef.current;
    if (!char) return;
    const ds = dataStoreRef.current;
    const key = messagesKey(char);
    const fresh = messages.filter((m) => m.id > writtenId.current);
    const whole = rewrite.current || fresh.length > MAX_RECENT;
    if (!whole && fresh.length === 0) return;
    const before = writtenId.current;
    if (whole) {
      // (This can still be the list from just before a delete)
      const stale = messages.some((m) => deletedIds.current.has(m.id));
      rewrite.current = stale;
      if (!stale) deletedIds.current.clear();
      writtenId.current = messages.reduce((m, msg) => Math.max(m, msg.id), 0);
    }
    saving.current = saving.current
      .then(async () => {
        const saveRecent = () => {
          // (By what is written by now: a write that failed meanwhile left more)
          // Another character's list is up by now: its numbers say nothing here
          const same = historyCharRef.current === char;
          const recent = same ? messages.filter((m) => m.id > writtenId.current) : fresh;
          if (same) recentCount.current = recent.length;
          return ds.set(CHAT_RECENT_FILE, key, serializeMessages(recent));
        };
        if (!whole) return saveRecent();
        // The history first, on disk: until it is, the recent file holds the
        // only copy. Stopped in between, both have them (joinRecent)
        const hadRecent = historyCharRef.current !== char || recentCount.current > 0;
        await ds.set(CHAT_HISTORY_FILE, key, serializeMessages(messages));
        if ((await ds.save(CHAT_HISTORY_FILE)) === false) {
          // Something holds the file: all of it again with the next message
          if (historyCharRef.current === char) {
            writtenId.current = Math.min(writtenId.current, before);
            rewrite.current = true;
          }
          return saveRecent();
        }
        if (hadRecent) await ds.set(CHAT_RECENT_FILE, key, []);
        if (historyCharRef.current === char) recentCount.current = 0;
      })
      .catch((e) => console.error('Failed to persist chat history:', e));
  }, [messages]);

  // Persist outgoing messages when they change
  useEffect(() => {
    if (!outgoingLoaded.current) return;
    const char = historyCharRef.current;
    if (!char) return;
    dataStoreRef.current
      .set(CHAT_SENT_FILE, outgoingKey(char), serializeOutgoing(outgoingMessages))
      .catch((e) => console.error('Failed to persist outgoing history:', e));
  }, [outgoingMessages]);

  // Persist on change. Via the ref: a data-dir switch alone must not copy
  // these values over the new dir's
  useEffect(() => {
    if (!loaded.current) return;
    dataStoreRef.current.set(SETTINGS_FILE, 'chatFilters', filters).catch(console.error);
  }, [filters]);

  useEffect(() => {
    if (!loaded.current) return;
    dataStoreRef.current.set(SETTINGS_FILE, 'chatMutedSenders', mutedSenders).catch(console.error);
  }, [mutedSenders]);

  useEffect(() => {
    if (!loaded.current) return;
    dataStoreRef.current.set(SETTINGS_FILE, 'chatSoundAlerts', soundAlerts).catch(console.error);
  }, [soundAlerts]);

  useEffect(() => {
    if (!loaded.current) return;
    dataStoreRef.current.set(SETTINGS_FILE, 'chatNewestFirst', newestFirst).catch(console.error);
  }, [newestFirst]);

  useEffect(() => {
    if (!loaded.current) return;
    dataStoreRef.current
      .set(SETTINGS_FILE, 'chatPingLanguages', pingRules.pingLanguages)
      .catch(console.error);
    dataStoreRef.current
      .set(SETTINGS_FILE, 'chatPingEvery', pingRules.pingEvery)
      .catch(console.error);
  }, [pingRules]);

  useEffect(() => {
    if (!loaded.current) return;
    dataStoreRef.current
      .set(SETTINGS_FILE, 'chatHiddenLanguages', hiddenLanguages)
      .catch(console.error);
  }, [hiddenLanguages]);

  useEffect(() => {
    if (!loaded.current) return;
    dataStoreRef.current
      .set(SETTINGS_FILE, 'chatHideOwnMessages', hideOwnMessages)
      .catch(console.error);
  }, [hideOwnMessages]);

  const handleChatMessage = useCallback(
    (msg: ChatMessage) => {
      // A language kept out of the chat window: not saved, no sound
      if (isHiddenLanguage(msg, hiddenLanguagesRef.current)) return;
      // A name of several words is a creature's ("Carrion demon"): no sound
      const pings = languagePings(msg, pingRulesRef.current) && !msg.sender.includes(' ');

      const senderLower = msg.sender.toLowerCase();
      const m = mutedSendersRef.current;
      const isMuted = m.some((name) => name.toLowerCase() === senderLower);
      const isGaggedNpc =
        gaggedNpcsRef?.current?.some((name) => name.toLowerCase() === senderLower) ?? false;

      // Sound alert
      const s = soundAlertsRef.current;
      if (
        !msg.isOwn &&
        s[msg.type] &&
        pings &&
        !isMuted &&
        !isGaggedNpc &&
        soundLibraryRef?.current
      ) {
        const soundName = msg.type === 'tell' || msg.type === 'sz' ? 'chime2' : 'chime1';
        soundLibraryRef.current.play(soundName);
      }

      // Desktop notification when window is unfocused
      const n = notificationsRef?.current;
      if (
        n &&
        !msg.isOwn &&
        n[msg.type] &&
        pings &&
        !isMuted &&
        !isGaggedNpc &&
        !document.hasFocus()
      ) {
        alertUser(`${msg.sender} (${msg.type})`, msg.message, `dartforge-chat-${msg.type}`);
      }

      // Cap at the current Chat history setting. This callback is created
      // once, so it reads the ref: a captured value stays the first render's 500
      const max = maxMessagesRef.current;
      if (historyCharRef.current && !historyLoaded.current) heldRef.current.push(msg);
      setMessages((prev) => trimChat([...prev, msg], max));
    },
    [gaggedNpcsRef, notificationsRef, soundLibraryRef]
  );

  const setAllFilters = useCallback((next: ChatFilters) => {
    setFilters(next);
  }, []);

  const toggleSoundAlert = useCallback((type: ChatType) => {
    setSoundAlerts((prev) => ({ ...prev, [type]: !prev[type] }));
  }, []);

  const toggleNewestFirst = useCallback(() => {
    setNewestFirst((prev) => !prev);
  }, []);

  const toggleHideOwnMessages = useCallback(() => {
    setHideOwnMessages((prev) => !prev);
  }, []);

  const muteSender = useCallback((name: string) => {
    setMutedSenders((prev) => {
      const lower = name.toLowerCase();
      if (prev.some((s) => s.toLowerCase() === lower)) return prev;
      return [...prev, name];
    });
  }, []);

  const unmuteSender = useCallback((name: string) => {
    setMutedSenders((prev) => prev.filter((s) => s.toLowerCase() !== name.toLowerCase()));
  }, []);

  /** Every language pings (on), or only the ones on the list (off). The
   *  list is kept either way */
  const setPingEveryLanguage = useCallback((every: boolean) => {
    setPingRules((prev) => ({ ...prev, pingEvery: every }));
  }, []);

  /** Put a language on the ping list or take it off */
  const togglePingLanguage = useCallback((lang: string) => {
    setPingRules((prev) => ({ ...prev, pingLanguages: togglePingIn(prev.pingLanguages, lang) }));
  }, []);

  /** Put a typed-in language on the ping list */
  const addPingLanguage = useCallback((lang: string) => {
    setPingRules((prev) => ({ ...prev, pingLanguages: addPingIn(prev.pingLanguages, lang) }));
  }, []);

  /** Keep a language out of the chat window, or let it back in */
  const toggleHiddenLanguage = useCallback((lang: string) => {
    setHiddenLanguages((prev) => toggleHiddenIn(prev, lang));
  }, []);

  /** Take a language off both lists (it leaves the Languages section unless
   *  someone has spoken it in the chat history) */
  const forgetLanguage = useCallback((lang: string) => {
    setPingRules((prev) => ({
      ...prev,
      pingLanguages: forgetIn({ pingLanguages: prev.pingLanguages, hiddenLanguages: [] }, lang)
        .pingLanguages,
    }));
    setHiddenLanguages(
      (prev) => forgetIn({ pingLanguages: [], hiddenLanguages: prev }, lang).hiddenLanguages
    );
  }, []);

  const deleteMessage = useCallback((id: number) => {
    rewrite.current = true;
    deletedIds.current.add(id);
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const addOutgoingMessage = useCallback((command: string) => {
    const msg: OutgoingMessage = {
      id: outgoingIdCounter++,
      command,
      timestamp: new Date(),
    };
    const max = Math.min(maxMessagesRef.current, MAX_SENT); // the current Chat history setting
    setOutgoingMessages((prev) => {
      const next = [...prev, msg];
      return next.length > max ? next.slice(-max) : next;
    });
  }, []);

  const deleteOutgoingMessage = useCallback((id: number) => {
    setOutgoingMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const clearMessages = useCallback(() => {
    rewrite.current = true;
    setMessages([]);
  }, []);

  // Retroactive resolution: scan existing Unknown-sender messages for a signature match
  const updateSender = useCallback((signature: string, playerName: string) => {
    rewrite.current = true;
    setMessages((prev) => {
      let changed = false;
      const next = prev.map((msg) => {
        if (msg.sender !== 'Unknown') return msg;
        if (signedWith(msg.message, signature)) {
          changed = true;
          return {
            ...msg,
            sender: playerName,
            message: msg.message.slice(0, -signature.length).trimEnd(),
          };
        }
        return msg;
      });
      return changed ? next : prev;
    });
  }, []);

  return {
    messages,
    filters,
    mutedSenders,
    soundAlerts,
    newestFirst,
    hideOwnMessages,
    outgoingMessages,
    pingEvery: pingRules.pingEvery,
    pingLanguages: pingRules.pingLanguages,
    hiddenLanguages,
    setPingEveryLanguage,
    togglePingLanguage,
    addPingLanguage,
    toggleHiddenLanguage,
    forgetLanguage,
    handleChatMessage,
    setAllFilters,
    toggleSoundAlert,
    toggleNewestFirst,
    toggleHideOwnMessages,
    muteSender,
    unmuteSender,
    clearMessages,
    deleteMessage,
    addOutgoingMessage,
    deleteOutgoingMessage,
    updateSender,
  };
}
