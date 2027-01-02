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

## Settled state after Dec 31, 2026 (PRs #153-#164)

This section supersedes stale ticket-body text from the Dec 30 ratification
pass (for example "tickets only / no coding", a cash waterfall, or
prerendering place HTML). Do not revert to those instructions.

- Preview, not launch: the Amplify preview is live and public at
  https://main.d21auo8rk01p2m.amplifyapp.com after Donray removed its
  password. It stays `noindex, nofollow` (`customHttp.yml`). That is not a
  public launch: no Realtor notice and no launch-place publication
  has happened. DynamoDB was provisioned Jan 1, 2027 with Donray
  approval and real ACS/FHFA data is live; sample data is labeled
  fallback only. Donray connected culdei.com and www to Amplify on
  Jan 1, 2027 evening (apex and www both serve branch main over
  HTTPS, no redirect between them). Domain connected is not launch:
  every route stays `noindex, nofollow`, the sitemap is not
  submitted, and indexation waits for Donray's launch decision. Details and Amplify
  lessons: `docs/deployment/amplify-preview.md`.
- Never-lost flow and artifact-first loop are hard rules for visual work:
  designer updates and justifies the artifact first, frontend builds to it,
  designer reviews full-page desktop and 390px screenshots element by
  element, pass before release or revert. See `docs/design/never-lost.md`.
- Result hierarchy: headline verdict first and always naming both axes
  (monthly and cash), then a demoted labeled "Why this result" evidence
  strip (transparent tiles, money strongest, verdict word in the detail
  line, never white answer cards), then summary-plus-tabs detail. Cash is
  one stacked total bar, never a waterfall. Result arrival cue is subtle
  (step label, small status dot, brief headline settle, scroll and focus);
  never a giant border, ring, or tint around the whole result.
- Result layout spans the full page container. Never reintroduce the 800px
  cap that left a dead right rail. Tab bar: no border under it in any
  state, shadow only while stuck, selected tab is a filled pill with no
  underline, marker labels clear the card below by a full spacing step.
  Pointer tab clicks scroll only conditionally (revealed panel top out of
  meaningful view); no scroll at the result top, none on keyboard arrow
  activation, already-selected click is a no-op, reduced motion is instant,
  focus stays on the tab.
- Place entry is a plain text input: the select/datalist pattern was
  removed and must not return without a designer artifact decision. The
  CTA carries dirty, pending, scroll, and focus behavior: edited inputs
  mark the previous result stale and relabel the CTA to update; pending
  shows Calculating with spinner and aria-busy; success scrolls to the
  result and focuses its heading (reduced motion instant); validation
  focuses the first error.
- Real-data display (#140/#141, Jan 1, 2027): runtime reads the
  published DynamoDB snapshot (seed v3 any-ZIP pool of 7,579
  places, hybrid modelled
  price with range, tax/insurance anchors, PMI matrix, utilities
  basket, nearby recomputed per user inputs) when Lambda role
  credentials are present (table defaults to `culdei` us-east-1;
  Amplify env vars are build-time only and never reach SSR;
  `CULDEI_DYNAMODB_TABLE=off` forces sample); otherwise, and on
  unreachable/unpublished/stale data, it serves labeled sample seeds. The source label always matches what is
  shown, with Census/FHFA attribution next to real figures. Seed
  v3, runtime policy, and budget alerts are done and verified live
  (ZIP 70506 offers Lafayette + Scott);
  launch blockers are tracked in `docs/launch-readiness.md`.
  Held-out sale-price validation is still open:
  no accuracy claim beyond method checks.
- Nearby expansion (#128, Jan 1, 2027): criteria subhead names
  $50 threshold, actual straight-line radius, lowest first;
  same-radius show more cap five exact-count, originals never
  move; then one append-only farther tier cap three under its own
  heading (never called nearby), one expansion button at a time.
  No threshold lowering, no radius control. Real origins pin the
  snapshot radius while deltas recompute. Candidate pool and farther tier are live in
  snapshot `evidence-2027-01-01-v3`. Hamburg golden and nearby first three unchanged.
- Any-ZIP coverage (#123, Jan 1, 2027): pool is FUNCSTAT A+B+F
  (7,579 places; B Lafayette/Baton Rouge, F keeps featured
  Indianapolis/Nashville), ZIP resolution from Census 2020 ZCTA
  relationship files with land share as evidence only: choice is
  alphabetical with no preselect, county/state fallbacks are
  labeled estimates under their own names, uncovered stays honest,
  never nearest-place substitution. Seed v3
  `evidence-2027-01-01-v3` (52,399 items) loads with
  `publish-seed.py` (PutItem, resumable, pointer last, sha256
  integrity digest); reseeded and verified live Jan 1, 2027
  (ZIP 70506), v2 is rollback. Places
  browse is search-first, state index with counts, 50/page state
  view, featured 31 separate; no new place/ZIP pages, sitemap and
  noindex unchanged. Favicon is the Logo 2C mark (#132).
- Amplify lessons that must not regress: compute runtime pinned to
  Node 22, icons vendored regular-weight paths in app/components/icons.ts
  (the Phosphor package bundled six weights per icon and Nitro tracing
  caused EMFILE 502s), and no HTML prerender for
  Amplify SSR (prerender only sitemap/robots plain files).

## Privacy and funding copy (Jan 1, 2027)

Do not restore the teal boxed privacy callout or a standalone How we
make money page. Entry privacy is one quiet line: "Not stored or
logged. Saved only in this browser. Privacy" linked to /privacy.
Funding fact lives once in Privacy while no ads, affiliate links, or
paid placements exist. Future monetization requires point-of-use
disclosure before launch.

Callouts use the shared Callout component variants only; compact
content-sized height, first-line icon alignment, no one-off banners.

Homepage initial state (Jan 1, 2027, #187): empty start. Place,
budget, and cash are blank with placeholder examples only; hero
preview shows unavailable-content message; no verdict or amounts
until explicit submit. Saved inputs restore (user's own data); bare
hash reveals nothing. Place pages name the place, budget/cash empty.

Cleared-input guardrail: stale preview amounts/verdict words must not
show against edited or blank fields. One unavailable-content preview message (never repeated "Not yet" rows), truthful CTA/status/
placeholder per docs/design/never-lost.md; previous result only after a
real submit/hash reveal.

## CI and e2e geometry (Jan 1, 2027)

GitHub Actions `pull_request` trigger is enabled (PR #172, first
green run 53164751855); CI gates every PR, so local green is not
the finish line. E2E geometry assertions must wait for scroll to
settle (scrollY stable across frames) before measuring: the page
smooth-scrolls, CI runners animate slower than local, and
mid-animation measurements are flaky, not failures.
