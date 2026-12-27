/**
 * Times on chat rows. Building an Intl formatter is slow (toLocaleString does
 * it on every call) and a full history needs thousands, so they are kept. A
 * new time zone (a trip, daylight saving) gets new ones.
 */
interface Formatters {
  time: Intl.DateTimeFormat;
  full: Intl.DateTimeFormat;
}
const cache = new Map<boolean, Formatters>();
let cachedOffset: number | null = null;

function formatters(hour12: boolean): Formatters {
  const offset = new Date().getTimezoneOffset();
  if (offset !== cachedOffset) {
    cache.clear();
    cachedOffset = offset;
  }
  let f = cache.get(hour12);
  if (!f) {
    const hour = hour12 ? 'numeric' : '2-digit'; // "9:01 PM", "09:01"
    f = {
      time: new Intl.DateTimeFormat([], { hour, minute: '2-digit', hour12 }),
      full: new Intl.DateTimeFormat([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour,
        minute: '2-digit',
        second: '2-digit',
        hour12,
      }),
    };
    cache.set(hour12, f);
  }
  return f;
}

/**
 * Time-only timestamp: day separators in ChatPanel handle date context, so
 * we never need "Yest", day names, or month/date prefixes here.
 */
export function formatChatTime(date: Date, hour12: boolean, now: number): string {
  const diffMs = now - date.getTime();

  // Future or < 1 min → "now" (covers clock skew on self-sent messages)
  if (diffMs < 60_000) return 'now';

  // < 60 min → "{n}m"
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m`;

  // < 6 hours → "{n}h"
  const hours = Math.floor(mins / 60);
  if (hours < 6) return `${hours}h`;

  // >= 6h → time only
  return formatters(hour12).time.format(date);
}

/** The whole date and time, for the row's tooltip; the year when it is another one */
export function formatFullTimestamp(date: Date, hour12: boolean): string {
  const text = formatters(hour12).full.format(date);
  return date.getFullYear() === new Date().getFullYear() ? text : `${text}, ${date.getFullYear()}`;
}
