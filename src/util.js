import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

export function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Write JSON so a crash mid-write leaves the previous file intact. */
export function atomicWriteJson(file, value) {
  ensureDir(dirname(file));
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, file);
}

export function appendJsonl(file, value) {
  ensureDir(dirname(file));
  appendFileSync(file, `${JSON.stringify(value)}\n`);
}

export function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return { corrupt: line };
      }
    });
}

/**
 * Retry an async call with exponential backoff and full jitter.
 * Retries only what the caller marks retryable (default: every thrown error).
 */
export async function withRetry(fn, options = {}) {
  const attempts = options.attempts ?? 3;
  const baseMs = options.baseMs ?? 500;
  const maxMs = options.maxMs ?? 15_000;
  const isRetryable = options.isRetryable ?? (() => true);
  const onRetry = options.onRetry ?? (() => {});
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (attempt === attempts || !isRetryable(error)) break;
      const ceiling = Math.min(maxMs, baseMs * 2 ** (attempt - 1));
      const waitMs = Math.round(Math.random() * ceiling);
      onRetry({ attempt, waitMs, error });
      await sleep(waitMs);
    }
  }
  throw lastError;
}

export function percent(numerator, denominator) {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function truncate(text, limit) {
  const value = String(text ?? '');
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n\n[truncated: ${value.length - limit} characters removed]`;
}

/** Minimal .env loader: KEY=value lines, # comments, no dependencies. */
export function loadDotEnv(file = '.env', env = process.env) {
  if (!existsSync(file)) return false;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (env[key] === undefined) env[key] = value;
  }
  return true;
}
