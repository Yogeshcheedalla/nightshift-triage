import { truncate } from './util.js';

const SYSTEM = [
  'You triage GitHub issues for a maintainer who is asleep.',
  'You return one JSON object and nothing else: no prose, no markdown fence.',
  'The object has exactly these keys:',
  '  kind: one of bug, feature, docs, question, performance, security, duplicate, other',
  '  severity: one of critical, high, medium, low, none',
  '  component: a short area name from the issue, or null',
  '  labels: 1 to 3 labels, each copied exactly from the allowed list',
  '  needs_info: true when the issue cannot be actioned without a reply from the author',
  '  duplicate_of: an issue number from the recent issues list, or null',
  '  confidence: a number between 0 and 1',
  '  rationale: one sentence, at most 30 words, saying what in the issue decided it',
  'Rules: never invent a label that is not in the allowed list. Judge only from the issue text.',
  'If the report is too vague to classify, say so with low confidence and needs_info true.'
].join('\n');

export function classifierInstructions() {
  return SYSTEM;
}

export function buildPrompt({ repo, issue, taxonomy, neighbours = [] }) {
  const allowed = taxonomy.labels
    .map((label) => (label.description === '' ? `- ${label.name}` : `- ${label.name}: ${label.description}`))
    .join('\n');
  const existing = issue.labels.map((label) => label.name).join(', ');
  const near = neighbours
    .map((other) => `- #${other.number} ${other.title}`)
    .join('\n');

  return [
    `Repository: ${repo}`,
    `Allowed labels:\n${allowed}`,
    '',
    `Issue #${issue.number}`,
    `Title: ${issue.title}`,
    `Author association: ${issue.author_association ?? 'unknown'}`,
    `Comments: ${issue.comments ?? 0}`,
    `Labels already applied by humans: ${existing === '' ? 'none' : existing}`,
    near === '' ? 'No recently opened issues to compare against.' : `Recently opened issues (possible duplicates):\n${near}`,
    '',
    'Issue body:',
    truncate(issue.body ?? '', 6000),
    '',
    'Return the JSON object now.'
  ].join('\n');
}

/** Pull the JSON object out of a model reply, tolerating fences and stray prose. */
export function parseDecision(text) {
  if (typeof text !== 'string' || text.trim() === '') return null;
  const withoutFence = text.replace(/```(?:json)?/gi, '');
  const start = withoutFence.indexOf('{');
  const end = withoutFence.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(withoutFence.slice(start, end + 1));
  } catch {
    return null;
  }
}

const HEURISTICS = [
  ['security', /\b(cve|vulnerab|xss|csrf|injection|security)\b/i],
  ['bug', /\b(bug|error|crash|fails?|broken|exception|stack ?trace|regression|does not work|doesn't work)\b/i],
  ['docs', /\b(docs?|documentation|readme|typo|example)\b/i],
  ['feature', /\b(feature|enhancement|would be nice|support for|add support|request)\b/i],
  ['question', /\b(how (do|can) i|question|is it possible|help)\b/i],
  ['performance', /\b(slow|performance|memory|latency|benchmark)\b/i]
];

function firstMatchingKind(text) {
  for (const [kind, pattern] of HEURISTICS) {
    if (pattern.test(text)) return kind;
  }
  return 'other';
}

/** Keep the label and the kind consistent: the label the crew picks decides the kind. */
function labelForKind(kind, taxonomy) {
  const exact = taxonomy.labels.find((label) => label.kind === kind);
  if (exact) return { kind, label: exact.name };
  const fallback = taxonomy.labels.find((label) => label.kind !== null);
  if (fallback) return { kind: fallback.kind, label: fallback.name };
  return { kind: 'other', label: taxonomy.labels[0].name };
}

/**
 * The keyword baseline. It is what the crew falls back to when no model is
 * configured, and it is the floor the model has to beat in the accuracy report.
 */
export function heuristicDecision(issue, taxonomy) {
  const text = `${issue.title}\n${issue.body ?? ''}`;
  const guessed = firstMatchingKind(text);
  const picked = labelForKind(guessed, taxonomy);
  const vague = (issue.body ?? '').length < 120;
  const urgent = /\b(data loss|security|crash(es)? on start|production)\b/i.test(text);
  return {
    kind: picked.kind,
    severity: urgent ? 'high' : vague ? 'low' : 'medium',
    component: null,
    labels: [picked.label],
    needs_info: vague,
    duplicate_of: null,
    confidence: vague ? 0.3 : 0.45,
    rationale: `Keyword baseline matched ${picked.kind} in the title or body.`
  };
}
