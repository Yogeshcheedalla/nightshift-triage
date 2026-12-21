import { appendJsonl, readJsonl } from './util.js';

/** Price a vendor usage object against the configured list price. */
export function costOf(usage, pricing) {
  const promptTokens = usage?.prompt_tokens ?? usage?.input_tokens ?? 0;
  const completionTokens = usage?.completion_tokens ?? usage?.output_tokens ?? 0;
  const raw = (promptTokens / 1_000_000) * (pricing.inputPerMTok ?? 0)
    + (completionTokens / 1_000_000) * (pricing.outputPerMTok ?? 0);
  return {
    promptTokens,
    completionTokens,
    costUsd: Math.round(raw * 1_000_000) / 1_000_000
  };
}

/**
 * A fetch wrapper that measures every model call as it happens: tokens from the
 * vendor's own usage block, latency from the clock, cost from config/pricing.json.
 * Measured, not estimated.
 */
export function createSpendMeter({ file, pricing, modelId }) {
  async function measuredFetch(url, init) {
    const started = Date.now();
    const response = await globalThis.fetch(url, init);
    const latencyMs = Date.now() - started;
    let usage = null;
    try {
      usage = (await response.clone().json())?.usage ?? null;
    } catch {
      usage = null;
    }
    const priced = costOf(usage, pricing);
    appendJsonl(file, {
      at: new Date().toISOString(),
      model: modelId,
      status: response.status,
      latencyMs,
      ...priced
    });
    return response;
  }

  function summary() {
    const rows = readJsonl(file).filter((row) => row.corrupt === undefined);
    const total = rows.reduce((acc, row) => ({
      calls: acc.calls + 1,
      promptTokens: acc.promptTokens + (row.promptTokens ?? 0),
      completionTokens: acc.completionTokens + (row.completionTokens ?? 0),
      costUsd: acc.costUsd + (row.costUsd ?? 0),
      latencyMs: acc.latencyMs + (row.latencyMs ?? 0)
    }), { calls: 0, promptTokens: 0, completionTokens: 0, costUsd: 0, latencyMs: 0 });
    return {
      ...total,
      costUsd: Math.round(total.costUsd * 1_000_000) / 1_000_000,
      meanLatencyMs: total.calls === 0 ? 0 : Math.round(total.latencyMs / total.calls)
    };
  }

  return { file, measuredFetch, summary };
}
