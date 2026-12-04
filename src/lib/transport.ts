import type { MudOutputPayload, ConnectionStatusPayload, MudServer } from '../types';

export interface TransportCallbacks {
  onOutput: (payload: MudOutputPayload) => void;
  onStatus: (payload: ConnectionStatusPayload) => void;
}

/** Which of the app's game connections: the main one, or the beta tab's */
export type MudSession = 'main' | 'beta';

export interface MudTransport {
  /** Which connection this is (main when not set) */
  readonly session?: MudSession;
  /** Start listening for output and status events. Returns cleanup function. */
  connect(callbacks: TransportCallbacks): Promise<() => void>;
  /** Send a command string to the MUD server. */
  sendCommand(command: string): Promise<void>;
  /** Reconnect to the MUD server (live unless `server` says otherwise). */
  reconnect(server?: MudServer): Promise<void>;
  /** Disconnect from the MUD server. */
  disconnect(): Promise<void>;
  /**
   * The transport's current status, for a frontend that has just (re)loaded
   * and needs to know whether a session is already live underneath it.
   */
  getStatus(): Promise<ConnectionStatusPayload>;
}
