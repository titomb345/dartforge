import { useEffect, useRef, useState, useCallback } from 'react';
import type { Terminal } from '@xterm/xterm';
import type { MudTransport } from '../lib/transport';
import { MudOutputPayload, ConnectionStatusPayload, GmcpPayload } from '../types';
import { LoginBannerFilter } from '../lib/loginBanner';
import { promptIn } from '../lib/loginPrompts';
import { parseCharName } from '../lib/gmcpSkills';
import { GmcpRestart } from '../lib/gmcpRestart';
import { getConnectingSplash, getConnectedSplash, getDisconnectSplash } from '../lib/splash';
import { rawWrite, screenTextWidth, smartWrite } from '../lib/terminalUtils';
import { stripAnsi } from '../lib/ansiUtils';
import type { OutputFilter } from '../lib/outputFilter';
import { formatGmcpLine, isGmcpShown, recordGmcp } from '../lib/gmcp';
import { LoginWaitTracker, startupNoticeLines, type LoginWait } from '../lib/loginWait';

/** ANSI SGR foreground color names (indexed 0-7 → 30-37 / 90-97). */
const SGR_FG_NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

/** Pre-compiled regex for matching ANSI SGR sequences. */
const ANSI_SGR_RE = /\x1b\[[0-9;]*m/g;

/**
 * sessionStorage flag: a character is logged in on the connection.
 * sessionStorage outlives a webview reload but not the app, which is exactly
 * the lifetime of the backend's TCP session.
 */
const SESSION_LOGGED_IN_KEY = 'dartforge:loggedIn';

function readSessionLoggedIn(): boolean {
  try {
    return sessionStorage.getItem(SESSION_LOGGED_IN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionLoggedIn(loggedIn: boolean): void {
  try {
    if (loggedIn) sessionStorage.setItem(SESSION_LOGGED_IN_KEY, '1');
    else sessionStorage.removeItem(SESSION_LOGGED_IN_KEY);
  } catch {
    // Storage unavailable — a reload will just land at the login prompt state
  }
}

/** From `quit` or the Disconnect button to the end of the connection, at most */
const LEAVING_MS = 10_000;

/**
 * Detect if data ends with a MUD prompt ("> ") without a trailing newline.
 * Used as fallback when IAC GA is not available.
 */
function endsWithPrompt(data: string): boolean {
  const stripped = stripAnsi(data);
  return stripped.endsWith('\n> ') || stripped.endsWith('\r\n> ') || stripped === '> ';
}

/**
 * Strip the game prompt ("> ") from output text. With IAC GA signalling
 * end-of-response, the prompt is unnecessary in a split-pane client.
 * Returns empty string for bare prompts.
 */
function stripPrompt(data: string): string {
  const clean = stripAnsi(data);
  // Bare prompt only — preserve any ANSI codes (especially color resets)
  if (clean.trim() === '>' || clean.trim() === '') {
    const ansiCodes = data.match(ANSI_SGR_RE);
    return ansiCodes ? ansiCodes.join('') : '';
  }
  // Strip trailing prompt after newline
  return data.replace(/\r?\n> ?$/, '\n');
}

/** Map a single ANSI SGR code to a human-readable name */
function sgrName(code: number): string | null {
  if (code >= 30 && code <= 37) return SGR_FG_NAMES[code - 30];
  if (code >= 90 && code <= 97) return 'bright ' + SGR_FG_NAMES[code - 90];
  if (code >= 40 && code <= 47) return 'bg:' + SGR_FG_NAMES[code - 40];
  if (code >= 100 && code <= 107) return 'bg:bright ' + SGR_FG_NAMES[code - 100];
  if (code === 2) return 'dim';
  if (code === 3) return 'italic';
  if (code === 4) return 'underline';
  if (code === 7) return 'reverse';
  return null;
}

/**
 * Annotate ANSI SGR (color) sequences with human-readable tags for debug mode.
 * Shows labels like [bright green] or [magenta] that match the color picker panel.
 * Bold (1) + a normal color is promoted to the bright variant to match terminal behavior.
 */
function annotateAnsi(data: string): string {
  return data.replace(/\x1b\[([0-9;]*)m/g, (match, params) => {
    if (!params || params === '0') return match;

    const codes = params.split(';').map(Number);
    let bold = false;
    const names: string[] = [];

    for (const code of codes) {
      if (code === 0) continue;
      if (code === 1) {
        bold = true;
        continue;
      }
      const name = sgrName(code);
      if (name) names.push(name);
    }

    // Bold + normal foreground color → promote to bright variant
    const finalNames = names.map((n) => {
      if (
        bold &&
        !n.startsWith('bright') &&
        !n.startsWith('bg:') &&
        !['dim', 'italic', 'underline', 'reverse'].includes(n)
      ) {
        return 'bright ' + n;
      }
      return n;
    });

    if (finalNames.length === 0) return match;
    return `\x1b[2;37m[${finalNames.join(', ')}]\x1b[22m${match}`;
  });
}

export interface AutoLoginConfig {
  enabled: boolean;
  name: string;
  password: string;
}

/** What was typed at the name prompt. Null when it is no name, such as an email
 *  address (the account menu): the game says who it is (Char.Base) */
const characterName = (typed: string): string | null =>
  /^[a-z'-]+$/i.test(typed.trim()) ? typed.trim() : null;

export function useMudConnection(
  terminalRef: React.MutableRefObject<Terminal | null>,
  debugModeRef: React.RefObject<boolean>,
  transport: MudTransport,
  onOutputChunk?: (data: string) => void,
  /** Who is playing: from the login, or `late`, from the game's own word soon
   *  after a login by email address (picked from the account's menu) */
  onCharacterName?: (name: string, late?: boolean) => void,
  outputFilterRef?: React.RefObject<OutputFilter | null>,
  /** Fired when a login is detected, or (restored = true) when a reload finds a session already logged in. */
  onLogin?: (restored: boolean, resumed?: boolean) => void,
  autoLoginRef?: React.RefObject<AutoLoginConfig | null>,
  onFilteredOutput?: (data: string) => void,
  /** A GMCP message arrived (after /gmcp's list and screen have it): the session log */
  onGmcp?: (payload: GmcpPayload) => void
) {
  const [connected, setConnected] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Connecting...');
  const [passwordMode, setPasswordMode] = useState(false);
  const [skipHistory, setSkipHistory] = useState(false);
  /** What a connection that isn't at the login prompt yet is waiting for */
  const [loginWait, setLoginWait] = useState<LoginWait | null>(null);
  const unlistenRefs = useRef<(() => void)[]>([]);
  const wasConnectedRef = useRef(false);
  const passwordModeRef = useRef(false);
  const skipHistoryRef = useRef(false);
  const captureNameRef = useRef(false);
  const loginFiredRef = useRef(false);
  const pendingNameRef = useRef<string | null>(null);
  const autoLoginAttemptedRef = useRef(false);
  /** When the player last asked to leave: the end of that connection is no accident */
  const leftAtRef = useRef(-Infinity);

  // Store latest callback refs to avoid re-subscribing on every change
  const onOutputChunkRef = useRef(onOutputChunk);
  onOutputChunkRef.current = onOutputChunk;
  const onCharacterNameRef = useRef(onCharacterName);
  onCharacterNameRef.current = onCharacterName;
  const onLoginRef = useRef(onLogin);
  onLoginRef.current = onLogin;
  const onFilteredOutputRef = useRef(onFilteredOutput);
  onFilteredOutputRef.current = onFilteredOutput;
  const onGmcpRef = useRef(onGmcp);
  onGmcpRef.current = onGmcp;

  /** Gets room numbers and vitals going again after a resumed login */
  const gmcpRestartRef = useRef<GmcpRestart | null>(null);

  // Keep transport ref stable for callbacks
  const transportRef = useRef(transport);
  transportRef.current = transport;

  useEffect(() => {
    let cancelled = false;
    const waitTracker = new LoginWaitTracker((wait) => {
      if (!cancelled) setLoginWait(wait);
    });

    const gmcpRestart = new GmcpRestart({
      agreed: async () => (await transportRef.current.gmcpStatus?.()) ?? false,
      send: async (message) => transportRef.current.sendGmcp?.(message),
      hello: async () => transportRef.current.gmcpHello?.(),
      renegotiate: async () => transportRef.current.gmcpRestart?.(),
      log: (step) =>
        onGmcpRef.current?.({ package: 'DartForge.Restart', data: JSON.stringify(step) }),
      notify: (text) => {
        const line = `\x1b[36m[${text}]\x1b[0m\r\n`;
        onFilteredOutputRef.current?.(line);
        if (terminalRef.current) smartWrite(terminalRef.current, line);
      },
    });
    gmcpRestartRef.current = gmcpRestart;

    /** The game's own logo: our splash is on screen in its place */
    const banner = new LoginBannerFilter();

    /** Before a character is in, unfinished lines go to the screen as they
     *  come: the login prompts and the startup dots have no newline */
    const setLoginScreen = (on: boolean) => {
      if (outputFilterRef?.current) outputFilterRef.current.loginScreen = on;
    };

    /** Logged in, and the login did not say as whom */
    let unnamed = false;
    /** The saved name went out: the password prompt it leads to is for the saved password */
    let owesPassword = false;
    /** The end of what came before */
    let lastOutput = '';

    async function setup() {
      const cleanup = await transportRef.current.connect({
        onOutput: (payload: MudOutputPayload) => {
          if (cancelled || !terminalRef.current) return;
          const term = terminalRef.current;

          const detectPrompts = (data: string) => {
            // The network can cut a prompt, or the login line, in two
            const joined = lastOutput + data;
            const loggedIn = loginFiredRef.current;
            const prompt = promptIn(loggedIn ? data : joined, loggedIn);
            // (A prompt is told once)
            lastOutput = prompt ? '' : joined.slice(-40);
            if (prompt === 'password') {
              passwordModeRef.current = true;
              skipHistoryRef.current = true;
              setPasswordMode(true);
              setSkipHistory(true);
              // Auto-login: the saved password answers once, right after the
              // saved name. Refused, the player types from there on
              const al = autoLoginRef?.current;
              if (al?.enabled && al.password && owesPassword && !loginFiredRef.current) {
                setTimeout(() => {
                  transportRef.current.sendCommand(al.password);
                  passwordModeRef.current = false;
                  setPasswordMode(false);
                  skipHistoryRef.current = false;
                  setSkipHistory(false);
                }, 100);
              }
              owesPassword = false;
            } else if (prompt === 'name') {
              owesPassword = false;
              captureNameRef.current = true;
              skipHistoryRef.current = true;
              setSkipHistory(true);
              // Auto-login: auto-send name
              const al = autoLoginRef?.current;
              if (al?.enabled && al.name && !autoLoginAttemptedRef.current) {
                autoLoginAttemptedRef.current = true;
                captureNameRef.current = false;
                owesPassword = true;
                pendingNameRef.current = characterName(al.name);
                setTimeout(() => {
                  transportRef.current.sendCommand(al.name);
                  skipHistoryRef.current = false;
                  setSkipHistory(false);
                }, 100);
              }
            }
            // Detect successful login or reconnect
            if (
              !loginFiredRef.current &&
              (/Running under version/i.test(joined) || /reconnecting to old object/i.test(joined))
            ) {
              loginFiredRef.current = true;
              waitTracker.finish();
              setLoginScreen(false);
              writeSessionLoggedIn(true);
              // GMCP: greet again now the character is in, in case
              // the game kept what the login screen was told apart
              transportRef.current.gmcpHello?.().catch(() => {});
              // Activate the character name only after login succeeds
              if (pendingNameRef.current) {
                onCharacterNameRef.current?.(pendingNameRef.current);
                pendingNameRef.current = null;
              } else unnamed = true;
              // "reconnecting to old object": the character never left
              const resumed = /reconnecting to old object/i.test(joined);
              onLoginRef.current?.(false, resumed);
              if (resumed) gmcpRestart.start();
            }
          };

          /** Shared pipeline: detect prompts → filter → annotate → strip → write. */
          const processData = (data: string) => {
            const { promptText, startupNotice } = waitTracker.output(data);
            detectPrompts(promptText ?? data);
            onOutputChunkRef.current?.(data);
            const filtered = outputFilterRef?.current ? outputFilterRef.current.filter(data) : data;
            if (filtered) {
              // Broadcast post-gag output to companion clients
              onFilteredOutputRef.current?.(filtered);

              let out = debugModeRef.current ? annotateAnsi(filtered) : filtered;

              const shouldStrip = outputFilterRef?.current?.stripPrompts ?? true;
              if (payload.ga && shouldStrip) {
                out = stripPrompt(out);
              } else if (endsWithPrompt(filtered)) {
                out += '\n';
              }
              // "please wait a moment...> ": a prompt that takes no input
              if (startupNotice) out = out.replace(/> ?$/, '');
              if (out) smartWrite(term, out);
            }
            if (startupNotice) {
              const al = autoLoginRef?.current;
              const lines = startupNoticeLines(!!(al?.enabled && al.name && al.password));
              const notice = `\r\n${lines.map((l) => `\x1b[36m[${l}]\x1b[0m\r\n`).join('')}`;
              onFilteredOutputRef.current?.(notice);
              smartWrite(term, notice);
            }
          };

          const data = banner.filter(payload.data);
          if (data) processData(data);
        },

        onStatus: (payload: ConnectionStatusPayload) => {
          if (cancelled) return;
          const term = terminalRef.current;
          const connectFailed = waitTracker.status(payload.connected, payload.message);

          if (payload.connected && !wasConnectedRef.current && term) {
            // Just connected — clear terminal, show our splash
            term.clear();
            rawWrite(term, getConnectedSplash(screenTextWidth(term)));
            banner.start();
            loginFiredRef.current = false;
            unnamed = false;
            owesPassword = false;
            lastOutput = '';
            outputFilterRef?.current?.reset();
            setLoginScreen(true);
          } else if (!payload.connected && wasConnectedRef.current && term) {
            // Connection dropped — show disconnect splash
            banner.stop();
            gmcpRestart.stop();
            pendingNameRef.current = null;
            autoLoginAttemptedRef.current = false;
            passwordModeRef.current = false;
            setPasswordMode(false);
            skipHistoryRef.current = false;
            setSkipHistory(false);
            outputFilterRef?.current?.reset();
            const onPurpose = Date.now() - leftAtRef.current < LEAVING_MS;
            leftAtRef.current = -Infinity;
            smartWrite(term, getDisconnectSplash(screenTextWidth(term), onPurpose));
          } else if (connectFailed && term) {
            // The splash still says "Connecting..."
            smartWrite(
              term,
              `\x1b[31m[${payload.message}]\x1b[0m\r\n\x1b[32m[Press Enter to try again.]\x1b[0m\r\n`
            );
          }

          if (!payload.connected) writeSessionLoggedIn(false);
          wasConnectedRef.current = payload.connected;
          setConnected(payload.connected);
          setStatusMessage(payload.message);
        },

        onGmcp: (payload: GmcpPayload) => {
          if (cancelled) return;
          recordGmcp(payload);
          gmcpRestart.received(payload.package);
          if (unnamed && payload.package === 'Char.Base') {
            const name = parseCharName(payload.data);
            unnamed = false;
            if (name) onCharacterNameRef.current?.(name, true);
          }
          onGmcpRef.current?.(payload);
          const term = terminalRef.current;
          if (term && isGmcpShown()) {
            // On a line of its own, even when a prompt is waiting
            const midLine = term.buffer.active.cursorX > 0;
            smartWrite(term, (midLine ? '\r\n' : '') + formatGmcpLine(payload));
          }
        },
      });

      unlistenRefs.current = [cleanup];

      // A webview reload (Ctrl+R) restarts this hook but not the backend's
      // TCP session. Ask what's actually live rather than assuming we're
      // disconnected, so commands keep flowing without a reconnect (which
      // would start a whole new login).
      try {
        const status = await transportRef.current.getStatus();
        if (cancelled) return;
        if (status.connected && !wasConnectedRef.current) {
          wasConnectedRef.current = true;
          setConnected(true);
          setStatusMessage(status.message);
          if (readSessionLoggedIn()) {
            loginFiredRef.current = true;
            const term = terminalRef.current;
            if (term) {
              smartWrite(
                term,
                '\x1b[36m[Reloaded — still connected, picking up the live session]\x1b[0m\r\n'
              );
            }
            onLoginRef.current?.(true);
          } else {
            setLoginScreen(true);
          }
        } else if (!status.connected) {
          writeSessionLoggedIn(false);
        }
      } catch (e) {
        console.error('Failed to read connection status:', e);
      }
    }

    setup();

    return () => {
      cancelled = true;
      gmcpRestart.stop();
      unlistenRefs.current.forEach((fn) => fn());
    };
    // Every dependency is a ref (stable for the component's life): this still subscribes once
  }, [terminalRef, debugModeRef, outputFilterRef, autoLoginRef]);

  /** False when it did not get out (no connection) */
  const sendCommand = useCallback(async (command: string): Promise<boolean> => {
    try {
      // Capture character name if we just saw a "name:" prompt (deferred until login succeeds)
      if (captureNameRef.current) {
        captureNameRef.current = false;
        pendingNameRef.current = characterName(command);
      }
      if (passwordModeRef.current) {
        passwordModeRef.current = false;
        setPasswordMode(false);
      }
      if (skipHistoryRef.current) {
        skipHistoryRef.current = false;
        setSkipHistory(false);
      }
      if (/^quit$/i.test(command.trim())) leftAtRef.current = Date.now();
      gmcpRestartRef.current?.sent(command);
      await transportRef.current.sendCommand(command);
      return true;
    } catch (e) {
      console.error('Failed to send command:', e);
      return false;
    }
  }, []);

  const reconnect = useCallback(async () => {
    try {
      const term = terminalRef.current;
      if (term) {
        term.clear();
        rawWrite(term, getConnectingSplash(screenTextWidth(term)));
      }
      await transportRef.current.reconnect();
    } catch (e) {
      console.error('Failed to reconnect:', e);
    }
  }, [terminalRef]);

  const disconnect = useCallback(async () => {
    leftAtRef.current = Date.now();
    try {
      await transportRef.current.disconnect();
    } catch (e) {
      console.error('Failed to disconnect:', e);
    }
  }, []);

  return {
    connected,
    passwordMode,
    skipHistory,
    statusMessage,
    loginWait,
    sendCommand,
    reconnect,
    disconnect,
  };
}
