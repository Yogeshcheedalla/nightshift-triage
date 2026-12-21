import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { costOf, createSpendMeter } from '../src/spend.js';

const pricing = { inputPerMTok: 1, outputPerMTok: 4 };

test('costOf prices prompt and completion tokens', () => {
  const priced = costOf({ prompt_tokens: 1_000_000, completion_tokens: 500_000 }, pricing);
  assert.equal(priced.promptTokens, 1_000_000);
  assert.equal(priced.completionTokens, 500_000);
  assert.equal(priced.costUsd, 3);
});

test('costOf accepts the input/output naming some vendors use', () => {
  const priced = costOf({ input_tokens: 1_000_000, output_tokens: 0 }, pricing);
  assert.equal(priced.promptTokens, 1_000_000);
  assert.equal(priced.costUsd, 1);
});

test('costOf treats a missing usage block as zero', () => {
  assert.deepEqual(costOf(null, pricing), { promptTokens: 0, completionTokens: 0, costUsd: 0 });
});

test('the meter records a measured call and summarises it', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ns-spend-')), 'spend.jsonl');
  const meter = createSpendMeter({ file, pricing, modelId: 'test-model' });
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ usage: { prompt_tokens: 100, completion_tokens: 50 } }), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
  try {
    const response = await meter.measuredFetch('https://example.test/v1/chat/completions', { method: 'POST' });
    assert.equal(response.status, 200);
  } finally {
    globalThis.fetch = original;
  }
  const summary = meter.summary();
  assert.equal(summary.calls, 1);
  assert.equal(summary.promptTokens, 100);
  assert.equal(summary.completionTokens, 50);
  assert.ok(summary.costUsd > 0);
});
