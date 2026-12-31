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

CI is manual until the Jan 1, 2027 GitHub Actions reset. Run the CI workflow
manually, then enable pull request triggers after the first green run.

## Hamburg vertical slice

The first slice proves one real path end to end: Hamburg, NJ seed data,
backend calculation in pure cents, Nitro API, and the verdict screen. Budget
and cash are calculated on the backend, never stored there, and saved only in
browser localStorage.
