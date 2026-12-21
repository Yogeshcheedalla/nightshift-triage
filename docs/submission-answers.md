# Submission form: every field, pre-written

Form: https://www.wemakedevs.org/hackathons/nightshift/submit (nine questions, four parts, five required). Deadline Wednesday 23 December 2026, 11:59 PM IST. Anything marked **[GAP]** needs a Tirion session before it can be written honestly.

## Part 1: Project details

**Project title**
Night Shift Triage

**Demo video**
[GAP: recorded after the Tirion sessions; script is in docs/demo-script.md]

**GitHub repository**
https://github.com/Yogeshcheedalla/nightshift-triage

**SonarQube Cloud project**
https://sonarcloud.io/dashboard?id=Yogeshcheedalla_nightshift-triage
The quality gate is the unmodified "Sonar way" gate and it passes on main: 91.3% coverage on new code, 0.0% duplicated lines, reliability/security/maintainability all rated 1, 100% of security hotspots reviewed. It runs on every push to main through `.github/workflows/sonar.yml`, not as a one-off upload.

**Run log**
https://github.com/Yogeshcheedalla/nightshift-triage/blob/main/runs/night-shift.log
367 minutes from 21:46 to 03:53 IST, 18 sweeps, one line per step with an ISO timestamp, plus heartbeats while the crew waited between polls. The window was driven by a scheduler that started the process, let it run its sweeps, and restarted it: the README says so plainly rather than claiming one uninterrupted process.

**What chore do your agents take care of, and how do they work?**

The chore is GitHub issue triage: reading the issues that arrive overnight, deciding what each one is, and leaving a labelled decision with a reason so a maintainer can act in the morning instead of reading a queue.

Four roles, and only one of them is allowed an opinion.

- **intake** is deterministic. It asks GitHub for issues touched since the last sweep, drops anything the ledger already holds, and takes a bounded slice so one noisy hour cannot blow the night's budget.
- **classifier** is an Omega agent. It gets the issue, the repository's own label list with descriptions, and the titles of recently opened issues so it can spot a duplicate, and returns one JSON decision.
- **verifier** is a tool, not an agent. It rejects any label the repository does not have, any unknown kind or severity, any confidence outside 0..1, and any rationale too short to review. A model that invents a label gets its decision thrown away, not quietly corrected.
- **reporter** is a second Omega agent. It writes the morning narrative from numbers the code computed, so the prose cannot disagree with the ledger.

Work is handed on through an Omega workflow. Classify, verify and record are separate supersteps per issue, and every superstep checkpoints to disk before the next one starts. The ledger line for an issue is keyed by repository, engine and the issue's revision: a restart skips finished work, an issue with a new comment is triaged again, and a decision made by the keyword baseline can never shadow the decision a model would make on the same issue.

Why four roles instead of one agent: the failure modes are different and deserve different responses. A flaky model call wants a retry, an invented label wants a rejection, a duplicate sweep wants a cache hit. Splitting them means the only component that can be wrong is the one whose output is checked by another.

On SonarQube: the crew's own code is analysed on every push to main, with tests and coverage running before the scan. **[GAP: Tirion paragraphs. What Tirion actually wrote, in which sessions, and whether the agents hand changes to it.]**

**How far did you take Tirion, Omega and SonarQube?**

Recommendation: **Better**, with the reason written out rather than just the label.

Good is "built with Tirion and runs on Omega". Better is "Omega agents also read SonarQube results and act on them". Best is "Omega agents hand every code change to Tirion, and nothing merges until SonarQube passes it".

The crew earns Better: its verifier rejects decisions against the repository's real vocabulary, its own repository is gated by SonarQube on every push, and the accuracy harness exists so the work can be checked rather than trusted. It does not earn Best: the agents do not hand code changes to Tirion, and nothing in the pipeline gates a merge. Claiming Best would be a lie a judge could check in ten seconds by opening the workflow file.

## Part 2: Best morning report (optional)

`reports/morning-2026-12-21.md`, pasted unedited. It reports two issues as "no label matches our decision" instead of hiding them, says the cost was zero because the run was the keyword baseline, and reports that only 3 of 5 issues still agree with the labels humans hold.

## Part 3: Feedback (both required)

**What did you like about Omega, and what would you improve?**

What worked: the workflow runner is the right shape for this. Steps, per-superstep checkpoints and a `resume(workflow, {input}, {checkpoint})` that actually skips completed nodes meant crash safety was a design property rather than a promise; the automated pull-the-plug test kills a live sweep with SIGKILL and the restarted process finishes the sweep without repeating a classification. Defining an agent and handing it a provider was two lines, and `chatCompletionsModel` taking a custom `fetch` is what let the cost numbers be measured at the transport layer instead of estimated.

What broke or cost time: resuming is not free of side effects. The runtime warns that without a durable tool journal, tool calls re-run on resume, so the ledger had to carry the idempotency, not the checkpoint. That warning should be in the crash-safe cookbook in bold, because the naive reading of "resume skips finished work" is that a tool step never runs twice. Second: the process does not exit when the workflow is done, because timers stay alive, so a scheduled runner hangs until something kills it; an explicit exit is needed. Third: the docs show cookbook imports as `@omega/core` while the published packages are `@future-agi/omega-core`, which costs a few minutes of confusion before you find the mapping.

**[GAP: Tirion answer, written after the sessions, same shape: what worked, what broke, what is missing.]**

## Part 4: Giveaway (optional, and his call alone)

Not doing it. Public posts as him need his explicit yes, and the default is no.
