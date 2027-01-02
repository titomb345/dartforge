import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { MUD_OUTPUT_EVENT, CONNECTION_STATUS_EVENT, GMCP_EVENT } from './tauriEvents';
import { InOrder } from './inOrder';
import type { MudTransport, TransportCallbacks } from './transport';
import type { MudOutputPayload, ConnectionStatusPayload, GmcpPayload } from '../types';

/** The backend's game connection (every panel and the Mobile Companion follow it) */
export class TauriTransport implements MudTransport {
  private readonly commands = new InOrder();

  async connect(callbacks: TransportCallbacks): Promise<() => void> {
    const unlistenOutput = await listen<MudOutputPayload>(MUD_OUTPUT_EVENT, (event) =>
      callbacks.onOutput(event.payload)
    );
    const unlistenStatus = await listen<ConnectionStatusPayload>(
      CONNECTION_STATUS_EVENT,
      (event) => {
        if (!event.payload.connected) this.commands.drop();
        callbacks.onStatus(event.payload);
      }
    );
    const unlistenGmcp = await listen<GmcpPayload>(GMCP_EVENT, (event) =>
      callbacks.onGmcp?.(event.payload)
    );
    return () => {
      unlistenOutput();
      unlistenStatus();
      unlistenGmcp();
    };
  }

  async sendCommand(command: string): Promise<void> {
    await this.commands.run(() => invoke('send_command', { command }));
  }

  async reconnect(): Promise<void> {
    await invoke('reconnect');
  }

  async disconnect(): Promise<void> {
    await invoke('disconnect');
  }

  async getStatus(): Promise<ConnectionStatusPayload> {
    return invoke<ConnectionStatusPayload>('get_connection_status');
  }

  async sendGmcp(message: string): Promise<void> {
    await invoke('send_gmcp', { message });
  }

  async gmcpHello(): Promise<void> {
    await invoke('gmcp_hello');
  }

  async gmcpRestart(): Promise<void> {
    await invoke('gmcp_restart');
  }

  async gmcpStatus(): Promise<boolean> {
    return invoke<boolean>('gmcp_status');
  }
}
