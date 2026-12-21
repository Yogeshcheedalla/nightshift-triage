import { appendJsonl, readJsonl } from './util.js';

/**
 * The append-only effects ledger. Every unit of finished work is recorded once
 * under an idempotency key, so a restarted process can tell what is already
 * done and skip it instead of repeating it.
 */
export function openLedger(file) {
  const entries = readJsonl(file).filter((entry) => entry.corrupt === undefined);
  const byKey = new Map();
  for (const entry of entries) byKey.set(entry.key, entry);

  return {
    file,
    size: () => entries.length,
    entries: () => entries.slice(),
    has: (key) => byKey.has(key) && byKey.get(key).status === 'done',
    get: (key) => byKey.get(key),
    /** Record a finished unit of work. The same key twice keeps the first result. */
    record(key, payload = {}) {
      const existing = byKey.get(key);
      if (existing && existing.status === 'done') return existing;
      const entry = { at: new Date().toISOString(), key, status: 'done', ...payload };
      appendJsonl(file, entry);
      entries.push(entry);
      byKey.set(key, entry);
      return entry;
    },
    /** Record an attempt that failed, so the retry budget is visible in the log. */
    recordFailure(key, payload = {}) {
      const entry = { at: new Date().toISOString(), key, status: 'failed', ...payload };
      appendJsonl(file, entry);
      entries.push(entry);
      byKey.set(key, entry);
      return entry;
    },
    stats() {
      const done = entries.filter((entry) => entry.status === 'done');
      const failed = entries.filter((entry) => entry.status === 'failed');
      return { total: entries.length, done: done.length, failed: failed.length };
    }
  };
}

/** The key for one issue at one revision: new activity makes it triageable again. */
export function issueKey(repo, issue) {
  return `triage:${repo}#${issue.number}@${issue.updated_at}`;
}
