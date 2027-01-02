# Culdei

Culdei (kul-DAY) is a free housing-cost readiness tool. See if a place fits
your monthly budget and cash, before you tour.

## Local development

```bash
npm install
npm run dev
```

## Local quality gates

```bash
npm run check
```

This runs formatting, lint, strict TypeScript with zero type errors, unit
tests, production build, and Playwright desktop plus 390px mobile tests with
axe accessibility checks.

CI is manual in the repo workflow (`workflow_dispatch` only), pending a
verified green manual run after the Jan 1, 2027 Actions reset. Do not
claim CI is green or enable pull request triggers until that run is
verified; local gates above are the current proof.

## Preview status (Jan 1, 2027)

The site serves on culdei.com and www (connected Jan 1, 2027) and the
Amplify preview URL, with `noindex, nofollow` on every route. That is
not a launch: no indexation, no sitemap submission, no Realtor notice,
and no launch place publication. DynamoDB is provisioned and real
ACS/FHFA data is live with labeled sample fallback. See
`docs/launch-readiness.md` for what remains and
`docs/deployment/amplify-preview.md` for Amplify lessons (Node 22
runtime, inline Phosphor, no HTML prerender for SSR) that must not
regress. Result-flow guardrails live in `docs/design/never-lost.md`.

## Hamburg vertical slice

The first slice proves one real path end to end: Hamburg, NJ seed data,
backend calculation in pure cents, Nitro API, and the verdict screen. Budget
and cash are calculated on the backend, never stored there, and saved only in
browser localStorage.
