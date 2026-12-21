import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectFacts, renderReport, saveReport } from '../src/report.js';
import { openLedger } from '../src/ledger.js';
import { appendJsonl, atomicWriteJson } from '../src/util.js';

function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'ns-report-'));
  const config = {
    targetRepo: 'o/r',
    paths: {
      ledger: join(home, 'runs', 'effects.jsonl'),
      spend: join(home, 'runs', 'spend.jsonl'),
      logJsonl: join(home, 'runs', 'night-shift.jsonl'),
      shift: join(home, 'state', 'shift.json'),
      reports: join(home, 'reports')
    }
  };
  atomicWriteJson(config.paths.shift, { startedAt: '2026-12-21T18:00:00Z', endsAt: '2026-12-22T00:00:00Z', sweeps: 4, engine: 'model' });
  appendJsonl(config.paths.logJsonl, { at: '2026-12-22T00:00:00Z', event: 'sweep.done' });
  appendJsonl(config.paths.logJsonl, { at: '2026-12-21T18:00:00Z', event: 'github.retry' });
  appendJsonl(config.paths.spend, { promptTokens: 1000, completionTokens: 200, costUsd: 0.002, latencyMs: 400 });
  appendJsonl(config.paths.spend, { promptTokens: 500, completionTokens: 100, costUsd: 0.001, latencyMs: 600 });
  const ledger = openLedger(config.paths.ledger);
  ledger.record('k1', { issue: 1, engine: 'model', decision: { kind: 'bug', severity: 'high', labels: ['bug'], needs_info: false, duplicate_of: null, confidence: 0.9 } });
  ledger.record('k2', { issue: 2, engine: 'model', decision: { kind: 'docs', severity: 'low', labels: ['documentation'], needs_info: true, duplicate_of: null, confidence: 0.3 } });
  ledger.recordFailure('k3', { issue: 3, engine: 'model', message: 'rejected' });
  return { config, ledger };
}

test('facts are computed from the ledger and the run logs', () => {
  const { config, ledger } = fixture();
  const facts = collectFacts({ config, ledger });
  assert.equal(facts.issues, 2);
  assert.equal(facts.failed, 1);
  assert.equal(facts.modelCalls, 2);
  assert.equal(facts.promptTokens, 1500);
  assert.equal(facts.costUsd, 0.003);
  assert.equal(facts.meanLatencyMs, 500);
  assert.equal(facts.needsInfo, 1);
  assert.equal(facts.lowConfidence, 1);
  assert.equal(facts.retries, 1);
});

test('the report renders the sections a maintainer reads', () => {
  const { config, ledger } = fixture();
  const facts = collectFacts({ config, ledger });
  const drift = [
    { issue: 1, title: 'One', state: 'open', stillOpen: true, labelsNow: ['bug'], changedSinceTriage: false, agreed: true, decidedKind: 'bug', url: 'https://example.test/1' },
    { issue: 2, title: 'Two', state: 'open', stillOpen: true, labelsNow: [], changedSinceTriage: true, agreed: false, decidedKind: 'docs', url: 'https://example.test/2' }
  ];
  const markdown = renderReport(facts, drift, 'Short narrative.');
  assert.match(markdown, /# Night shift report/);
  assert.match(markdown, /Short narrative\./);
  assert.match(markdown, /Needs you/);
  assert.match(markdown, /#2/);
  assert.match(markdown, /Agreement with the labels humans hold: 50%/);
});

test('the report is written to the reports folder', () => {
  const { config, ledger } = fixture();
  const facts = collectFacts({ config, ledger });
  const saved = saveReport(config, facts, '# Report\n');
  assert.ok(saved.markdownFile.endsWith('morning-2026-12-21.md'));
  assert.ok(saved.jsonFile.endsWith('morning-2026-12-21.json'));
});

test('the drift check compares the ledger against the repository now', async () => {
  const { config, ledger } = fixture();
  const github = {
    issue: async (repo, number) => ({
      number,
      title: `Issue ${number}`,
      state: 'open',
      updated_at: '2026-12-22T01:00:00Z',
      labels: number === 1 ? [{ name: 'bug' }] : [],
      html_url: `https://example.test/${number}`
    })
  };
  const log = { info: () => {}, warn: () => {} };
  const { driftCheck } = await import('../src/report.js');
  const rows = await driftCheck({ config, github, ledger, log });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].agreed, true);
  assert.equal(rows[0].changedSinceTriage, true);
  assert.equal(rows[1].agreed, false);
});

test('a failing lookup is recorded instead of thrown', async () => {
  const { config, ledger } = fixture();
  const github = { issue: async () => { throw new Error('gone'); } };
  const log = { info: () => {}, warn: () => {} };
  const { driftCheck } = await import('../src/report.js');
  const rows = await driftCheck({ config, github, ledger, log });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].error, 'gone');
});
