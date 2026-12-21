#!/usr/bin/env node
/**
 * The pull-the-plug test, automated and repeatable.
 *
 * A child process starts a sweep against a fixed queue and is told to hang on
 * issue 9002 (a step that never returns, like a vendor call that stalls). Once
 * the first issue is in the ledger the parent kills the child with SIGKILL.
 * A second process starts on the same state directory and has to finish the
 * sweep without redoing the issue that was already done.
 *
 * Exit code 0 means the test passed. Anything else means it failed, with the
 * reason printed.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJsonl } from '../src/util.js';

const ROOT = new URL('..', import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), 'nightshift-plug-'));
const ledgerFile = join(home, 'runs', 'effects.jsonl');
const logFile = join(home, 'runs', 'night-shift.jsonl');

const baseEnv = {
  ...process.env,
  NIGHTSHIFT_HOME: home,
  NIGHTSHIFT_QUEUE_FIXTURE: join(ROOT, 'test/fixtures/queue.json'),
  NIGHTSHIFT_TAXONOMY_FIXTURE: join(ROOT, 'test/fixtures/labels.json'),
  MAX_ISSUES_PER_SWEEP: '3',
  OMEGA_MODEL_BASE_URL: '',
  OMEGA_MODEL_API_KEY: ''
};

const done = () => readJsonl(ledgerFile).filter((entry) => entry.status === 'done');
const classifyCount = (issue) => readJsonl(logFile)
  .filter((row) => row.event?.startsWith('classify.') && row.issue === issue).length;

function start(env) {
  return spawn(process.execPath, [join(ROOT, 'scripts/shift.js'), '--once'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

async function waitFor(predicate, { timeoutMs = 45_000, intervalMs = 100 } = {}) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

async function main() {
  const lines = [];
  lines.push('# Pull-the-plug test');
  lines.push('');
  lines.push(`State directory: ${home}`);

  const first = start({ ...baseEnv, NIGHTSHIFT_HANG_ON: '9002' });
  const reached = await waitFor(() => done().length >= 1);
  if (!reached) {
    first.kill('SIGKILL');
    throw new Error('the first process never finished issue 9001, so there was nothing to interrupt');
  }
  const beforeKill = done().length;
  first.kill('SIGKILL');
  await new Promise((resolve) => first.once('exit', resolve));
  lines.push(`Killed the process with SIGKILL after ${beforeKill} issue(s) were recorded.`);

  const second = start(baseEnv);
  const exitCode = await new Promise((resolve) => second.once('exit', resolve));
  lines.push(`Restarted on the same state directory; second process exited with code ${exitCode}.`);

  const entries = done();
  const perIssue = new Map();
  for (const entry of entries) perIssue.set(entry.issue, (perIssue.get(entry.issue) ?? 0) + 1);
  const duplicated = [...perIssue.entries()].filter(([, count]) => count > 1);
  const missing = [9001, 9002, 9003].filter((issue) => !perIssue.has(issue));
  const reclassified = [9001, 9002, 9003].filter((issue) => classifyCount(issue) > 1);

  lines.push('');
  lines.push('| Check | Result |');
  lines.push('| --- | --- |');
  lines.push(`| Issues recorded exactly once | ${duplicated.length === 0 ? 'pass' : `fail: ${JSON.stringify(duplicated)}`} |`);
  lines.push(`| Every issue finished after the restart | ${missing.length === 0 ? 'pass' : `fail: ${missing.join(', ')} missing`} |`);
  lines.push(`| Finished work not classified again | ${reclassified.length === 0 ? 'pass' : `fail: re-classified ${reclassified.join(', ')}`} |`);
  lines.push('');

  const passed = duplicated.length === 0 && missing.length === 0 && reclassified.length === 0;
  lines.push(passed ? 'Result: pass.' : 'Result: fail.');
  const markdown = `${lines.join('\n')}\n`;
  writeFileSync(join(ROOT, 'reports', 'pull-the-plug.md'), markdown);
  process.stdout.write(markdown);
  if (!passed) process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`pull-the-plug failed: ${error.message}\n`);
  process.exitCode = 1;
});
