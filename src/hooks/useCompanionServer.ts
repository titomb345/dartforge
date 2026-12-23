import { useEffect, useState } from 'react';
import { getPlatform } from '../lib/platform';

export interface CompanionInfo {
  running: boolean;
  url: string;
  name_url: string | null;
  qr_svg: string;
  local_ip: string;
}

export interface CompanionServer {
  info: CompanionInfo | null;
  error: string | null;
}

/**
 * Starts and stops the Mobile Companion's server with its setting. Lives with
 * the app, not in the settings panel that shows the result: a slide-out is not
 * even mounted until it is first opened, and the phone must not wait for that.
 */
export function useCompanionServer(enabled: boolean, port: number): CompanionServer {
  const [info, setInfo] = useState<CompanionInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (getPlatform() !== 'tauri') return;
    let cancelled = false;

    async function syncServer() {
      const { invoke } = await import('@tauri-apps/api/core');
      if (cancelled) return;
      try {
        setError(null);
        if (enabled) {
          const started = await invoke<CompanionInfo>('start_companion', { port });
          if (!cancelled) setInfo(started);
        } else {
          await invoke('stop_companion');
          if (!cancelled) setInfo(null);
        }
      } catch (e) {
        if (!cancelled) {
          setError(String(e));
          setInfo(null);
        }
      }
    }

    syncServer();
    return () => {
      cancelled = true;
    };
  }, [enabled, port]);

  return { info, error };
}
