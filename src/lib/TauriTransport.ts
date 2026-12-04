import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import {
  MUD_OUTPUT_EVENT,
  CONNECTION_STATUS_EVENT,
  BETA_MUD_OUTPUT_EVENT,
  BETA_CONNECTION_STATUS_EVENT,
} from './tauriEvents';
import type { MudTransport, MudSession, TransportCallbacks } from './transport';
import type { MudOutputPayload, ConnectionStatusPayload, MudServer } from '../types';

/**
 * One of the backend's game connections: 'main' (every panel and the Mobile
 * Companion follow it) or 'beta' (the beta tab's own connection, running
 * alongside).
 */
export class TauriTransport implements MudTransport {
  constructor(readonly session: MudSession = 'main') {}

  async connect(callbacks: TransportCallbacks): Promise<() => void> {
    const beta = this.session === 'beta';
    const unlistenOutput = await listen<MudOutputPayload>(
      beta ? BETA_MUD_OUTPUT_EVENT : MUD_OUTPUT_EVENT,
      (event) => callbacks.onOutput(event.payload)
    );
    const unlistenStatus = await listen<ConnectionStatusPayload>(
      beta ? BETA_CONNECTION_STATUS_EVENT : CONNECTION_STATUS_EVENT,
      (event) => callbacks.onStatus(event.payload)
    );
    return () => {
      unlistenOutput();
      unlistenStatus();
    };
  }

  async sendCommand(command: string): Promise<void> {
    await invoke('send_command', { command, session: this.session });
  }

  async reconnect(server: MudServer = 'live'): Promise<void> {
    await invoke('reconnect', { session: this.session, server });
  }

  async disconnect(): Promise<void> {
    await invoke('disconnect', { session: this.session });
  }

  async getStatus(): Promise<ConnectionStatusPayload> {
    return invoke<ConnectionStatusPayload>('get_connection_status', { session: this.session });
  }
}
