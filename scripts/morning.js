#!/usr/bin/env node
/**
 * The morning report: what the crew did, what it cost, and whether the work
 * still holds up now that the repository has moved on.
 */
import { agent, chatCompletionsModel, runAgent } from '@future-agi/omega-core';
import { loadConfig } from '../src/config.js';
import { createRunLog } from '../src/log.js';
import { openLedger } from '../src/ledger.js';
import { createGithubClient } from '../src/github.js';
import { collectFacts, driftCheck, renderReport, saveReport } from '../src/report.js';
import { loadDotEnv } from '../src/util.js';

loadDotEnv();

const NARRATIVE_INSTRUCTIONS = [
  'You write the morning report for a maintainer who was asleep while a crew of agents triaged issues in their repository.',
  'Write 4 to 6 short sentences in plain English. No headings, no bullet points, no marketing.',
  'Use only the facts you are given. Say plainly what failed if anything failed.',
  'End with the one thing the maintainer should look at first.'
].join(' ');

async function writeNarrative(config, facts) {
  if (config.model.baseUrl === '') {
    return [
      `The crew triaged ${facts.issues} issues in ${facts.minutes} minutes across ${facts.sweeps} sweeps`,
      `using the ${facts.engine} engine.`,
      facts.failed === 0
        ? 'No decision was rejected by the verifier.'
        : `${facts.failed} decisions were rejected by the verifier and are listed below.`,
      `${facts.needsInfo} issues need a reply from their author before they can be actioned,`,
      `and ${facts.lowConfidence} were decided with low confidence.`
    ].join(' ');
  }
  const provider = chatCompletionsModel({
    id: config.model.providerId,
    baseUrl: config.model.baseUrl,
    apiKey: config.model.apiKey,
    model: config.model.name
  });
  const reporter = agent({
    id: 'reporter',
    name: 'Morning reporter',
    instructions: NARRATIVE_INSTRUCTIONS,
    model: config.model.providerId,
    tools: []
  });
  const result = await runAgent(reporter, `Facts: ${JSON.stringify(facts)}`, { providers: [provider] });
  const text = typeof result?.content === 'string' ? result.content : String(result?.text ?? '');
  return text.trim() === '' ? 'The reporter agent returned no text; the numbers below are computed from the ledger.' : text;
}

async function main() {
  const config = loadConfig();
  const log = createRunLog({ file: config.paths.log, jsonlFile: config.paths.logJsonl });
  const ledger = openLedger(config.paths.ledger);
  const github = createGithubClient(config, { log });
  const facts = collectFacts({ config, ledger });
  const drift = await driftCheck({ config, github, ledger, log });
  const narrative = await writeNarrative(config, facts);
  const markdown = renderReport(facts, drift, narrative);
  const saved = saveReport(config, facts, markdown);
  log.info('morning.written', { file: saved.markdownFile, issues: facts.issues, agreed: drift.filter((row) => row.agreed === true).length });
  process.stdout.write(`${markdown}\n`);
}

main().catch((error) => {
  process.stderr.write(`morning report failed: ${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
