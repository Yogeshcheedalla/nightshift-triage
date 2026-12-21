# Night Shift Triage

An Omega agent crew that triages GitHub issues overnight and proves in the morning that the work still holds up.

## The job nobody wants

Every active repository gets more issues than it has maintainers to sort them. A maintainer spends the first hour of the day deciding which of forty new reports is a bug, which is a question, which is a duplicate, and which needs a reproduction before anyone can act. That hour is not engineering; it is queue management, and it happens every day. This crew takes that hour, runs it while the maintainer sleeps, and leaves behind a decision per issue, a reason for each decision, and a cost line. The next morning the maintainer reads a report instead of a queue, and can check every claim against the repository's own state.

## What it does

For each new or updated issue in a target repository the crew produces one decision:

```json
{
  "kind": "bug",
  "severity": "high",
  "component": "router",
  "labels": ["bug"],
  "needs_info": false,
  "duplicate_of": null,
  "confidence": 0.86,
  "rationale": "The stack trace points at the router middleware and the reporter shows a failing test."
}
```

Decisions go into an append-only ledger keyed by issue and revision. A new comment on an issue makes it triageable again; a restart does not. Nothing is written to GitHub: the crew only reads a repository, so a bad night cannot damage one.

## Architecture

```
            ┌──────────────────────────────────────────────────────────────┐
            │ supervisor  (scripts/shift.js)                               │
            │ keeps the shift window, runs sweeps, resumes what was cut off│
            └───────────────┬──────────────────────────────────────────────┘
                            │ sweep = one Omega workflow run
        ┌───────────────────┴───────────────────┐
        │ intake (dispatch.js)                  │  GitHub REST, read-only
        │ new or updated issues, minus the      │  ETag cache, bounded retry,
        │ ledger, capped per sweep              │  rate-limit aware
        └───────────────────┬───────────────────┘
                            │ queue snapshot on disk
        ┌───────────────────┴───────────────────┐
        │ classify  (Omega agent step)          │  one model call per issue,
        │ one JSON decision, strict schema      │  prompt built from the repo's
        └───────────────────┬───────────────────┘  own label vocabulary
        ┌───────────────────┴───────────────────┐
        │ verify    (deterministic tool step)   │  rejects unknown labels, bad
        │ no model, no judgement                │  kinds, invented severities
        └───────────────────┬───────────────────┘
        ┌───────────────────┴───────────────────┐
        │ record    (tool step)                 │  idempotency key:
        │ append to the effects ledger          │  triage:owner/repo#42@<revision>
        └───────────────────────────────────────┘

            morning report (scripts/morning.js): numbers, cost, drift re-check
```

Four roles, and only one of them is allowed to have an opinion:

- **intake** decides what is worth spending tokens on. It is deterministic because a queue that guesses is a queue you cannot audit.
- **classifier** is the Omega agent. It sees the issue, the repository's real label list with descriptions, and the titles of recently opened issues so it can spot a duplicate.
- **verifier** is a tool, not an agent. It checks the decision against the label vocabulary the repository actually has. A model that invents the label `severity: urgent` gets its decision thrown away, not corrected.
- **reporter** is a second Omega agent. It writes the morning narrative from facts the code computed, so the prose cannot disagree with the ledger.

Why not one big agent? Because the failure modes are different and the responses should be too. A flaky model call wants a retry. An invented label wants a rejection. A duplicate sweep wants a cache hit. Splitting the roles lets each failure get the response it deserves, and it means the one component that can be wrong (the classifier) is the only one whose output is checked by another.

## Crash safety

Every workflow superstep writes an Omega checkpoint to `state/checkpoints/` before the next one starts. Every finished decision writes a line to `runs/effects.jsonl` under an idempotency key that includes the issue revision.

Kill the process mid-sweep and start it again: the supervisor finds the checkpoint, resumes at the next unfinished step, and the ledger refuses to record anything twice. `npm run pull-the-plug` runs exactly that test and writes the evidence to `reports/pull-the-plug.md`:

| Check | How it is measured |
| --- | --- |
| No issue recorded twice | every key in the ledger appears once |
| Nothing lost | all three queued issues are in the ledger after the restart |
| Finished work not repeated | the classification step ran once per issue across both processes |

