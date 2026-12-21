import { agent, chatCompletionsModel, runAgent } from '@future-agi/omega-core';
import { buildPrompt, classifierInstructions, heuristicDecision, parseDecision } from './triage.js';
import { createSpendMeter } from './spend.js';

/** The text of a run, whichever field the runtime put it in. */
export function extractText(result) {
  if (typeof result === 'string') return result;
  if (result && typeof result.content === 'string') return result.content;
  if (result && typeof result.text === 'string') return result.text;
  if (result && typeof result.output === 'string') return result.output;
  return JSON.stringify(result ?? '');
}

function heuristicEngine() {
  return {
    kind: 'heuristic',
    label: 'keyword baseline (no model configured)',
    async classify({ issue, taxonomy }) {
      const started = Date.now();
      return {
        decision: heuristicDecision(issue, taxonomy),
        meta: { engine: 'heuristic', latencyMs: Date.now() - started }
      };
    }
  };
}

function modelEngine(config) {
  const spend = createSpendMeter({
    file: config.paths.spend,
    pricing: config.pricing,
    modelId: config.model.name
  });
  const provider = chatCompletionsModel({
    id: config.model.providerId,
    baseUrl: config.model.baseUrl,
    apiKey: config.model.apiKey,
    model: config.model.name,
    fetch: spend.measuredFetch
  });
  const spec = agent({
    id: 'classifier',
    name: 'Triage classifier',
    instructions: classifierInstructions(),
    model: config.model.providerId,
    tools: []
  });

  return {
    kind: 'model',
    label: `${config.model.providerId}:${config.model.name}`,
    spend,
    async classify({ repo, issue, taxonomy, neighbours }) {
      const started = Date.now();
      const prompt = buildPrompt({ repo, issue, taxonomy, neighbours });
      const result = await runAgent(spec, prompt, { providers: [provider] });
      const decision = parseDecision(extractText(result));
      if (decision === null) throw new Error('the model did not return a JSON decision');
      return {
        decision,
        meta: { engine: 'model', model: config.model.name, latencyMs: Date.now() - started }
      };
    }
  };
}

export function createEngine(config) {
  return config.model.baseUrl === '' ? heuristicEngine() : modelEngine(config);
}
