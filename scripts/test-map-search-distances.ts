/**
 * How far everything is takes long to work out on a large map, so the search
 * (useMapTracker) keeps it from one letter to the next, and forgets it with
 * the next line, command or change: what it then says must be right.
 */
import { parseHTML } from 'linkedom';
import type { DataStore } from '../src/contexts/DataStoreContext';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
Object.assign(globalThis, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const React = await import('react');
const { act, createElement } = React;
const { createRoot } = await import('react-dom/client');
const { useMapTracker } = await import('../src/hooks/useMapTracker');
const { TownMapStore } = await import('../src/lib/townMap');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const files: Record<string, Record<string, unknown>> = {};
const store = {
  ready: true,
  get: async (f: string, k: string) => files[f]?.[k] ?? null,
  set: async (f: string, k: string, v: unknown) => void ((files[f] ??= {})[k] = v),
  delete: async () => {},
  save: async () => {},
  readText: async () => null,
} as unknown as DataStore;

let worked = 0;
const real = TownMapStore.prototype.walkDistances;
TownMapStore.prototype.walkDistances = function (...args) {
  worked++;
  return real.apply(this, args);
};

let map!: ReturnType<typeof useMapTracker>;
const send = async () => {};
const echo = () => {};
function App() {
  map = useMapTracker(store, 'tester', send, echo);
  return null;
}
const root = createRoot(window.document.createElement('div') as never);
await act(async () => root.render(createElement(App)));
await act(async () => new Promise((done) => setTimeout(done, 20)));

/** The game answers a command with a room */
const go = (cmd: string | null, name: string, exits: string) =>
  act(async () => {
    if (cmd) map.trackCommand(cmd);
    map.feedLine(name);
    map.feedLine(
      `This is the ${name.toLowerCase()}, wide enough for a cart and dry in any weather.`
    );
    map.feedLine(`There are two exits: ${exits}.`);
    map.feedLine('');
  });
await go(null, 'Fish Market', 'east and west');
await go('e', 'Rope Walk', 'east and west');
await go('e', 'Salt House', 'east and west');

const rooms = (text: string) =>
  map.searchRooms(text).hits.map((h) => [h.name, h.distance?.rooms ?? null]);
same(rooms('fish'), [['Fish Market', 2]], 'two rooms back');
worked = 0;
same(rooms('rope'), [['Rope Walk', 1]], 'the next letters');
same(worked, 0, 'nothing is worked out again for them');
await go('w', 'Rope Walk', 'east and west');
same(rooms('fish'), [['Fish Market', 1]], 'nearer after a step');
same(worked > 0, true, 'worked out anew');
worked = 0;
await act(async () => map.feedLine('The wind blows.'));
rooms('fish');
same(worked > 0, true, 'and after any line');
await act(async () => root.unmount());

console.log(`${checks - failures}/${checks} map search checks passed`);
process.exit(failures > 0 ? 1 : 0);
