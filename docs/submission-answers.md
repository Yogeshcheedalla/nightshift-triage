# Draft answers for the submission form

Written from what the repository actually contains. Numbers marked TODO are filled from the closed shift.

## What chore do your agents take care of, and how do they work?

The chore is GitHub issue triage: reading the new issues that arrive overnight, deciding what each one is, and leaving a labelled decision with a reason so a maintainer can act on it in the morning instead of reading a queue.

Four roles, and only one of them is allowed an opinion:

- **intake** is a deterministic step. It asks GitHub for issues touched since the last sweep, drops anything the ledger already holds, and takes a bounded slice so one noisy hour cannot blow the night's budget.
- **classifier** is an Omega agent. It gets the issue, the repository's own label list with their descriptions, and the titles of recently opened issues so it can spot a duplicate, and it returns one JSON decision.
- **verifier** is a tool, not an agent. It rejects any label the repository does not have, any unknown kind or severity, any confidence outside 0..1, any rationale too short to review. A model that invents a label gets its decision thrown away, not quietly corrected.
- **reporter** is a second Omega agent. It writes the morning narrative from numbers the code computed, so the prose cannot disagree with the ledger.

Work is handed on through an Omega workflow: classify, verify and record are separate supersteps per issue, and each superstep checkpoints to disk before the next one starts. The ledger line for an issue is keyed by repository, engine and the issue's revision, so a restart skips finished work and an issue with a new comment is triaged again.

On Tirion and SonarQube: TODO, filled from the real sessions. SonarQube runs on every push to main through .github/workflows/sonar.yml, with tests and coverage before the scan, and the gate is the unmodified Sonar way gate.

After the plug is pulled: the supervisor finds the checkpoint for the sweep that was interrupted, rebuilds the same graph from the queue snapshot on disk, and resumes at the next unfinished superstep. The ledger refuses to record a second decision for the same issue revision. `npm run pull-the-plug` proves this by killing a live sweep with SIGKILL and checking three things afterwards: no issue recorded twice, nothing lost, no finished classification repeated.

## How far did you take Tirion, Omega and SonarQube?

TODO. The honest answer depends on the Tirion sessions. Omega and SonarQube are at least "Better": the crew reads the repository's real label vocabulary and the gate runs on every push. "Best" would need the agents to hand every change to Tirion and gate merges on the quality gate, which this project does not do, and I will not claim it.
