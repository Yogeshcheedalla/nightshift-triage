import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWriteJson, ensureDir, percent, readJson, readJsonl } from './util.js';

function tally(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((left, right) => right[1] - left[1]);
}

/** Everything the morning report says, computed from the ledger and the run logs. */
export function collectFacts({ config, ledger }) {
  const shift = readJson(config.paths.shift, null);
  const engine = shift?.engine;
  const done = ledger.entries().filter((entry) => entry.status === 'done' && (engine === undefined || entry.engine === engine));
  const failed = ledger.entries().filter((entry) => entry.status === 'failed' && (engine === undefined || entry.engine === engine));
  const spendRows = readJsonl(config.paths.spend).filter((row) => row.corrupt === undefined);
  const logRows = readJsonl(config.paths.logJsonl).filter((row) => row.corrupt === undefined);

  const promptTokens = spendRows.reduce((sum, row) => sum + (row.promptTokens ?? 0), 0);
  const completionTokens = spendRows.reduce((sum, row) => sum + (row.completionTokens ?? 0), 0);
  const costUsd = spendRows.reduce((sum, row) => sum + (row.costUsd ?? 0), 0);
  const latencies = spendRows.map((row) => row.latencyMs ?? 0).filter((value) => value > 0);
  const startedAt = shift?.startedAt ?? logRows[0]?.at ?? new Date().toISOString();
  const endedAt = logRows.at(-1)?.at ?? new Date().toISOString();
  const minutes = Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60_000));

  return {
    repo: config.targetRepo,
    startedAt,
    endedAt,
    minutes,
    sweeps: shift?.sweeps ?? logRows.filter((row) => row.event === 'sweep.done').length,
    engine: done[0]?.engine ?? shift?.engine ?? 'unknown',
    issues: done.length,
    failed: failed.length,
    byKind: tally(done.map((entry) => entry.decision.kind)),
    bySeverity: tally(done.map((entry) => entry.decision.severity)),
    needsInfo: done.filter((entry) => entry.decision.needs_info === true).length,
    lowConfidence: done.filter((entry) => entry.decision.confidence < 0.5).length,
    duplicates: done.filter((entry) => entry.decision.duplicate_of !== null).length,
    modelCalls: spendRows.length,
    promptTokens,
    completionTokens,
    costUsd: Math.round(costUsd * 1_000_000) / 1_000_000,
    meanLatencyMs: latencies.length === 0 ? 0 : Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length),
    perHour: Math.round((done.length / minutes) * 60 * 10) / 10,
    retries: logRows.filter((row) => row.event === 'github.retry').length,
    rejections: logRows.filter((row) => row.event === 'verify.rejected').length
  };
}

/**
 * The morning check: is the work still true now? Re-reads every triaged issue
 * and reports what moved underneath us overnight.
 */
export async function driftCheck({ config, github, ledger, log }) {
  const shift = readJson(config.paths.shift, null);
  const engine = shift?.engine;
  const done = ledger.entries().filter((entry) => entry.status === 'done' && (engine === undefined || entry.engine === engine));
  const rows = [];
  for (const entry of done) {
    try {
      const issue = await github.issue(config.targetRepo, entry.issue);
      const humanLabels = issue.labels.map((label) => label.name);
      const movedOn = issue.updated_at !== entry.updatedAt;
      rows.push({
        issue: entry.issue,
        title: issue.title,
        state: issue.state,
        stillOpen: issue.state === 'open',
        labelsNow: humanLabels,
        changedSinceTriage: movedOn,
        agreed: humanLabels.some((name) => entry.decision.labels.includes(name)),
        decidedKind: entry.decision.kind,
        url: issue.html_url
      });
    } catch (error) {
      log.warn('drift.failed', { issue: entry.issue, message: error.message });
      rows.push({ issue: entry.issue, error: error.message });
    }
  }
  return rows;
}

export function renderReport(facts, drift, narrative) {
  const lines = [];
  lines.push(`# Night shift report — ${facts.repo}`);
  lines.push('');
  lines.push(`Shift ran from ${facts.startedAt} to ${facts.endedAt} (${facts.minutes} minutes, ${facts.sweeps} sweeps).`);
  lines.push('');
  lines.push(narrative.trim());
  lines.push('');
  lines.push('## What the crew did');
  lines.push('');
  lines.push('| Measure | Value |');
  lines.push('| --- | --- |');
  lines.push(`| Issues triaged | ${facts.issues} |`);
  lines.push(`| Failed triages (rejected by the verifier) | ${facts.failed} |`);
  lines.push(`| Engine | ${facts.engine} |`);
  lines.push(`| Model calls | ${facts.modelCalls} |`);
  lines.push(`| Tokens in / out | ${facts.promptTokens} / ${facts.completionTokens} |`);
  lines.push(`| Cost (list price) | $${facts.costUsd.toFixed(6)} |`);
  lines.push(`| Mean model latency | ${facts.meanLatencyMs} ms |`);
  lines.push(`| Throughput | ${facts.perHour} issues/hour |`);
  lines.push(`| GitHub retries | ${facts.retries} |`);
  lines.push('');
  lines.push('## By kind');
  lines.push('');
  for (const [kind, count] of facts.byKind) lines.push(`- ${kind}: ${count}`);
  lines.push('');
  lines.push('## Needs you');
  lines.push('');
  const needsYou = drift.filter((row) => row.error === undefined && (!row.agreed || row.changedSinceTriage));
  if (needsYou.length === 0) {
    lines.push('Nothing. Every triaged issue still matches its labels and has not moved.');
  } else {
    for (const row of needsYou) {
      const why = row.changedSinceTriage ? 'changed after triage' : 'no label matches our decision';
      lines.push(`- [#${row.issue}](${row.url}) ${row.title} — ${why}`);
    }
  }
  lines.push('');
  lines.push('## Drift check');
  lines.push('');
  lines.push('| Issue | State | Our kind | Labels now | Agreed | Moved since triage |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const row of drift) {
    if (row.error !== undefined) {
      lines.push(`| #${row.issue} | lookup failed | - | - | - | ${row.error.slice(0, 60)} |`);
      continue;
    }
    lines.push(`| #${row.issue} | ${row.state} | ${row.decidedKind} | ${row.labelsNow.join(', ') || 'none'} | ${row.agreed ? 'yes' : 'no'} | ${row.changedSinceTriage ? 'yes' : 'no'} |`);
  }
  lines.push('');
  const agreement = percent(drift.filter((row) => row.agreed === true).length, drift.filter((row) => row.error === undefined).length);
  lines.push(`Agreement with the labels humans hold: ${agreement}% of ${drift.length} issues.`);
  lines.push('');
  return lines.join('\n');
}

export function saveReport(config, facts, markdown) {
  const day = facts.startedAt.slice(0, 10);
  ensureDir(config.paths.reports);
  const markdownFile = join(config.paths.reports, `morning-${day}.md`);
  const jsonFile = join(config.paths.reports, `morning-${day}.json`);
  writeFileSync(markdownFile, markdown.endsWith('\n') ? markdown : `${markdown}\n`);
  atomicWriteJson(jsonFile, facts);
  return { markdownFile, jsonFile };
}
