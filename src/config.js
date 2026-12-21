import { join } from 'node:path';
import { readJson } from './util.js';

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env = process.env) {
  const targetRepo = (env.TARGET_REPO ?? 'honojs/hono').trim();
  if (!REPO_PATTERN.test(targetRepo)) {
    throw new Error(`TARGET_REPO must look like owner/name, received "${targetRepo}"`);
  }
  const home = env.NIGHTSHIFT_HOME ?? process.cwd();
  const pricing = readJson(env.PRICING_FILE ?? join(home, 'config', 'pricing.json'), {
    currency: 'USD',
    inputPerMTok: 0,
    outputPerMTok: 0
  });

  return {
    targetRepo,
    home,
    paths: {
      state: join(home, 'state'),
      runs: join(home, 'runs'),
      reports: join(home, 'reports'),
      ledger: join(home, 'runs', 'effects.jsonl'),
      checkpoints: join(home, 'state', 'checkpoints'),
      sweeps: join(home, 'runs', 'sweeps'),
      etags: join(home, 'state', 'etag-cache.json'),
      shift: join(home, 'state', 'shift.json'),
      log: join(home, 'runs', 'night-shift.log'),
      logJsonl: join(home, 'runs', 'night-shift.jsonl'),
      spend: join(home, 'runs', 'spend.jsonl')
    },
    maxIssuesPerSweep: positiveInt(env.MAX_ISSUES_PER_SWEEP, 6),
    sweepPauseMs: positiveInt(env.SWEEP_PAUSE_MS, 600_000),
    shiftHours: Number(env.SHIFT_HOURS ?? 6),
    taxonomyLimit: positiveInt(env.TAXONOMY_LIMIT, 10),
    lookbackHours: positiveInt(env.LOOKBACK_HOURS, 24),
    github: {
      token: env.GITHUB_TOKEN ?? '',
      userAgent: env.GITHUB_USER_AGENT ?? 'nightshift-triage'
    },
    model: {
      providerId: env.OMEGA_MODEL_PROVIDER_ID ?? 'primary',
      name: env.OMEGA_MODEL ?? 'gemini-2.5-flash',
      baseUrl: env.OMEGA_MODEL_BASE_URL ?? '',
      apiKey: env.OMEGA_MODEL_API_KEY ?? ''
    },
    pricing
  };
}

export function describeEngine(config) {
  if (config.model.baseUrl === '') return { engine: 'heuristic', label: 'keyword baseline (no model configured)' };
  return { engine: 'model', label: `${config.model.providerId}:${config.model.name}` };
}
