import { join } from 'node:path';
import { issueKey } from './ledger.js';
import { atomicWriteJson } from './util.js';

function toQueueItem(issue) {
  return {
    number: issue.number,
    title: issue.title,
    body: issue.body ?? '',
    updated_at: issue.updated_at,
    labels: (issue.labels ?? []).map((label) => ({ name: label.name })),
    author_association: issue.author_association ?? 'NONE',
    comments: issue.comments ?? 0,
    url: issue.html_url
  };
}

/**
 * Intake. Pulls what changed since the last sweep, drops anything the ledger
 * already holds (the idempotency key includes the issue revision), and takes a
 * bounded slice so one noisy hour cannot blow the night's budget.
 */
export async function planSweep({ config, github, ledger, log, sweepId, engine = 'any' }) {
  const sinceIso = new Date(Date.now() - config.lookbackHours * 3_600_000).toISOString();
  const issues = await github.issues(config.targetRepo, { sinceIso, perPage: 50 });
  const fresh = issues.filter((issue) => !ledger.has(issueKey(config.targetRepo, issue, engine)));
  const queue = fresh.slice(0, config.maxIssuesPerSweep).map(toQueueItem);
  const neighbours = issues
    .slice(0, 20)
    .map((issue) => ({ number: issue.number, title: issue.title }));
  for (const item of queue) item.neighbours = neighbours.filter((other) => other.number !== item.number);

  const snapshot = join(config.paths.sweeps, `sweep-${sweepId}.json`);
  atomicWriteJson(snapshot, { sweepId, at: new Date().toISOString(), sinceIso, queue, snapshot });

  log.info('intake', {
    sweep: sweepId,
    seen: issues.length,
    queued: queue.length,
    alreadyDone: issues.length - fresh.length
  });
  return { queue, seen: issues.length, snapshot };
}
