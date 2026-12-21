import { appendFileSync } from 'node:fs';
import { appendJsonl, ensureDir } from './util.js';
import { dirname } from 'node:path';

/**
 * The judge-facing run log: one human-readable line per step, plus the same
 * records as JSONL so the morning report can compute numbers from them.
 */
export function createRunLog({ file, jsonlFile }) {
  ensureDir(dirname(file));
  ensureDir(dirname(jsonlFile));
  const startedAt = new Date();

  function write(level, event, fields = {}) {
    const at = new Date();
    const flat = Object.entries(fields)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
      .join(' ');
    const suffix = flat === '' ? '' : ` ${flat}`;
    appendFileSync(file, `${at.toISOString()} ${level.padEnd(5)} ${event}${suffix}\n`);
    appendJsonl(jsonlFile, { at: at.toISOString(), level, event, ...fields });
  }

  return {
    file,
    startedAt,
    info: (event, fields) => write('INFO', event, fields),
    warn: (event, fields) => write('WARN', event, fields),
    error: (event, fields) => write('ERROR', event, fields),
    elapsedSeconds: () => Math.round((Date.now() - startedAt.getTime()) / 1000)
  };
}
