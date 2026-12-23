import type { MudOutputPayload, ConnectionStatusPayload, GmcpPayload } from '../types';

export interface TransportCallbacks {
  onOutput: (payload: MudOutputPayload) => void;
  onStatus: (payload: ConnectionStatusPayload) => void;
  /** A GMCP message (desktop only) */
  onGmcp?: (payload: GmcpPayload) => void;
}

export interface MudTransport {
  /** Start listening for output and status events. Returns cleanup function. */
  connect(callbacks: TransportCallbacks): Promise<() => void>;
  /** Send a command string to the MUD server. */
  sendCommand(command: string): Promise<void>;
  /** Reconnect to the MUD server. */
  reconnect(): Promise<void>;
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
  /** Turn GMCP off and on again and greet anew (see lib/gmcpRestart.ts) */
  gmcpRestart?(): Promise<void>;
  /** Did the server agree to GMCP on this connection? */
  gmcpStatus?(): Promise<boolean>;
}
