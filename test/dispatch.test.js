import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planSweep } from '../src/dispatch.js';
import { openLedger, issueKey } from '../src/ledger.js';

function fixture({ issues, alreadyDone = [] }) {
  const home = mkdtempSync(join(tmpdir(), 'ns-dispatch-'));
  const config = {
    targetRepo: 'o/r',
    lookbackHours: 24,
    maxIssuesPerSweep: 2,
    paths: { sweeps: join(home, 'runs', 'sweeps'), ledger: join(home, 'runs', 'effects.jsonl') }
  };
  const ledger = openLedger(config.paths.ledger);
  for (const issue of alreadyDone) ledger.record(issueKey('o/r', issue), { issue: issue.number });
  const github = { issues: async () => issues };
  const log = { info: () => {}, warn: () => {} };
  return { config, ledger, github, log };
}

const issue = (number, updated = '2026-12-21T00:00:00Z') => ({
  number,
  title: `Issue ${number}`,
  body: 'body',
  updated_at: updated,
  labels: [],
  comments: 0,
  author_association: 'NONE',
  html_url: `https://example.test/${number}`
});

test('takes a bounded slice of new issues', async () => {
  const f = fixture({ issues: [issue(1), issue(2), issue(3)] });
  const { queue, seen } = await planSweep({ ...f, sweepId: 1 });
  assert.equal(seen, 3);
  assert.equal(queue.length, 2);
  assert.deepEqual(queue.map((item) => item.number), [1, 2]);
});

test('skips issues the ledger already holds', async () => {
  const f = fixture({ issues: [issue(1), issue(2)], alreadyDone: [issue(1)] });
  const { queue } = await planSweep({ ...f, sweepId: 2 });
  assert.deepEqual(queue.map((item) => item.number), [2]);
});

test('an issue with new activity is triageable again', async () => {
  const f = fixture({ issues: [issue(1, '2026-12-21T05:00:00Z')], alreadyDone: [issue(1, '2026-12-21T00:00:00Z')] });
  const { queue } = await planSweep({ ...f, sweepId: 3 });
  assert.deepEqual(queue.map((item) => item.number), [1]);
});

test('each queued issue carries neighbours for duplicate detection', async () => {
  const f = fixture({ issues: [issue(1), issue(2)] });
  const { queue } = await planSweep({ ...f, sweepId: 4 });
  assert.deepEqual(queue[0].neighbours.map((other) => other.number), [2]);
});
