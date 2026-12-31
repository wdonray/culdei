# Culdei agent rules

## Every ticket must have a milestone (hard rule, Dec 30, 2026)

No GitHub issue in wdonray/culdei may exist without a milestone. This applies to
open and closed issues, design/research/spec/build tickets, and issues created
by agents via API/CLI (issue templates only cover the web UI).

Roadmap milestones (placeholder due dates are for sorting order only, not
commitments):

| Order | Milestone | Placeholder date |
|---|---|---|
| 1 | Phase 0 Validation | 2027-01-01 |
| 2 | Design System | 2027-02-01 |
| 3 | Backend Spec | 2027-03-01 |
| 4 | Frontend Spec | 2027-04-01 |
| 5 | MVP/V1 Answer | 2027-05-01 |
| 6 | Launch Readiness | 2027-06-01 |
| 7 | V1.x Compare | 2027-07-01 |
| 8 | V2 Track | 2027-08-01 |
| 9 | V3 Plan | 2027-09-01 |

Rules:
- Pick the milestone from the PRD roadmap version the ticket belongs to
  (PRD Space: housing-cost-website-prd). If unsure, use the earliest milestone
  whose gate the ticket blocks; never leave it blank.
- Set the milestone at creation time (`gh issue create --milestone "<name>"`),
  add the issue to GitHub Project 3 (Culdei), and set Project Status, Lane,
  Version (must match the milestone), PRD section, and Donray decision.
- When closing an issue, set Project Status to Done in the same pass.
- Before reporting ticket work complete, audit: zero issues with no milestone.
  `gh issue list -R wdonray/culdei --state all --limit 300 --json number,milestone`
- Do not create new milestones or use the `ready` label without Donray approval.
- Empty/legacy milestones get deleted so sorting stays clean.
