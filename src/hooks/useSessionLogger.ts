import { useRef, useCallback, useEffect } from 'react';
import { getPlatform } from '../lib/platform';
import { SessionLogWriter } from '../lib/sessionLog';
import type { TimestampFormat } from './useAppSettings';
import type { GmcpPayload, MudServer } from '../types';

let invoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null = null;
if (getPlatform() === 'tauri') {
  import('@tauri-apps/api/core')
    .then((m) => {
      invoke = m.invoke;
    })
    .catch(() => {});
}

/**
 * session_<time>.log on live, session_beta_<time>.log on beta. The beta name
 * still lists in the log viewer (it starts with session_), but tools that
 * read session_<date>T... as the live game's logs pass it by.
 */
function generateLogFilename(server: MudServer): string {
  const d = new Date();
  const ts = d.toISOString().replace(/[:.]/g, '-').replace('Z', '');
  return server === 'beta' ? `session_beta_${ts}.log` : `session_${ts}.log`;
}

/** Writes to <data dir>/sessions/<filename> once the Tauri API has loaded */
function appendToLog(filename: string, content: string): boolean {
  if (!invoke) return false;
  invoke('append_to_log', { subdir: 'sessions', filename, content }).catch(console.error);
  return true;
}

/**
 * Session logger — the log format and why it is cut the way it is are in
 * lib/sessionLog.ts: output lines exactly as the parsers see them (whole,
 * blank ones kept), typed input, and every command as actually sent. The
 * state and its rules live in SessionLogWriter (tested without React);
 * this hook only drives it. Keep timers out of the hook: React.StrictMode
 * runs the unmount cleanup once at mount, and a timer handle the hook kept
 * across it stopped every dev session's log from being written (see
 * SessionLogWriter).
 */
export function useSessionLogger(
  enabled: boolean,
  passwordMode: boolean,
  timestampFormat: TimestampFormat,
  /** The MUD connection: a line cut off by a disconnect is logged as is */
  connected = true,
  /** The server the session is on: beta play goes in its own log files */
  server: MudServer = 'live'
) {
  const serverRef = useRef(server);
  serverRef.current = server;
  const writerRef = useRef<SessionLogWriter | null>(null);
  if (!writerRef.current) {
    writerRef.current = new SessionLogWriter({
      append: appendToLog,
      newFilename: () => generateLogFilename(serverRef.current),
    });
  }
  const writer = writerRef.current;
  writer.passwordMode = passwordMode;
  writer.stampFormat = timestampFormat;

  // Open a new log file when logging is enabled; write and close it when not
  useEffect(() => {
    writer.setEnabled(enabled);
  }, [writer, enabled]);

  // A dropped connection completes no line: the next session's output must
  // not be glued onto the last one's unfinished line
  useEffect(() => {
    if (!connected) writer.connectionLost();
  }, [writer, connected]);

  // Switching between live and beta starts a new log file, so a beta
  // session never lands in a live log (it changes as a connection starts,
  // before the new server's first output)
  const prevServerRef = useRef(server);
  useEffect(() => {
    if (prevServerRef.current === server) return;
    prevServerRef.current = server;
    writer.startNewFile();
  }, [writer, server]);

  // Write everything on unmount
  useEffect(() => () => writer.close(), [writer]);

  const logOutput = useCallback(
    (rawData: string) => {
      if (enabled) writer.output(rawData);
    },
    [writer, enabled]
  );

  const logCommand = useCallback(
    (command: string) => {
      if (enabled) writer.typed(command);
    },
    [writer, enabled]
  );

  /** A command as it actually went out (see lib/sessionLog.ts) */
  const logSent = useCallback(
    (command: string) => {
      if (enabled) writer.sent(command);
    },
    [writer, enabled]
  );

  /** A GMCP message from the game (beta only) */
  const logGmcp = useCallback(
    (p: GmcpPayload) => {
      if (enabled) writer.gmcp(p.package, p.data);
    },
    [writer, enabled]
  );

  return { logOutput, logCommand, logSent, logGmcp };
}