## Efficiency

- **Deduplication.** The idempotency key carries the issue revision, so re-runs are free and an edited issue is triaged again.
- **Bounded sweeps.** `MAX_ISSUES_PER_SWEEP` caps the spend of one sweep regardless of how noisy the hour was.
- **Cheap intake.** Label and repo metadata use conditional requests with an ETag cache; a 304 costs no rate-limit budget worth counting.
- **Bounded retries with jitter.** GitHub 5xx and 429 are retried up to four times with full jitter; a 404 is not retried at all.
- **Measured cost.** Every model call is wrapped at the transport layer, so the tokens are the vendor's own `usage` block and the latency is the wall clock, not an estimate. See `runs/spend.jsonl`.

## How to run it

```bash
npm install
cp .env.example .env          # set TARGET_REPO and, for real triage, a model endpoint
npm test                      # 57 tests, no network
npm run pull-the-plug         # crash and resume, with evidence written to reports/
npm run shift                 # the night shift (SHIFT_HOURS, default 6)
npm run morning               # the morning report and the drift check
npm run evaluate              # accuracy against labels humans applied
```

Without a model endpoint the crew runs on its keyword baseline. Every ledger entry records which engine produced it, so a run can never be mistaken for something it was not.

## Results

Every number below comes from a file in this repository, not from a wish.

**Accuracy against what humans did.** `npm run evaluate` samples issues the hono maintainers already labelled, evenly by kind, and scores the crew's kind against the kind their label implies.

| Engine | Sample | Correct | Accuracy | bug P/R | feature P/R |
| --- | --- | --- | --- | --- | --- |
| Keyword baseline | 20 (10 bug, 10 feature) | 16 | 80% | 71.4% / 100% | 100% / 60% |

Two honest caveats. The sample only contains two kinds because those are the only two the maintainers apply in bulk, so this is a two-class problem and not the eight-class one the crew emits. And the baseline gets its 80% by being generous with "bug": it never misses a bug (recall 100%) but a quarter of what it calls a bug a maintainer called something else (precision 71.4%). The model row of that table is empty until a model endpoint is configured; the harness fills it on the same sample.

**Cost.** The baseline run costs nothing because it makes no model calls: `reports/accuracy.md` records 0 tokens over 0 calls. For a model run the same file reports the vendor's own token counts and the list price in `config/pricing.json`, and `runs/spend.jsonl` has the per-call line behind the total. There is no estimate anywhere in the chain.

**Crash safety.** `npm run pull-the-plug` kills a live sweep with SIGKILL, restarts on the same state directory, and checks three things: no issue recorded twice, nothing lost, and no finished classification repeated. All three pass. Evidence: `reports/pull-the-plug.md`.

**The shift.** The window opened at 21:46 IST and closed at 03:53 IST: 367 minutes, 18 sweeps, one sweep every 20 to 30 minutes, no human in the loop. Five real issues from honojs/hono were classified, verified and recorded; none was rejected by the verifier. Throughput was 0.8 issues an hour, which is what this repository's issue rate gives you: most sweeps found nothing new and logged that they found nothing, rather than inventing work.

The log is `runs/night-shift.log`, one line per step with an ISO timestamp, and `reports/morning-2026-12-21.md` is the report the shift left behind.

## What comes next

The expensive part of this job is not classification, it is trust. Today the crew proposes and a human confirms. As models get better at reading a repository's context (its tests, its recent commits, its closed duplicates), the same pipeline can take on the next steps: reproducing a bug before labelling it, drafting the first reply, and closing duplicates with a citation. The architecture does not change for any of that; what changes is which decisions the verifier is willing to sign off on. The verifier is where that line moves, and it is deliberately a place a person can read and edit.

## AI tools used

The rules ask for Tirion to be the main tool this was built with, and for any other AI tool to be listed. This section is filled from `docs/build-log.md`, which records the Tirion sessions that wrote each module, and it is not written until those sessions have actually run.

- **Omega** (@future-agi/omega-core 1.9.0): the runtime the crew runs on.
- **Instinct**, an AI assistant working under the author's direction: wrote the first pass of the scaffolding, tests and documentation, and ran the shift. Its work is in the git history like everything else.

## Licence

MIT.
