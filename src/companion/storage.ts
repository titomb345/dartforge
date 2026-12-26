/** What this phone remembers for itself. (Private windows may refuse) */

export function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // It works without
  }
}

export function storedJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(stored(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
