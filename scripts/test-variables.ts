/** Variables set several times before the page renders again (one read from the game) */
import { parseHTML } from 'linkedom';
const { window } = parseHTML('<!doctype html><html><body><div id="r"></div></body></html>');
const g = globalThis as unknown as Record<string, unknown>;
Object.assign(g, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
(window.document as unknown as Record<string, unknown>).oninput = null;
const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { useVariables } = await import('../src/hooks/useVariables');

const store = { ready: true, get: async () => null, set: async () => {}, save: async () => {} };
let v!: ReturnType<typeof useVariables>;
const App = () => {
  v = useVariables(store as never, 'mazorn');
  return null;
};
const root = createRoot(window.document.getElementById('r') as unknown as HTMLElement);
await act(async () => root.render(createElement(App)));
let failures = 0;
const same = (want: string, msg: string) => {
  const got = v.mergedVariables.map((x) => `${x.name}=${x.value}`).join(' ');
  if (got === want) return;
  failures++;
  console.error(`FAIL: ${msg}: ${got}`);
};
await act(async () => {
  v.setVariable('whoState', '2', 'character');
  v.setVariable('whostate', '2', 'character');
});
same('whoState=2', 'made once');
await act(async () => {
  v.setVariable('whoState', '3', 'character');
  v.setVariable('whoState', '2', 'character');
});
same('whoState=2', 'the last one counts');
let atOnce = '';
await act(async () => {
  v.setVariable('whoState', '7', 'character');
  atOnce = v.newestRef.current.map((x) => x.value).join();
  v.setVariable('whoState', '2', 'character');
});
if (atOnce !== '7') {
  failures++;
  console.error(`FAIL: the next line of a button knows it at once: ${atOnce}`);
}
await act(async () => v.setVariable('foe', 'ghoul', 'global'));
same('whoState=2 foe=ghoul', 'global ones too');
console.log(failures ? `${failures} failed` : '4/4 variable checks passed');
process.exit(failures ? 1 : 0);
