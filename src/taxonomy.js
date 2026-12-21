const KIND_PATTERNS = [
  ['duplicate', /\bduplicate\b/i],
  ['security', /\bsecurity\b|vulnerab/i],
  ['bug', /\bbug\b|defect|regression/i],
  ['performance', /\bperf(ormance)?\b/i],
  ['docs', /\bdocs?\b|documentation/i],
  ['feature', /\bfeature\b|enhancement|request/i],
  ['question', /\bquestion\b|support|how[- ]to/i]
];

const IGNORED_LABEL = /^(stale|triage|needs (reproduction|info|triage)|wontfix|invalid|good first issue|help wanted|hacktoberfest|spam|no-issue-activity)$/i;

export const KINDS = ['bug', 'feature', 'docs', 'question', 'performance', 'security', 'duplicate', 'other'];
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'none'];

/** Which triage kind a repository label stands for, if any. */
export function kindOfLabel(name) {
  // "not bug" is a human's verdict, not a label the crew may use as a kind.
  if (/^not\b/i.test(name.trim())) return null;
  for (const [kind, pattern] of KIND_PATTERNS) {
    if (pattern.test(name)) return kind;
  }
  return null;
}

/** The kind a human triager assigned, read from the labels they applied. */
export function humanKind(labelNames) {
  const kinds = labelNames.map(kindOfLabel).filter((kind) => kind !== null);
  return kinds.length > 0 ? kinds[0] : null;
}

/**
 * The label vocabulary the crew may use, taken from the target repository so
 * the crew never invents a label that does not exist there.
 */
export function buildTaxonomy(repoLabels, { limit = 10 } = {}) {
  const usable = repoLabels
    .filter((label) => !IGNORED_LABEL.test(label.name))
    .filter((label) => !label.name.includes(':'))
    .filter((label) => !/^not\s/i.test(label.name))
    .map((label) => ({ name: label.name, description: label.description ?? '', kind: kindOfLabel(label.name) }));

  const ranked = [...usable].sort((left, right) => {
    const leftKind = left.kind === null ? 1 : 0;
    const rightKind = right.kind === null ? 1 : 0;
    if (leftKind !== rightKind) return leftKind - rightKind;
    const leftDescribed = left.description === '' ? 1 : 0;
    const rightDescribed = right.description === '' ? 1 : 0;
    if (leftDescribed !== rightDescribed) return leftDescribed - rightDescribed;
    return left.name.localeCompare(right.name);
  });

  const withKind = ranked.filter((label) => label.kind !== null);
  const withoutKind = ranked.filter((label) => label.kind === null && label.name.length <= 24);
  const labels = [...withKind, ...withoutKind.slice(0, Math.max(0, limit - withKind.length))].slice(0, limit);
  return {
    labels,
    names: new Set(labels.map((label) => label.name)),
    kinds: new Set(labels.map((label) => label.kind).filter((kind) => kind !== null))
  };
}

function asLabelList(value, taxonomy) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((name) => typeof name === 'string')
    .map((name) => name.trim())
    .filter((name) => name !== '' && taxonomy.names.has(name));
}

/**
 * The deterministic half of triage: a decision is either valid against the
 * repository's own vocabulary or it is rejected, whatever the model said.
 */
export function validateDecision(decision, taxonomy) {
  if (decision === null || typeof decision !== 'object') {
    return { ok: false, errors: ['decision is not an object'], decision: null };
  }
  const errors = [];
  if (!KINDS.includes(decision.kind)) errors.push(`kind ${decision.kind} is not a known triage kind`);
  if (!SEVERITIES.includes(decision.severity)) errors.push(`severity ${decision.severity} is not a known severity`);

  const labels = asLabelList(decision.labels, taxonomy);
  if (labels.length === 0) errors.push('no label from the repository vocabulary');

  const confidence = Number(decision.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) errors.push('confidence must be between 0 and 1');

  const rawDuplicate = decision.duplicate_of;
  const duplicateOf = rawDuplicate === null || rawDuplicate === undefined ? null : Number(rawDuplicate);
  if (duplicateOf !== null && !Number.isInteger(duplicateOf)) errors.push('duplicate_of must be an issue number or null');

  const rationale = typeof decision.rationale === 'string' ? decision.rationale.trim() : '';
  if (rationale.length < 10) errors.push('rationale is too short to review');

  if (errors.length > 0) return { ok: false, errors, decision: null };

  return {
    ok: true,
    errors: [],
    decision: {
      kind: decision.kind,
      severity: decision.severity,
      component: typeof decision.component === 'string' ? decision.component.slice(0, 40) : null,
      labels,
      needs_info: decision.needs_info === true,
      duplicate_of: duplicateOf,
      confidence: Math.round(confidence * 100) / 100,
      rationale: rationale.slice(0, 240)
    }
  };
}
