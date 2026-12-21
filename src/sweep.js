import { join } from 'node:path';
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  agent,
  agentStep,
  chatCompletionsModel,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep
} from '@future-agi/omega-core';
import { buildPrompt, classifierInstructions, heuristicDecision, parseDecision } from './triage.js';
import { validateDecision } from './taxonomy.js';
import { atomicWriteJson, readJson } from './util.js';
import { issueKey } from './ledger.js';

/** Crash harness: hang one step so a test can kill the process in the middle of a job. */
function maybeHang(issueNumber) {
  const target = process.env.NIGHTSHIFT_HANG_ON;
  if (target === undefined || target === '' || String(issueNumber) !== String(target)) return;
  // A step that never returns, like a vendor call that hangs. The process is killed from outside.
  return new Promise(() => setInterval(() => {}, 1_000));
}

/** Persist each Omega checkpoint before the next superstep starts. */
function checkpointSaver(file, log) {
  return (event) => {
    if (event.kind !== 'workflow.checkpointed') return;
    atomicWriteJson(file, { workflowRunId: event.workflowRunId, checkpoint: event.checkpoint });
    log.info('checkpoint', { phase: event.checkpoint.phase, superstep: event.checkpoint.superstep });
  };
}

function decisionTools({ repo, ledger, taxonomy, log, engine }) {
  const verify = tool({
    name: 'verify_decision',
    description: 'Check a classifier decision against the repository label vocabulary. Deterministic: no model, no judgement.',
    inputSchema: { issueNumber: 'number', decisionText: 'string' },
    execute: async ({ issueNumber, decisionText }) => {
      await maybeHang(issueNumber);
      const checked = validateDecision(parseDecision(String(decisionText ?? '')), taxonomy);
      if (!checked.ok) {
        log.warn('verify.rejected', { issue: issueNumber, errors: checked.errors.join('; ') });
        throw new Error(`decision for #${issueNumber} rejected: ${checked.errors.join('; ')}`);
      }
      log.info('verify.ok', { issue: issueNumber, kind: checked.decision.kind, labels: checked.decision.labels.join('|') });
      return JSON.stringify(checked.decision);
    }
  });

  const record = tool({
    name: 'record_decision',
    description: 'Write a verified decision to the append-only ledger under its idempotency key.',
    inputSchema: { issueNumber: 'number', decisionText: 'string', updatedAt: 'string' },
    execute: ({ issueNumber, decisionText, updatedAt }) => {
      const key = issueKey(repo, { number: issueNumber, updated_at: updatedAt }, engine.kind);
      const decision = JSON.parse(String(decisionText));
      const entry = ledger.record(key, { repo, issue: issueNumber, updatedAt, engine: engine.kind, decision });
      log.info('record', { issue: issueNumber, key, kind: decision.kind, severity: decision.severity });
      return JSON.stringify({ key, at: entry.at });
    }
  });

  return [verify, record];
}

function heuristicClassifyTool({ taxonomy, log }) {
  return tool({
    name: 'classify_issue',
    description: 'Classify one issue with the keyword baseline.',
    inputSchema: { issueNumber: 'number', title: 'string', body: 'string' },
    execute: async ({ issueNumber, title, body }) => {
      await maybeHang(issueNumber);
      const decision = heuristicDecision({ number: issueNumber, title, body }, taxonomy);
      log.info('classify.heuristic', { issue: issueNumber, kind: decision.kind });
      return JSON.stringify(decision);
    }
  });
}

/**
 * One sweep is one Omega workflow run: classify, verify, record, per issue.
 * Steps come from the sweep's queue snapshot, so a resumed run builds the same
 * graph and skips everything the checkpoint already finished.
 */
export function buildSweepWorkflow({ sweepId, queue, taxonomy, repo, engine, modelProvider }) {
  const steps = [inputStep()];
  for (const issue of queue) {
    if (engine.kind === 'model') {
      const classifier = agent({
        id: 'classifier',
        name: 'Triage classifier',
        instructions: classifierInstructions(),
        model: modelProvider.id,
        tools: []
      });
      const prompt = buildPrompt({ repo, issue, taxonomy, neighbours: issue.neighbours ?? [] });
      steps.push(agentStep(`classify_${issue.number}`, classifier, { input: prompt }));
    } else {
      steps.push(toolStep(`classify_${issue.number}`, 'classify_issue', {
        arguments: { issueNumber: issue.number, title: issue.title, body: issue.body ?? '' }
      }));
    }
    steps.push(toolStep(`verify_${issue.number}`, 'verify_decision', {
      arguments: { issueNumber: issue.number, decisionText: `{{nodes.classify_${issue.number}.content}}` },
      retry: { maxAttempts: 2, backoffMs: 250 }
    }));
    steps.push(toolStep(`record_${issue.number}`, 'record_decision', {
      arguments: {
        issueNumber: issue.number,
        decisionText: `{{nodes.verify_${issue.number}.content}}`,
        updatedAt: issue.updated_at
      }
    }));
  }
  steps.push(outputStep('summary'));

  return defineWorkflow({ id: `sweep-${sweepId}`, name: `Night shift sweep ${sweepId}`, steps }).workflow;
}

/**
 * Run or resume one sweep. A checkpoint left by a killed process is picked up
 * first, so a restart never re-classifies an issue the ledger already holds.
 */
export async function runSweep({ config, log, ledger, taxonomy, engine, sweepId, queue }) {
  const checkpointFile = join(config.paths.checkpoints, `sweep-${sweepId}.json`);
  const modelProvider = engine.kind === 'model'
    ? chatCompletionsModel({
      id: config.model.providerId,
      baseUrl: config.model.baseUrl,
      apiKey: config.model.apiKey,
      model: config.model.name,
      fetch: engine.spend.measuredFetch
    })
    : null;

  const tools = new ToolRegistry();
  const [verify, record] = decisionTools({ repo: config.targetRepo, ledger, taxonomy, log, engine });
  tools.register(verify);
  tools.register(record);
  const classifierAgent = modelProvider
    ? agent({
      id: 'classifier',
      name: 'Triage classifier',
      instructions: classifierInstructions(),
      model: modelProvider.id,
      tools: []
    })
    : null;
  if (engine.kind === 'heuristic') tools.register(heuristicClassifyTool({ taxonomy, log }));

  const providers = modelProvider ? new ProviderRegistry().register(modelProvider) : new ProviderRegistry();
  const runtime = new OmegaRuntime({ tools, providers });
  const runner = new AgentWorkflowRunner({
    runtime,
    agents: classifierAgent ? [classifierAgent] : [],
    onEvent: checkpointSaver(checkpointFile, log)
  });

  const workflow = buildSweepWorkflow({ sweepId, queue, taxonomy, repo: config.targetRepo, engine, modelProvider });

  const saved = readJson(checkpointFile, null);
  const next = saved?.checkpoint?.nextNodeIds;
  if (Array.isArray(next) && next.length > 0) {
    log.warn('sweep.resume', { sweep: sweepId, superstep: saved.checkpoint.superstep, next: next.join(',') });
    return runner.resume(workflow, { input: saved.checkpoint.state?.input ?? {} }, { checkpoint: saved.checkpoint });
  }
  log.info('sweep.start', { sweep: sweepId, issues: queue.length, engine: engine.kind });
  return runner.run(workflow, { input: { sweepId, issues: queue.map((issue) => issue.number) } });
}
