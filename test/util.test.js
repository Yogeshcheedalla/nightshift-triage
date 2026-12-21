import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { atomicWriteJson, loadDotEnv, percent, readJson, readJsonl, sha256, truncate, withRetry } from '../src/util.js';

const dir = () => mkdtempSync(join(tmpdir(), 'ns-util-'));

test('sha256 is stable', () => {
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('truncate keeps short text and marks long text', () => {
  assert.equal(truncate('hello', 10), 'hello');
  const long = truncate('x'.repeat(50), 10);
  assert.ok(long.startsWith('x'.repeat(10)));
  assert.match(long, /truncated: 40 characters removed/);
});

test('percent rounds to one decimal', () => {
  assert.equal(percent(1, 3), 33.3);
  assert.equal(percent(2, 4), 50);
  assert.equal(percent(1, 0), 0);
});

test('atomicWriteJson and readJson round trip', () => {
  const file = join(dir(), 'state', 'a.json');
  atomicWriteJson(file, { hello: 'world' });
  assert.deepEqual(readJson(file, null), { hello: 'world' });
});

test('readJson returns the fallback for a missing file', () => {
  assert.equal(readJson(join(dir(), 'nope.json'), 'fallback'), 'fallback');
});

test('readJsonl skips blank lines and keeps corrupt ones marked', () => {
  const file = join(dir(), 'rows.jsonl');
  writeFileSync(file, '{"a":1}\n\nnot json\n{"a":2}\n');
  const rows = readJsonl(file);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].a, 1);
  assert.equal(rows[1].corrupt, 'not json');
  assert.equal(rows[2].a, 2);
});

test('withRetry retries a failing call and returns the last success', async () => {
  let attempts = 0;
  const value = await withRetry(() => {
    attempts += 1;
    if (attempts < 3) throw new Error('boom');
    return 'ok';
  }, { attempts: 5, baseMs: 1 });
  assert.equal(value, 'ok');
  assert.equal(attempts, 3);
});

test('withRetry stops on a non retryable error', async () => {
  let attempts = 0;
  await assert.rejects(() => withRetry(() => {
    attempts += 1;
    throw new Error('permanent');
  }, { attempts: 5, baseMs: 1, isRetryable: () => false }));
  assert.equal(attempts, 1);
});

test('loadDotEnv reads keys once and ignores comments', () => {
  const file = join(dir(), '.env');
  writeFileSync(file, '# comment\nTARGET_REPO=owner/name\nQUOTED="value"\n');
  const env = {};
  assert.equal(loadDotEnv(file, env), true);
  assert.equal(env.TARGET_REPO, 'owner/name');
  assert.equal(env.QUOTED, 'value');
  assert.equal(loadDotEnv(join(dir(), 'missing.env'), env), false);
});
