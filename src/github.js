import { readJson, atomicWriteJson, withRetry } from './util.js';

export class GithubError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'GithubError';
    this.status = status;
  }
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const API_ROOT = 'https://api.github.com';

function isRetryable(error) {
  if (error instanceof GithubError) return RETRYABLE_STATUS.has(error.status);
  return true;
}

/**
 * A small read-only GitHub client.
 * Conditional requests keep label and repo metadata cheap (ETag cache on disk);
 * retries are bounded and logged by the caller. Nothing here writes to GitHub:
 * the crew only ever reads a repository.
 */
export function createGithubClient(config, { fetchImpl = globalThis.fetch, log = null } = {}) {
  const cache = readJson(config.paths.etags, {});
  let remaining = null;

  async function request(path) {
    const headers = {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': config.github.userAgent
    };
    if (config.github.token !== '') headers.authorization = `Bearer ${config.github.token}`;
    const cached = cache[path];
    if (cached?.etag) headers['if-none-match'] = cached.etag;

    const response = await fetchImpl(`${API_ROOT}${path}`, { headers });
    const budget = response.headers?.get?.('x-ratelimit-remaining');
    if (budget !== undefined && budget !== null) remaining = Number.parseInt(budget, 10);

    if (response.status === 304 && cached) return { data: cached.data, notModified: true };
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new GithubError(`GET ${path} returned ${response.status}: ${body.slice(0, 200)}`, response.status);
    }
    const data = await response.json();
    const etag = response.headers?.get?.('etag');
    if (etag) {
      cache[path] = { etag, data };
      atomicWriteJson(config.paths.etags, cache);
    }
    return { data, notModified: false };
  }

  async function get(path) {
    return withRetry(() => request(path), {
      attempts: 4,
      baseMs: 800,
      isRetryable,
      onRetry: ({ attempt, waitMs, error }) => log?.warn('github.retry', { path, attempt, waitMs, status: error.status ?? 0 })
    });
  }

  return {
    rateLimitRemaining: () => remaining,

    async repo(repo) {
      const { data } = await get(`/repos/${repo}`);
      return data;
    },

    async labels(repo) {
      const { data } = await get(`/repos/${repo}/labels?per_page=100`);
      return data;
    },

    async issue(repo, number) {
      const { data } = await get(`/repos/${repo}/issues/${number}`);
      return data;
    },

    /**
     * Issues touched since sinceIso, newest first. Pull requests are filtered out.
     * `pages` walks the pagination: the accuracy harness needs a wider window than
     * one page holds.
     */
    async issues(repo, { sinceIso, state = 'open', perPage = 50, pages = 1 } = {}) {
      const collected = [];
      for (let page = 1; page <= pages; page += 1) {
        const query = new URLSearchParams({ state, per_page: String(perPage), page: String(page), sort: 'updated', direction: 'desc' });
        if (sinceIso) query.set('since', sinceIso);
        const { data } = await get(`/repos/${repo}/issues?${query.toString()}`);
        const issuesOnly = data.filter((item) => item.pull_request === undefined);
        collected.push(...issuesOnly);
        if (data.length < perPage) break;
      }
      return collected;
    }
  };
}
