import { useEffect, useState } from 'react';
import { loginWaitText, type LoginWait } from '../lib/loginWait';

interface LoginWaitNoticeProps {
  wait: LoginWait;
  /** The backend's connection status, e.g. "Connecting to dartmud.com..." */
  statusMessage: string;
}

/**
 * What a connection that isn't at the login prompt yet is waiting for, with
 * a running count of seconds. Sits in the status bar, which is empty until a
 * character is logged in.
 */
export function LoginWaitNotice({ wait, statusMessage }: LoginWaitNoticeProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [wait]);

  const seconds = Math.max(0, Math.floor((now - wait.since) / 1000));
  const text = loginWaitText(wait.phase, seconds, statusMessage);
  if (!text) return null;

  return (
    <span
      className="flex items-center gap-1.5 min-w-0 px-1 text-[11px] font-mono text-amber select-none"
      title={text}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-amber shrink-0 animate-pulse motion-reduce:animate-none" />
      <span className="truncate">{text}</span>
    </span>
  );
}
