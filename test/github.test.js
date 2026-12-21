import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGithubClient, GithubError } from '../src/github.js';

function config() {
  const home = mkdtempSync(join(tmpdir(), 'ns-github-'));
  return {
    targetRepo: 'o/r',
    paths: { etags: join(home, 'etag-cache.json') },
    github: { token: '', userAgent: 'test-agent' }
  };
}

const json = (body, headers = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });

test('reads labels and keeps an etag for the next call', async () => {
  let seenConditional = false;
  const fetchImpl = async (url, init) => {
    if (init.headers['if-none-match']) {
      seenConditional = true;
      return new Response(null, { status: 304 });
    }
    return json([{ name: 'bug' }], { etag: 'W/"abc"' });
  };
  const client = createGithubClient(config(), { fetchImpl });
  const labels = await client.labels('o/r');
  assert.equal(labels[0].name, 'bug');
  const cached = await client.labels('o/r');
  assert.equal(cached[0].name, 'bug');
  assert.equal(seenConditional, true);
});

test('sends the token only when one is configured', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push(init.headers.authorization);
    return json({});
  };
  const withoutToken = config();
  await createGithubClient(withoutToken, { fetchImpl }).repo('o/r');
  const withToken = config();
  withToken.github.token = 'secret';
  await createGithubClient(withToken, { fetchImpl }).repo('o/r');
  assert.equal(seen[0], undefined);
  assert.equal(seen[1], 'Bearer secret');
});

test('filters pull requests out of the issues list', async () => {
  const fetchImpl = async () => json([
    { number: 1, pull_request: { url: 'x' } },
    { number: 2 }
  ]);
  const issues = await createGithubClient(config(), { fetchImpl }).issues('o/r', { sinceIso: '2026-01-01T00:00:00Z' });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].number, 2);
});

test('retries a server error and then succeeds', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return new Response('nope', { status: 503 });
    return json({ full_name: 'o/r' });
  };
  const repo = await createGithubClient(config(), { fetchImpl }).repo('o/r');
  assert.equal(repo.full_name, 'o/r');
  assert.equal(calls, 2);
});

test('a 404 is not retried and surfaces as a GithubError', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response('missing', { status: 404 });
  };
  await assert.rejects(() => createGithubClient(config(), { fetchImpl }).repo('o/r'), (error) => {
    assert.ok(error instanceof GithubError);
    assert.equal(error.status, 404);
    return true;
  });
  assert.equal(calls, 1);
});

test('the remaining rate limit is exposed for the log', async () => {
  const fetchImpl = async () => json({}, { 'x-ratelimit-remaining': '42' });
  const client = createGithubClient(config(), { fetchImpl });
  await client.repo('o/r');
  assert.equal(client.rateLimitRemaining(), 42);
});
