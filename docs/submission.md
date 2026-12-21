# Submission checklist

From the form at https://www.wemakedevs.org/hackathons/nightshift/submit (read on 2026-12-21). Nine questions in four parts; five are required.

## Part 1: Project details (7 questions)

| Field | Required | What goes in it |
| --- | --- | --- |
| Project title | yes | Night Shift Triage |
| Demo video | yes | public or unlisted YouTube/Loom link, 3 minutes or less, showing Tirion building, the agents at work, the pull-the-plug test |
| GitHub repository | yes | https://github.com/Yogeshcheedalla/nightshift-triage (public, started inside the window, README explains the agents and how to run them, and lists AI tools used besides Tirion) |
| SonarQube Cloud project | yes | https://sonarcloud.io/dashboard?id=Yogeshcheedalla_nightshift-triage, gate passing on main |
| Run log | yes | link to runs/night-shift.log in the repo, at least six hours of timestamps |
| The chore and how the agents work | yes | the four roles, the handoffs, how Tirion and SonarQube are used, how it resumes after the plug is pulled |
| How far Tirion, Omega and SonarQube were taken | yes | Good / Better / Best, answered honestly |

## Part 2: Best morning report (optional)

The report the agents left: reports/morning-<date>.md. It admits what went wrong, which the form says it prefers.

## Part 3: Feedback (2 required)

Honest answers on Tirion and on Omega: what worked, what broke, what is missing. Written from what actually happened in this build, not from the marketing pages.

## Part 4: Giveaway (optional)

Links to an X post and a LinkedIn post tagging @SonarSource, @FutureAGI_ and @WeMakeDevs. Posting publicly as Yogesh needs his own go-ahead; it is optional and separate from the entry.

## Before pressing submit

- [ ] six-hour window closed and the log committed
- [ ] morning report written and committed
- [ ] accuracy numbers in the README match reports/accuracy.md
- [ ] demo video recorded, under 3 minutes, showing the real pull-the-plug run
- [ ] feedback answers written from the real sessions
- [ ] no secrets in the repo (check .env is ignored, no tokens in history)
