#!/usr/bin/env node
/**
 * The night shift supervisor.
 *
 * It keeps a shift window on disk, runs sweeps inside it, and resumes any sweep
 * a previous process left half-finished. Kill it with SIGKILL and the next
 * process picks up from the last Omega checkpoint and the effects ledger.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describeEngine, loadConfig } from '../src/config.js';
import { createRunLog } from '../src/log.js';
import { openLedger } from '../src/ledger.js';
import { createGithubClient } from '../src/github.js';
import { buildTaxonomy } from '../src/taxonomy.js';
import { createEngine } from '../src/engine.js';
import { planSweep } from '../src/dispatch.js';
import { runSweep } from '../src/sweep.js';
import { atomicWriteJson, ensureDir, loadDotEnv, readJson, sleep } from '../src/util.js';

loadDotEnv();

const once = process.argv.includes('--once');
/**
 * A tick is the cron-shaped mode: start the process, run sweeps until the
 * budget is spent or the shift window closes, then exit cleanly. The next tick
 * starts cold and resumes from the checkpoint and the ledger.
 */
const budgetArg = process.argv.find((arg) => arg.startsWith('--budget-seconds='));
const budgetSeconds = once ? 1 : Number(budgetArg?.split('=')[1] ?? 0);
const tickMode = budgetSeconds > 0;
const HEARTBEAT_MS = 15_000;
const stop = { requested: false };
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stop.requested = true;
    process.stdout.write(`${new Date().toISOString()} INFO  shift.signal ${signal}: finishing the current step, then exiting\n`);
  });
}

function startShift(config, engine) {
  const now = Date.now();
  const shift = {
    startedAt: new Date(now).toISOString(),
    endsAt: new Date(now + config.shiftHours * 3_600_000).toISOString(),
    sweeps: 0,
    engine: engine.kind,
    repo: config.targetRepo
  };
  atomicWriteJson(config.paths.shift, shift);
  return shift;
}

async function main() {
  const config = loadConfig();
  for (const dir of [config.paths.state, config.paths.runs, config.paths.reports, config.paths.checkpoints, config.paths.sweeps]) {
    ensureDir(dir);
  }
  const log = createRunLog({ file: config.paths.log, jsonlFile: config.paths.logJsonl });
  const ledger = openLedger(config.paths.ledger);
  const engine = createEngine(config);
  const github = createGithubClient(config, { log });

  const shift = readJson(config.paths.shift, null) ?? startShift(config, engine);
  log.info('shift.boot', {
    repo: config.targetRepo,
    engine: describeEngine(config).label,
    pid: process.pid,
    endsAt: shift.endsAt,
    sweepsDone: shift.sweeps,
    ledgerDone: ledger.stats().done
  });

  const labelFixture = process.env.NIGHTSHIFT_TAXONOMY_FIXTURE;
  const repoLabels = labelFixture ? readJson(labelFixture, []) : await github.labels(config.targetRepo);
  const taxonomy = buildTaxonomy(repoLabels, { limit: config.taxonomyLimit });
  log.info('taxonomy', { labels: taxonomy.labels.map((label) => label.name).join('|') });

  const endAt = Date.parse(shift.endsAt);
  const budgetEndsAt = budgetSeconds > 0 ? Date.now() + budgetSeconds * 1000 : Number.POSITIVE_INFINITY;
  while (Date.now() < endAt && Date.now() < budgetEndsAt && !stop.requested) {
    const sweepId = shift.sweeps + 1;
    const snapshot = join(config.paths.sweeps, `sweep-${sweepId}.json`);
    let queue = [];
    const fixture = process.env.NIGHTSHIFT_QUEUE_FIXTURE;
    if (fixture) {
      queue = readJson(fixture, { queue: [] }).queue;
      atomicWriteJson(snapshot, { sweepId, at: new Date().toISOString(), queue, fixture: true });
      log.info('intake.fixture', { sweep: sweepId, queued: queue.length });
    } else if (existsSync(snapshot)) {
      queue = readJson(snapshot, { queue: [] }).queue;
      log.warn('sweep.snapshot.reuse', { sweep: sweepId, issues: queue.length });
    } else {
      queue = (await planSweep({ config, github, ledger, log, sweepId, engine: engine.kind })).queue;
    }

    if (queue.length === 0) {
      log.info('sweep.idle', { sweep: sweepId, note: 'nothing new since the last sweep' });
    } else {
      const startedAt = Date.now();
      try {
        const result = await runSweep({ config, log, ledger, taxonomy, engine, sweepId, queue });
        log.info('sweep.done', {
          sweep: sweepId,
          status: result?.status ?? 'unknown',
          issues: queue.length,
          ms: Date.now() - startedAt
        });
      } catch (error) {
        log.error('sweep.failed', { sweep: sweepId, issues: queue.length, message: error.message });
      }
    }

    shift.sweeps = sweepId;
    atomicWriteJson(config.paths.shift, shift);
    if (once) break;
    const remaining = Math.min(endAt, budgetEndsAt) - Date.now();
    if (remaining <= 0) break;
    // Inside a tick the pause is short: the tick ends anyway, so there is no point
    // sleeping away the whole budget. Heartbeats keep the log honest while it waits.
    const pause = Math.min(config.sweepPauseMs, tickMode ? 30_000 : Number.POSITIVE_INFINITY, remaining);
    for (let waited = 0; waited < pause; waited += HEARTBEAT_MS) {
      await sleep(Math.min(HEARTBEAT_MS, pause - waited));
      log.info('heartbeat', { sweep: shift.sweeps, waitedSeconds: Math.round((waited + HEARTBEAT_MS) / 1000), ledgerDone: ledger.stats().done });
    }
  }

  const minutes = Math.round((Date.now() - Date.parse(shift.startedAt)) / 60_000);
  log.info('shift.complete', {
    sweeps: shift.sweeps,
    minutes,
    ledger: ledger.stats(),
    stoppedEarly: stop.requested,
    reason: Date.now() >= endAt ? 'window closed' : 'tick budget spent'
  });
  // The runtime keeps timers alive after the last sweep, so a tick would hang
  // until the scheduler killed it. Exit on purpose once the log is written.
  process.exit(0);
}

main().catch((error) => {
  process.stderr.write(`shift failed: ${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
