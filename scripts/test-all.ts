/**
 * Every automated test: scripts/test-*.ts, the town suite included. CI runs
 * this on each pull request, and a new scripts/test-*.ts is picked up by itself.
 *
 *   npm test
 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = import.meta.dirname;
/** Measures the parser against real game logs, which are not in the repository */
const NEEDS_LOGS = ['test-hex-parser.ts'];
const tests = readdirSync(dir)
  .filter((f) => /^test-.*\.ts$/.test(f) && f !== 'test-all.ts' && !NEEDS_LOGS.includes(f))
  .sort();

const run = (test: string) =>
  new Promise<{ ok: boolean; output: string }>((resolve) => {
    // One command string: npx is a .cmd shim on Windows, which needs a shell
    const child = spawn(`npx tsx "${join(dir, test)}"`, { shell: true });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => resolve({ ok: code === 0, output }));
  });

const results = await Promise.all(tests.map(run));
const failed = tests.filter((_, i) => !results[i].ok);
tests.forEach((test, i) => {
  const { ok, output } = results[i];
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${test}  ${output.trim().split('\n').at(-1) ?? ''}`);
});
for (const test of failed) {
  console.log(`\n──── ${test} ────\n${results[tests.indexOf(test)].output.trim()}`);
}
console.log(`\n${tests.length - failed.length}/${tests.length} test files passed`);
process.exit(failed.length > 0 ? 1 : 0);
