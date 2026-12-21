import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTaxonomy, humanKind, kindOfLabel, validateDecision } from '../src/taxonomy.js';

const labels = [
  { name: 'bug', description: 'Something is broken' },
  { name: 'enhancement', description: 'New feature' },
  { name: 'documentation', description: 'Docs' },
  { name: 'not bug', description: 'A human decided it is not a bug' },
  { name: 'ai:evaluate', description: 'Internal' },
  { name: 'stale', description: 'No activity' },
  { name: 'need reproduction', description: 'Waiting for a reproduction' }
];

const taxonomy = buildTaxonomy(labels, { limit: 6 });

test('maps repository labels to kinds', () => {
  assert.equal(kindOfLabel('bug'), 'bug');
  assert.equal(kindOfLabel('type: bug'), 'bug');
  assert.equal(kindOfLabel('documentation'), 'docs');
  assert.equal(kindOfLabel('perf'), 'performance');
  assert.equal(kindOfLabel('unrelated'), null);
});

test('a negated label is never a kind', () => {
  assert.equal(kindOfLabel('not bug'), null);
});

test('humanKind reads the kind out of applied labels', () => {
  assert.equal(humanKind(['bug', 'p2']), 'bug');
  assert.equal(humanKind(['stale']), null);
  assert.equal(humanKind([]), null);
});

test('the taxonomy keeps kind labels and drops internal ones', () => {
  const names = taxonomy.labels.map((label) => label.name);
  assert.ok(names.includes('bug'));
  assert.ok(names.includes('documentation'));
  assert.ok(!names.includes('stale'));
  assert.ok(!names.includes('ai:evaluate'));
  assert.ok(!names.includes('not bug'));
});

test('a valid decision passes', () => {
  const result = validateDecision({
    kind: 'bug',
    severity: 'high',
    component: 'router',
    labels: ['bug'],
    needs_info: false,
    duplicate_of: 12,
    confidence: 0.8,
    rationale: 'The stack trace points at the router middleware.'
  }, taxonomy);
  assert.equal(result.ok, true);
  assert.deepEqual(result.decision.labels, ['bug']);
  assert.equal(result.decision.duplicate_of, 12);
});

test('a decision with an invented label is rejected', () => {
  const result = validateDecision({ kind: 'bug', severity: 'low', labels: ['made-up'], confidence: 0.5, rationale: 'Looks like a bug to me.' }, taxonomy);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /no label/);
});

test('bad kind, severity, confidence and rationale are each reported', () => {
  const result = validateDecision({ kind: 'chore', severity: 'urgent', labels: ['bug'], confidence: 4, rationale: 'short' }, taxonomy);
  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 4);
});

test('a non object decision is rejected without throwing', () => {
  assert.equal(validateDecision(null, taxonomy).ok, false);
  assert.equal(validateDecision('text', taxonomy).ok, false);
});
