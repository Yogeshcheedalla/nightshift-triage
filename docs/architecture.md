# Architecture notes

## The shift

A shift is a wall-clock window, default six hours, stored in `state/shift.json`. Inside it the supervisor runs sweeps back to back with a pause between them. A sweep is one Omega workflow run with one queue snapshot, so the graph a resumed run rebuilds is identical to the graph that was interrupted.

## Why the queue is snapshotted

The workflow steps are generated from the queue: one classify step, one verify step and one record step per issue. If the queue were re-fetched on restart, the step ids would change and the checkpoint could not be matched to the graph. So intake writes `runs/sweeps/sweep-<n>.json` before the workflow starts, and a restart reads that file.

## The three ledgers

| File | Written by | Purpose |
| --- | --- | --- |
| `state/checkpoints/sweep-<n>.json` | Omega, via `onEvent` | resume point: which superstep finished, which nodes run next |
| `runs/effects.jsonl` | `record_decision` tool | idempotency: which issue revisions are already decided |
| `runs/night-shift.log` | every step | the human-readable, timestamped proof of the night |

The checkpoint makes resumption fast. The ledger makes it correct. The log makes it checkable.

## What the verifier will not accept

- a kind outside `bug, feature, docs, question, performance, security, duplicate, other`
- a severity outside `critical, high, medium, low, none`
- a label the repository does not have
- a confidence outside 0..1
- a rationale shorter than ten characters
- a duplicate reference that is not an issue number

A rejected decision fails the step. Omega retries it once, then the sweep is marked failed and the next sweep tries the issue again. Nothing invalid reaches the ledger.

## Measuring cost

`src/spend.js` wraps `fetch` at the transport layer and passes it to Omega's chat-completions provider. Every response is cloned, its `usage` block read, the tokens priced against `config/pricing.json`, and a line appended to `runs/spend.jsonl` with the wall-clock latency. The morning report sums those lines. Nothing in the report is estimated from a token counter we guessed at.

## The accuracy harness

`scripts/evaluate.js` samples issues that maintainers already labelled, asks the crew's classifier for a decision on each, and compares the predicted kind against the kind the human label implies. The keyword baseline runs on the same sample, so the model's number always appears next to the floor it has to beat. The sample, the per-kind precision and recall, the abstentions and the cost are written to `reports/accuracy.md`.
