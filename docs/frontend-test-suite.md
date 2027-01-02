# Frontend test suite (#138)

Traceability: PRD housing-cost-website-prd, frontend spec
culdei-frontend-spec, design never-lost flow. Useful tests only;
coverage floors stay on server/utils and shared (#131) so Vue
coverage never invites filler.

Matrix: unit/component failure cases in tests/frontend-gaps.test.ts
(stale suggestions, keyboard wrap, money grouping, drawer error
clearing and unmount cleanup, nearby drivers, appearance wrap,
analytics opt-out). Playwright desktop and 390 failure flows in
e2e/frontend-failures.spec.ts (copy excludes entered amounts,
cumulative layout shift under 0.1, offline recovery, stale-data
callout), alongside existing axe, keyboard, print, dark, and
golden Hamburg flows. Screenshots are not committed.
