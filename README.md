<p align="center"><img src="public/favicon.svg" alt="Culdei logo" width="96" /></p>

# Culdei

[![CI](https://github.com/wdonray/culdei/actions/workflows/ci.yml/badge.svg)](https://github.com/wdonray/culdei/actions/workflows/ci.yml)

**Version: v0.1.0** — release history at `/version` on the site.

**Culdei (kul-DAY) — can you actually afford to live there?**
A free housing-cost readiness tool. Enter a place, your monthly budget, and your cash to see if owning fits — before you tour.

Preview at [culdei.com](https://culdei.com).

> **Status: preview, not launched.** Every route is `noindex, nofollow`. No indexation or sitemap submission until the gates in [docs/launch-readiness.md](docs/launch-readiness.md) clear.

## What Culdei does

- **Monthly:** estimated owning cost against your budget.
- **Cash:** cash needed to buy against the cash you have.
- Lower-cost nearby places, editable assumptions, and a source + data date next to every figure.

## What Culdei never does

- No place scores, grades, rankings, or safety/school/demographic filters.
- No accounts. Budget and cash are not stored or logged; saved only in your browser.
- No listings or lender quotes. Modeled price is the median value of owner-occupied homes, not a listing or sale price.
- No silent guesses: ambiguous ZIPs ask you to choose; sample data is labeled.

## How the numbers work

ACS 2020–2024 median home values trended with FHFA county HPI. Tax, insurance, and utilities use ACS estimates with labeled fallbacks. Held-out checks are published with limits; no accuracy claim. See [methodology](https://culdei.com/methodology) and [docs/evidence/](docs/evidence/).

## Tech stack

Nuxt 4 / Vue / TypeScript, Nitro API, DynamoDB snapshot (7,579 places, any-ZIP), AWS Amplify SSR Node 22, Phosphor icons, Public Sans + Newsreader.

## Getting started

Node 22+.

```bash
git clone https://github.com/wdonray/culdei.git
cd culdei
npm install
npm run dev
```

Without AWS credentials, labeled sample data serves locally by design.

## Testing

```bash
npm run check
```

Format, lint, strict typecheck, unit tests with coverage floors, build, performance budget, Playwright desktop + 390px with axe. CI gates every PR; main is protected.

## Project structure

```
app/      Pages and components
server/   Nitro API and calculation
shared/   Shared contracts and logic
data/     Evidence snapshots
docs/     Evidence, backend, design, deployment, launch readiness
tests/    Unit tests
e2e/      Playwright tests
.agents/  Agent roles
```

## Design decisions

- **Never lost:** one clear next action, empty start. See `docs/design/never-lost.md`.
- **Honesty:** source, vintage, and sample labels next to figures.
- **Accessibility:** axe zero, 390px/320px reflow.
- **Privacy:** no cookies, visitor ID, or fingerprinting; DNT/GPC honored.

## Contributing

External pull requests are currently restricted to collaborators. Found a wrong number? Use [Corrections](https://culdei.com/corrections).

Wiki: https://github.com/wdonray/culdei/wiki

## Releases

`package.json` `version` is the single version source of truth. It bakes
into the client (the refresh-prompt comparison), `/api/version`, and the
Sentry release tag. To release:

1. Bump `version` in `package.json` (and `package-lock.json` via
   `npm install --package-lock-only`).
2. Add the release, newest first, to `shared/releases.ts` in plain
   English; it feeds the `/version` page.
3. Update the **Version:** tag above to match. A drift test
   (`tests/parity.test.ts`) fails if package, registry, and README
   disagree.
4. Land through a PR with green CI, then tag the merge commit
   `vX.Y.Z` and push the tag. Amplify deploys `main`; open pages offer
   a refresh when they see the newer version, and never reload on
   their own.
