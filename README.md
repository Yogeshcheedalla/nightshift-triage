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
npm test                      # 55 tests, no network
npm run pull-the-plug         # crash and resume, with evidence written to reports/
npm run shift                 # the night shift (SHIFT_HOURS, default 6)
npm run morning               # the morning report and the drift check
npm run evaluate              # accuracy against labels humans applied
```

Without a model endpoint the crew runs on its keyword baseline. Every ledger entry records which engine produced it, so a run can never be mistaken for something it was not.

## Results

Filled from the measured run: see `reports/` for the morning report, `reports/accuracy.md` for the accuracy sample, `reports/pull-the-plug.md` for the crash test, and `runs/night-shift.log` for the timestamped log of the shift.

## What comes next

The expensive part of this job is not classification, it is trust. Today the crew proposes and a human confirms. As models get better at reading a repository's context (its tests, its recent commits, its closed duplicates), the same pipeline can take on the next steps: reproducing a bug before labelling it, drafting the first reply, and closing duplicates with a citation. The architecture does not change for any of that; what changes is which decisions the verifier is willing to sign off on. The verifier is where that line moves, and it is deliberately a place a person can read and edit.

## Licence

MIT.
