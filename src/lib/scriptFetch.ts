/**
 * `fetch` as scripts have it. In the app a request goes out from the app
 * itself, not from its page (`web.rs`): some services, ntfy.sh for one, refuse
 * what comes from a web page. It is called and answers as the browser's own.
 */

interface WebAnswer {
  url: string;
  status: number;
  statusText: string;
  headers: [string, string][];
  /** Base64 */
  body: string;
}

/** Answers with these have no body, and a Response will not take one */
const BODILESS = new Set([204, 205, 304]);

export async function scriptFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  if (!('__TAURI_INTERNALS__' in window) || !/^https?:/.test(request.url)) return fetch(request);
  // (The one given: the request's own only follows it, and may be gone before it says stop)
  const signal = init?.signal ?? (input instanceof Request ? input : request).signal;
  signal.throwIfAborted();
  const bytes = request.body === null ? null : new Uint8Array(await request.arrayBuffer());
  const { invoke } = await import('@tauri-apps/api/core');
  const asked = invoke<WebAnswer>('web_request', {
    request: {
      url: request.url,
      method: request.method,
      headers: [...request.headers],
      body: bytes && Array.from(bytes),
    },
  });
  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  );
  aborted.catch(() => {});
  let answer: WebAnswer;
  try {
    answer = await Promise.race([asked, aborted]);
  } catch (err) {
    if (signal.aborted) throw err;
    // (Made here, so that it knows the line of the script)
    throw new TypeError(`Failed to reach ${new URL(request.url).host}: ${String(err)}`);
  }
  const { url, status, statusText } = answer;
  const body = BODILESS.has(status)
    ? null
    : Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0));
  const headers = new Headers(answer.headers);
  const response = new Response(body, { status, statusText, headers });
  Object.defineProperty(response, 'url', { value: url });
  return response;
}
