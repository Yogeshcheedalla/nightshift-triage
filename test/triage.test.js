import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, heuristicDecision, parseDecision } from '../src/triage.js';
import { buildTaxonomy } from '../src/taxonomy.js';

const taxonomy = buildTaxonomy([
  { name: 'bug', description: 'Broken' },
  { name: 'enhancement', description: 'New feature' },
  { name: 'documentation', description: 'Docs' }
]);

const issue = {
  number: 42,
  title: 'Crash on empty body',
  body: 'The handler throws when the body is empty. Stack trace attached.',
  labels: [],
  comments: 1,
  author_association: 'NONE'
};

test('parses a plain JSON decision', () => {
  assert.equal(parseDecision('{"kind":"bug"}').kind, 'bug');
});

test('parses a decision wrapped in a code fence', () => {
  const fenced = ['```json', '{"kind":"docs"}', '```'].join('\n');
  assert.equal(parseDecision(fenced).kind, 'docs');
});

test('returns null for prose or broken JSON', () => {
  assert.equal(parseDecision('I think this is a bug'), null);
  assert.equal(parseDecision('{"kind":'), null);
  assert.equal(parseDecision(''), null);
  assert.equal(parseDecision(undefined), null);
});

test('the prompt names the allowed labels and the issue', () => {
  const prompt = buildPrompt({ repo: 'o/r', issue, taxonomy, neighbours: [{ number: 7, title: 'Other' }] });
  assert.match(prompt, /Allowed labels:/);
  assert.match(prompt, /- bug: Broken/);
  assert.match(prompt, /Issue #42/);
  assert.match(prompt, /#7 Other/);
});

test('the prompt truncates a huge body', () => {
  const prompt = buildPrompt({ repo: 'o/r', issue: { ...issue, body: 'x'.repeat(9000) }, taxonomy });
  assert.match(prompt, /truncated/);
});

test('the keyword baseline keeps kind and label consistent', () => {
  const decision = heuristicDecision(issue, taxonomy);
  assert.equal(decision.kind, 'bug');
  assert.deepEqual(decision.labels, ['bug']);
});

test('the keyword baseline falls back when the kind has no label', () => {
  const narrow = buildTaxonomy([{ name: 'bug', description: 'Broken' }]);
  const decision = heuristicDecision({ number: 1, title: 'Docs typo', body: 'x'.repeat(200) }, narrow);
  assert.equal(decision.kind, 'bug');
  assert.deepEqual(decision.labels, ['bug']);
});

test('the keyword baseline asks for information on a vague report', () => {
  const decision = heuristicDecision({ number: 2, title: 'Something is wrong', body: 'it broke' }, taxonomy);
  assert.equal(decision.needs_info, true);
  assert.ok(decision.confidence < 0.5);
});
