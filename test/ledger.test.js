import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { issueKey, openLedger } from '../src/ledger.js';

const ledgerFile = () => join(mkdtempSync(join(tmpdir(), 'ns-ledger-')), 'runs', 'effects.jsonl');

test('records a unit of work once per key', () => {
  const ledger = openLedger(ledgerFile());
  const first = ledger.record('k1', { issue: 1 });
  const second = ledger.record('k1', { issue: 2 });
  assert.equal(first.issue, 1);
  assert.equal(second.issue, 1);
  assert.equal(ledger.stats().done, 1);
});

test('has only reports done entries', () => {
  const ledger = openLedger(ledgerFile());
  ledger.recordFailure('k2', { message: 'rejected' });
  assert.equal(ledger.has('k2'), false);
  assert.equal(ledger.get('k2').status, 'failed');
  assert.equal(ledger.stats().failed, 1);
});

test('a reopened ledger remembers finished work', () => {
  const file = ledgerFile();
  openLedger(file).record('k3', { issue: 3 });
  const reopened = openLedger(file);
  assert.equal(reopened.has('k3'), true);
  assert.equal(reopened.size(), 1);
});

test('the key carries the issue revision so new activity is triageable again', () => {
  const older = issueKey('o/r', { number: 7, updated_at: '2026-01-01T00:00:00Z' });
  const newer = issueKey('o/r', { number: 7, updated_at: '2026-01-02T00:00:00Z' });
  assert.notEqual(older, newer);
  assert.match(older, /^triage:any:o\/r#7@/);
  const otherEngine = issueKey('o/r', { number: 7, updated_at: '2026-01-01T00:00:00Z' }, 'model');
  assert.notEqual(older, otherEngine);
});
