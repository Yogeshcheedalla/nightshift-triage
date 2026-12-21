#!/usr/bin/env node
/**
 * Accuracy, measured against what humans actually did.
 *
 * Samples issues the repository's own maintainers already labelled, runs the
 * crew's classifier on them, and scores the predicted kind against the kind the
 * human label implies. The keyword baseline runs on the same sample, so the
 * number for the model is always shown next to the number it has to beat.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { createRunLog } from '../src/log.js';
import { createGithubClient } from '../src/github.js';
import { buildTaxonomy, humanKind, KINDS } from '../src/taxonomy.js';
import { createEngine } from '../src/engine.js';
import { heuristicDecision } from '../src/triage.js';
import { percent, readJsonl, loadDotEnv } from '../src/util.js';

loadDotEnv();

const DAYS = Number(process.env.EVAL_DAYS ?? 120);
const LIMIT = Number(process.env.EVAL_LIMIT ?? 30);
// The repository's issue stream is mostly bugs, so a plain sample would flatter
// any classifier that answers "bug". Sample per kind instead and say so.
const PER_KIND = Number(process.env.EVAL_PER_KIND ?? 8);

function score(rows, key) {
  const decided = rows.filter((row) => row[key] !== null);
  const correct = decided.filter((row) => row[key] === row.human).length;
  const perKind = new Map();
  for (const kind of KINDS) {
    const tp = decided.filter((row) => row[key] === kind && row.human === kind).length;
    const predicted = decided.filter((row) => row[key] === kind).length;
    const actual = decided.filter((row) => row.human === kind).length;
    if (predicted === 0 && actual === 0) continue;
    perKind.set(kind, {
      precision: percent(tp, predicted),
      recall: percent(tp, actual),
      support: actual
    });
  }
  return { decided: decided.length, abstained: rows.length - decided.length, correct, accuracy: percent(correct, decided.length), perKind };
}

async function main() {
  const config = loadConfig();
  const log = createRunLog({ file: config.paths.log, jsonlFile: config.paths.logJsonl });
  const github = createGithubClient(config, { log });
  const engine = createEngine(config);
  const labels = await github.labels(config.targetRepo);
  const taxonomy = buildTaxonomy(labels, { limit: config.taxonomyLimit });

  const sinceIso = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const issues = await github.issues(config.targetRepo, { state: 'all', sinceIso, perPage: 100, pages: 4 });
  const byKind = new Map();
  for (const issue of issues) {
    const kind = humanKind(issue.labels.map((label) => label.name));
    if (kind === null) continue;
    const bucket = byKind.get(kind) ?? [];
    if (bucket.length < PER_KIND) {
      bucket.push(issue);
      byKind.set(kind, bucket);
    }
  }
  const labelled = [...byKind.values()].flat().slice(0, LIMIT);

  const spendBefore = readJsonl(config.paths.spend).filter((row) => row.corrupt === undefined).length;
  const rows = [];
  for (const issue of labelled) {
    const human = humanKind(issue.labels.map((label) => label.name));
    const baseline = heuristicDecision(issue, taxonomy).kind;
    let predicted = null;
    let error = null;
    try {
      const result = await engine.classify({
        repo: config.targetRepo,
        issue,
        taxonomy,
        neighbours: []
      });
      predicted = result.decision.kind;
    } catch (failure) {
      error = failure.message;
    }
    rows.push({
      issue: issue.number,
      title: issue.title,
      human,
      humanLabels: issue.labels.map((label) => label.name),
      model: predicted,
      baseline,
      error
    });
    log.info('eval.issue', { issue: issue.number, human, model: predicted ?? 'abstain', baseline });
  }

  const spendAfter = readJsonl(config.paths.spend).filter((row) => row.corrupt === undefined);
  const spent = spendAfter.slice(spendBefore);
  const cost = spent.reduce((sum, row) => sum + (row.costUsd ?? 0), 0);
  const tokens = spent.reduce((sum, row) => sum + (row.promptTokens ?? 0) + (row.completionTokens ?? 0), 0);

  const modelScore = score(rows, 'model');
  const baselineScore = score(rows, 'baseline');

  const lines = [];
  lines.push(`# Accuracy on ${config.targetRepo}`);
  lines.push('');
  lines.push(`Sample: ${rows.length} issues from the last ${DAYS} days that maintainers had already labelled, sampled evenly by kind (up to ${PER_KIND} per kind) because the raw issue stream is mostly bugs.`);
  lines.push(`The target is the kind the human label implies. Engine: ${engine.label}.`);
  lines.push('');
  lines.push('| Engine | Decided | Correct | Accuracy |');
  lines.push('| --- | --- | --- | --- |');
  lines.push(`| Crew classifier | ${modelScore.decided} | ${modelScore.correct} | ${modelScore.accuracy}% |`);
  lines.push(`| Keyword baseline | ${baselineScore.decided} | ${baselineScore.correct} | ${baselineScore.accuracy}% |`);
  lines.push('');
  lines.push(`Abstentions (no valid JSON decision): ${modelScore.abstained} of ${rows.length}.`);
  lines.push(`Cost of the run: $${cost.toFixed(6)} for ${tokens} tokens over ${spent.length} calls.`);
  lines.push('');
  lines.push('## Per kind (crew classifier)');
  lines.push('');
  lines.push('| Kind | Precision | Recall | Issues |');
  lines.push('| --- | --- | --- | --- |');
  for (const [kind, stats] of modelScore.perKind) {
    lines.push(`| ${kind} | ${stats.precision}% | ${stats.recall}% | ${stats.support} |`);
  }
  lines.push('');
  lines.push('## Per issue');
  lines.push('');
  lines.push('| Issue | Human | Crew | Baseline |');
  lines.push('| --- | --- | --- | --- |');
  for (const row of rows) {
    lines.push(`| [#${row.issue}](https://github.com/${config.targetRepo}/issues/${row.issue}) ${row.title.slice(0, 60)} | ${row.human} | ${row.model ?? 'abstain'} | ${row.baseline} |`);
  }
  lines.push('');

  const markdown = `${lines.join('\n')}\n`;
  writeFileSync(join(config.paths.reports, 'accuracy.md'), markdown);
  process.stdout.write(markdown);
}

main().catch((error) => {
  process.stderr.write(`evaluate failed: ${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
