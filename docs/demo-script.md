# Demo video: shot list (3 minutes max)

The rules ask for three things on screen: Tirion building the project, the agents running, and the pull-the-plug test. Every shot below is a real artefact in this repository or a real command; nothing is staged.

| Time | Shot | What is on screen | Why it counts |
| --- | --- | --- | --- |
| 0:00-0:20 | The job | README opening, then runs/night-shift.log scrolling | the chore, and the evidence it ran unattended |
| 0:20-0:50 | Tirion builds | a Tirion session in the project folder, given the module brief, writing a file, then git diff | built with Tirion, not by hand |
| 0:50-1:20 | The crew | scripts/shift.js --budget-seconds=60 in one terminal, tail -f runs/night-shift.log in another: intake, classify, verify, record lines appearing | the four roles handing work on |
| 1:20-1:50 | The decision | the last line of runs/effects.jsonl, and the same issue on github.com | one decision, with its reason and its key |
| 1:50-2:30 | Pull the plug | npm run pull-the-plug: SIGKILL mid-sweep, restart, three checks pass, reports/pull-the-plug.md | the judging requirement, running for real |
| 2:30-2:50 | The gate | SonarQube dashboard: gate passed, coverage, ratings | the gate is green on real code |
| 2:50-3:00 | The morning | the top of reports/morning-<date>.md | what the maintainer actually reads |

Rules for the recording: no cuts that hide a failure, no invented output, no sped-up footage without saying so on screen. If a take fails, keep the failure and retry on camera, because that is what the pull-the-plug test is supposed to look like.
