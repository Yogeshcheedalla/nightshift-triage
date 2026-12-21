import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeEngine, loadConfig } from '../src/config.js';

const home = () => mkdtempSync(join(tmpdir(), 'ns-config-'));

test('defaults are usable without any environment', () => {
  const config = loadConfig({ NIGHTSHIFT_HOME: home() });
  assert.equal(config.targetRepo, 'honojs/hono');
  assert.equal(config.maxIssuesPerSweep, 6);
  assert.equal(config.shiftHours, 6);
  assert.ok(config.paths.log.endsWith('runs/night-shift.log'));
});

test('a malformed repository name is refused', () => {
  assert.throws(() => loadConfig({ TARGET_REPO: 'not-a-repo' }), /owner\/name/);
});

test('numbers are read and nonsense falls back', () => {
  const config = loadConfig({ NIGHTSHIFT_HOME: home(), MAX_ISSUES_PER_SWEEP: '3', SWEEP_PAUSE_MS: 'nope' });
  assert.equal(config.maxIssuesPerSweep, 3);
  assert.equal(config.sweepPauseMs, 600_000);
});

test('pricing comes from the pricing file', () => {
  const dir = home();
  mkdirSync(join(dir, 'config'), { recursive: true });
  writeFileSync(join(dir, 'config', 'pricing.json'), JSON.stringify({ inputPerMTok: 2, outputPerMTok: 8 }));
  const config = loadConfig({ NIGHTSHIFT_HOME: dir });
  assert.equal(config.pricing.inputPerMTok, 2);
});

test('the engine description names the model only when one is configured', () => {
  assert.equal(describeEngine(loadConfig({ NIGHTSHIFT_HOME: home() })).engine, 'heuristic');
  const withModel = loadConfig({ NIGHTSHIFT_HOME: home(), OMEGA_MODEL_BASE_URL: 'https://example.test/v1', OMEGA_MODEL: 'm' });
  assert.equal(describeEngine(withModel).engine, 'model');
});
