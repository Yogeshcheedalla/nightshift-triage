# Demo video script

Target 1:55, hard ceiling 3:00. Everything on screen is a real command or a real file in this repository. If a take fails, keep the failure in and try again on camera: that is what the pull-the-plug test is supposed to look like.

Record at 1080p, terminal font at least 16pt, no music, no cuts that hide an error.

| Time | On screen | Said |
| --- | --- | --- |
| 0:00-0:10 | terminal in the repo: `git log --oneline --since="12 hours ago"` showing the night's `shift: sweep N` commits | "This repository triaged GitHub issues overnight while its maintainer slept. Here is what it left behind." |
| 0:10-0:35 | Tirion open in the project folder; the prompt for the module it is about to write; then the file it writes; then `git diff --stat` | "It was built with Tirion, Sonar's coding agent. This is Tirion writing [MODULE], and here is the diff it produced." |
| 0:35-1:00 | left: `node scripts/shift.js --budget-seconds=20`; right: `tail -f runs/night-shift.log`. Lines appear: `intake`, `classify`, `verify.ok`, `record`, `checkpoint` | "Four roles. Intake decides what is worth spending tokens on. The classifier is an Omega agent and returns one JSON decision per issue. The verifier is a tool, not an agent: it rejects any label this repository does not actually have. The reporter writes the morning summary from numbers the code computed." |
| 1:00-1:20 | `runs/effects.jsonl` last line, then the same issue open on github.com in a browser | "Every decision lands in an append-only ledger, keyed by repository, engine and the issue's revision. Nothing is written to GitHub: the crew only reads, so a bad night cannot damage a repository." |
| 1:20-1:45 | `npm run pull-the-plug` running in full: the SIGKILL, the restart, then the three-row table of checks | "This is the pull-the-plug test. It kills a live sweep with SIGKILL mid-job, restarts on the same state directory, and checks three things: no issue recorded twice, nothing lost, no finished classification repeated. All three pass." |
| 1:45-1:58 | SonarQube dashboard: gate passed, 91.3% new-code coverage, ratings | "The code is gated on every push: Sonar way gate, unmodified, passing on main." |
| 1:58-2:10 | top of `reports/morning-2026-12-21.md`: 367 minutes, 18 sweeps, 5 issues, cost line | "The night ran 367 minutes across 18 sweeps with nobody touching it. Five issues triaged, none rejected, and a cost line that says zero because this run used the keyword baseline, not a model." |
| 2:10-2:20 | `reports/accuracy.md` table: 80%, bug precision 71.4, recall 100 | "Accuracy against labels the maintainers actually applied: eighty percent, and the README says where that number is flattering." |
| 2:20-2:30 | repo page, URL visible | "The repository, the log and the reports are all public." |

## Before recording

- [ ] Tirion signed in and confirmed with one prompt
- [ ] `npm run pull-the-plug` passes cold, once, without edits
- [ ] SonarQube dashboard loads logged out (it is public, so a judge can see it)
- [ ] terminal history cleared of anything with a token in it
- [ ] `.env` not visible on screen at any point

## After recording

Upload unlisted to YouTube, put the link in the submission, and check it plays logged out.
