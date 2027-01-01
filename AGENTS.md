# Culdei agent rules

## Every ticket must have a milestone (hard rule, Dec 30, 2026)

No GitHub issue in wdonray/culdei may exist without a milestone. This applies to
open and closed issues, design/research/spec/build tickets, and issues created
by agents via API/CLI (issue templates only cover the web UI).

Roadmap milestones (placeholder due dates are for sorting order only, not
commitments):

| Order | Milestone          | Placeholder date |
| ----- | ------------------ | ---------------- |
| 1     | Phase 0 Validation | 2027-01-01       |
| 2     | Design System      | 2027-02-01       |
| 3     | Backend Spec       | 2027-03-01       |
| 4     | Frontend Spec      | 2027-04-01       |
| 5     | MVP/V1 Answer      | 2027-05-01       |
| 6     | Launch Readiness   | 2027-06-01       |
| 7     | V1.x Compare       | 2027-07-01       |
| 8     | V2 Track           | 2027-08-01       |
| 9     | V3 Plan            | 2027-09-01       |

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

## Repo agent roster

Canonical role files live in `.agents/`. Read the role file before spawning
that agent. Adapters in `.claude/agents/`, `.github/agents/`, and
`.codex/agents/` point back to the canonical file and must not drift.

| Role                   | Invoke when                                         | Canonical file               |
| ---------------------- | --------------------------------------------------- | ---------------------------- |
| Product manager        | Scope, roadmap, PRD, ticket order, Donray questions | `.agents/product-manager.md` |
| Designer               | Design fidelity, copy hierarchy, visual critic      | `.agents/designer.md`        |
| Marketing              | Positioning, SEO, place pages, growth copy          | `.agents/marketing.md`       |
| Frontend               | Nuxt/Vue UI, accessibility, responsive, E2E         | `.agents/frontend.md`        |
| Backend                | Nitro API, math, data, DynamoDB, privacy            | `.agents/backend.md`         |
| Legal and fair housing | Fair housing, licenses, links, claims               | `.agents/legal.md`           |

Tie-breaks: designer/PM over frontend engineer on copy/design; legal
guardrails over marketing on context/safety copy; honesty and accessibility
over visual cleanliness; Donray overrides all. Escalate only spending,
accounts, public launch/posting, identity, monetization, legal-risk
acceptance, personal-data use, irreversible choices, or settled conflicts.

## Design-first frontend changes (Dec 31, 2026)

Visual frontend changes follow artifact first: designer updates the
design Space, justifies, frontend builds to it, designer reviews the
build against the artifact with full-page desktop/390 screenshots,
pass before release or revert. Details in `docs/design/never-lost.md`.
