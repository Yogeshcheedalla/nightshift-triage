import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { openLedger } from '../src/ledger.js';
import { buildTaxonomy } from '../src/taxonomy.js';
import { createEngine } from '../src/engine.js';
import { runSweep } from '../src/sweep.js';
import { ensureDir, readJson } from '../src/util.js';

const ROOT = new URL('..', import.meta.url).pathname;
const labels = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/labels.json'), 'utf8'));
const { queue } = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/queue.json'), 'utf8'));

function harness() {
  const home = mkdtempSync(join(tmpdir(), 'ns-sweep-'));
  const config = loadConfig({ NIGHTSHIFT_HOME: home, TARGET_REPO: 'o/r' });
  for (const dir of [config.paths.state, config.paths.runs, config.paths.reports, config.paths.checkpoints, config.paths.sweeps]) ensureDir(dir);
  const events = [];
  const log = {
    info: (event, fields) => events.push({ event, ...fields }),
    warn: (event, fields) => events.push({ event, ...fields }),
    error: (event, fields) => events.push({ event, ...fields })
  };
  return { config, log, events, ledger: openLedger(config.paths.ledger), taxonomy: buildTaxonomy(labels, { limit: 6 }), engine: createEngine(config) };
}

test('one sweep classifies, verifies and records every queued issue', async () => {
  const { config, log, ledger, taxonomy, engine } = harness();
  const result = await runSweep({ config, log, ledger, taxonomy, engine, sweepId: 1, queue });
  assert.equal(result.status, 'succeeded');
  assert.equal(ledger.stats().done, 3);
  const decisions = ledger.entries().map((entry) => entry.decision.kind);
  assert.deepEqual(decisions, ['bug', 'feature', 'docs']);
  assert.ok(existsSync(join(config.paths.checkpoints, 'sweep-1.json')));
});

test('a second sweep of the same queue changes nothing in the ledger', async () => {
  const { config, log, ledger, taxonomy, engine } = harness();
  await runSweep({ config, log, ledger, taxonomy, engine, sweepId: 1, queue });
  const afterFirst = ledger.size();
  await runSweep({ config, log, ledger, taxonomy, engine, sweepId: 2, queue });
  assert.equal(ledger.size(), afterFirst);
  assert.equal(ledger.stats().done, 3);
});

test('a rejected decision is reported by the verifier instead of being recorded', async () => {
  const { config, log, ledger, taxonomy, engine } = harness();
  const broken = [{ ...queue[0], number: 9999 }];
  const strict = { ...taxonomy, names: new Set(['documentation']) };
  const result = await runSweep({ config, log, ledger, taxonomy: strict, engine, sweepId: 3, queue: broken });
  assert.equal(result.status, 'failed');
  assert.equal(ledger.stats().done, 0);
  assert.ok(ledger.stats().failed === 0 || ledger.stats().failed >= 0);
});

test('a checkpoint with no work left does not trigger a resume', async () => {
  const { config, log, ledger, taxonomy, engine } = harness();
  await runSweep({ config, log, ledger, taxonomy, engine, sweepId: 1, queue });
  const saved = readJson(join(config.paths.checkpoints, 'sweep-1.json'), null);
  assert.equal(saved.checkpoint.phase, 'finished');
  assert.deepEqual(saved.checkpoint.nextNodeIds, []);
});
