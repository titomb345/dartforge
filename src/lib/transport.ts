import type { MudOutputPayload, ConnectionStatusPayload, GmcpPayload, MudServer } from '../types';

export interface TransportCallbacks {
  onOutput: (payload: MudOutputPayload) => void;
  onStatus: (payload: ConnectionStatusPayload) => void;
  /** A GMCP message (desktop only, and only beta sends them) */
  onGmcp?: (payload: GmcpPayload) => void;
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
  /**
   * GMCP (desktop only; see lib/gmcp.ts). Send a message ("Package.Name
   * <json>"); fails when the server hasn't agreed to GMCP.
   */
  sendGmcp?(message: string): Promise<void>;
  /** Greet the GMCP server again, if GMCP is on (after login) */
  gmcpHello?(): Promise<void>;
  /** Did the server agree to GMCP on this connection? */
  gmcpStatus?(): Promise<boolean>;
}
