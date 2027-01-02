# Launch readiness checklist (#142, INT-003)

Verified Jan 2, 2027 against main `0f70180` (PR #228) and live
culdei.com. Seed v3 is live: ZIP 70506 offers Lafayette + Scott
as a choice, never a silent guess. Snapshot v4 (price tier
quartile prices, #187) is built and validated in the repo;
reseed and pointer move are pending, and the selector stays
hidden on v3 data until then. CloudWatch alarms are applied;
SNS subscription confirmation is still pending, so alarm email
is not proven yet. See `docs/morning-report-2027-01-02.md`.
**Not launch-ready.** culdei.com and www serve branch main since
Jan 1, 2027 evening and every route is `noindex, nofollow`; domain
connected is not a launch. No indexation, sitemap submission,
spending is authorized by this checklist. Realtor prior notice
was sent Jan 2, 2027 (below); that is not a launch. Public launch requires
Donray approval after every Blocked item below clears or is
explicitly accepted by him.

Status key: **Done** = verified in code, tests, or live preview.
**Blocked** = work remains before launch. **Donray decision** =
only Donray can clear it.

## Data and accuracy

| Item                                                       | Status                   | Evidence / next step                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Real ACS/FHFA data live on preview                         | Done                     | `/api/health` reported `dataMode: live` Jan 1; Hamburg modelled $336,153, owning $3,483.49, attribution present (#140/#141)                                                                                                                                                                                                                    |
| Sample fallback labeled, never passed off as real          | Done                     | Runtime fallback on unconfigured, unreachable, unpublished, or stale data; tests pin labels (#140, #131)                                                                                                                                                                                                                                       |
| Evidence refresh with hash/schema/license/staleness checks | Done                     | `npm run data:verify` / `data:refresh`; anomalies need human acceptance (#122)                                                                                                                                                                                                                                                                 |
| Data freeze for launch                                     | Blocked                  | Freeze a named snapshot only after coverage and held-out gates below; current pointer is `evidence-2027-01-01-v3`, v2 is rollback                                                                                                                                                                                             |
| Held-out sale-price validation                             | Blocked                  | No lawful free national place-level sale dataset exists; first deed dataset Jan 2, 2027: 51 primary CT/PA places, signed median -4.58%, median absolute 6.76% (data/validation-evidence.json); HMDA county track done: 2,181 counties signed median -10.70% median absolute 11.29%, NJ SR1A/Florida still exact next sources; no accuracy claim (#131, docs/evidence/validation-and-price-tiers.md)                                                 |
| Any-ZIP coverage                                           | Done (coverage only)     | Seed v3 reseeded and verified live Jan 1, 2027 (#123): 7,579 pool places; of 33,791 ZCTAs, 8,755 single, 4,063 choice, 17,671 county, 2,373 state, 929 uncovered; ZIP 70506 offers Lafayette + Scott. Held-out validation above still blocks accuracy claims |
| Automated R-CPI-U-RS retrieval                             | Blocked                  | Lawful automated route not found; transcribed constants with CPI-U cross-check, manual cadence to ratify (#122)                                                                                                                                                                                                                                |
| Closing-cost state citations                               | Blocked                  | 250 bps all-in stands; state adders need decomposition and remaining citations (#118/#124)                                                                                                                                                                                                                                                     |
| NAIC / Freddie Mac stored values                           | Done (excluded)          | NAIC never stored or displayed; Freddie rate link-only, editable estimate shown (#124/#130)                                                                                                                                                                                                                                                    |

## SEO and place pages

| Item                                | Status          | Evidence / next step                                                                                                                                              |
| ----------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preview noindex on every route      | Done            | `customHttp.yml` `X-Robots-Tag: noindex, nofollow`, verified live Jan 1                                                                                           |
| Launch gate cannot flip on one flag | Done            | Indexable needs launch-ready, all six gates, notes, and a unique intro; tests pin it (#135)                                                                       |
| Sitemap excludes all place pages    | Done            | Live sitemap lists home, guides, and trust pages only; no `/places` entries                                                                                       |
| 31 proposed launch places           | Done (proposal) | 31 proposed, 13 reserves, diversity caps, internal evidence ranking never rendered (#119)                                                                         |
| Per-place unique intros             | Done            | 31 intros written from pool evidence, gate-passing pairwise, PM/designer/legal/marketing reviewed Jan 1, 2027; render only on tool-only noindex pages (#119/#135) |
| Per-place SERP review               | Done            | All 31 proposed places observed Jan 1, 2027 (12-candidate sample plus remaining 22; 9 overlap); no rank or volume claims (#119)                                   |
| Place gates in data                 | Blocked         | 31 proposed: intro, SERP, nearby, and source/date gates passed (source/date scoped to snapshot v3); dataQuality unsigned pending validation decision; legalCopy unsigned pending contact mailbox activation (Terms published Jan 2, 2027); 13 reserves; all `launchReady: false`. Evidence pack: `docs/evidence/launch-gate-signoff.md`; registries pinned by test |
| Domain culdei.com connected         | Done            | Connected Jan 1, 2027 at Donray's request: apex and www to branch main, Amplify SSL, Route 53 DNS. Still noindex; verify X-Robots-Tag on the custom domain after deploy changes |
| Sitemap submission / indexation     | Donray decision | Only after domain, gates, intros, SERP, and legal copy clear                                                                                                      |

## Legal, links, and trust

| Item                                              | Status          | Evidence / next step                                                                                                                                               |
| ------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Outbound-link matrix enforced in code             | Done            | Homes.com and Realtor.com homepages plain text only with adjacent attribution; Zillow/Redfin/deep links rejected; zero-link fallback (#130) |
| Realtor.com link                                  | Done            | Prior notice sent Jan 2, 2027, 10:45 AM EST from contact@culdei.com to Webmaster@move.com, verified in Sent; homepage plain-text link enabled with approved Move Network attribution, no affiliation/payment; monitor inbox, remove immediately on revocation (#130, docs/legal/realtor-notice-draft.md) |
| Census/FHFA attribution next to figures           | Done            | Non-endorsement copy renders with real figures; rendering check fails closed (#130/#140)                                                                           |
| Privacy / methodology / corrections copy truthful | Done            | Updated for live data, location button, aggregate analytics and error reports on (#136, #129)                                                                                              |
| Terms operator and liability wording              | Blocked         | Terms published Jan 2, 2027: Donray Williams named individual operator in New Jersey (no home address), $100 liability cap with lawful carveouts, New Jersey law, no arbitration; same operator/contact line on Privacy. Pre-launch blocker: contact@culdei.com mailbox not yet active (Spacemail Pro $18.88/2 yr recommended, WorkMail closed to new customers, awaiting Donray spend approval); published placeholder states the address is not active and routes number/method errors to Corrections only. Activate mailbox, swap the one-line placeholder in app/data/site.ts, test send/reply before launch; one-hour NJ lawyer review still recommended (#136, docs/legal/dedicated-email-research.md) |
| Corrections intake open                           | Done            | Four-field form live, Dynamo status `new` with 180-day TTL, rate limited, no contact fields; weekly moderation runbook in `docs/backend/trust-contracts.md` (#130) |
| Fair-housing guardrails                           | Done            | No scores, grades, rankings, or demographic/crime/school fields; nearby orders by cost and distance only, banned-field tests (#128)                                |

## Operations

| Item                                | Status          | Evidence / next step                                                                                                            |
| ----------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| DynamoDB provisioned                | Done            | Table `culdei` us-east-1 on-demand, GSIs, PITR, deletion protection, TTL; snapshot v3 published, v2 is rollback (#141)          |
| IAM least privilege, no access keys | Done            | `culdei-runtime` on the SSR compute role only; publisher policy unattached; no keys created                                     |
| Budget and cost alerts              | Done            | Budget `culdei-cost` $5/month with 50/100/200% actual alerts to the owner email; alerts notify, they do not cap spend           |
| Spacemail payment method                          | Blocked         | contact@culdei.com is on a Spaceship Spacemail Pro trial ($0 now, renews Feb 1, 2027 at $18.88/2 years, auto-renew on, no payment method added yet). Add a payment method before Feb 1, 2027 or the mailbox, Terms contact, and Realtor revocation inbox lapse |
| CloudWatch capacity/5xx alarms      | Blocked         | Alarms applied Jan 2, 2027; SNS subscription confirmation pending, so notification delivery is not proven. Runbook: `docs/backend/cloudwatch-alarms.md` |
| CSP report-only                     | Done            | `Content-Security-Policy-Report-Only` on every route, no report endpoint (collecting violations would be analytics); enforcing CSP is a later step after a clean report-only period |
| Analytics / error reporting         | Done            | Same-origin analytics and client error reports enabled Jan 2, 2027 with Donray approval and privacy copy in the same change; no cookies/IDs, DNT/GPC honored client and server, events stored as DynamoDB day-partition items (400-day TTL), errors log-only; Sentry still off, no account (#129). Deployed runtime IAM policy must carry the `ANALYTICS#*` PutItem grant or event writes drop silently |
| CI gates every PR                   | Done            | Format, lint, typecheck, coverage floors, build, perf budget, Playwright; green through PR #228                                      |
| Accessibility automated checks      | Done            | Axe zero on all routes, 390px and 320px reflow pinned (#137)                                                                    |
| Manual screen-reader journey        | Blocked         | Script ready (`docs/design/manual-screen-reader-journey.md`); VoiceOver/NVDA pass on real assistive technology still owed (#137) |
| Production performance proof        | Blocked         | Lab CLS 0 and payload budget in CI; `npm run perf:proof` measures a running server or the deployed site (routes, bytes, noindex and CSP report-only headers); proof at launch shape still waits on traffic (#139) |

## Exact remaining Donray decisions

Nothing below is agent-decidable. Each needs Donray's explicit word.

1. **Launch and indexation** (#142/#135): flip gated places to
   indexable, remove noindex, submit the sitemap. Domain is already
   connected; this is the actual launch call.
2. **Held-out validation standard** (#131): accept the triangulated
   free harness, or approve spending/permission for paid sale data.
   Blocks the dataQuality gate and any accuracy claim.
3. **Data freeze acceptance** (#142): freeze the named snapshot
   (prep: `node scripts/data-freeze-manifest.mjs`), including
   accepting any gate still unsigned at freeze time.
4. **Terms operator, contact, liability** (#142): operator, dedicated
   email, and $100 cap approved Jan 2, 2027 and Terms published the
   same day with a truthful not-yet-active placeholder for
   contact@culdei.com. Remaining Donray decision: $18.88/2-year
   Spacemail Pro spend approval (`docs/legal/dedicated-email-research.md`),
   then mailbox activation and the one-line placeholder swap.
   Blocks the legalCopy gate until the mailbox is active and tested.
5. **Spacemail payment method**: add before Feb 1, 2027
   renewal ($18.88/2 years) or contact@culdei.com lapses.
   Realtor notice itself is done: sent Jan 2, 2027, 10:45 AM
   EST from contact@culdei.com, verified in Sent (#130).
6. **SNS confirmation** (#129/#141): CloudWatch alarms are
   applied; confirm the SNS subscription from the owner inbox
   so alarm email actually arrives. Seed v3 is live and verified.
7. **Manual screen-reader pass** (#137): human tester on real
   VoiceOver/NVDA using the script in docs/design.
8. **Price-tier classification** (#187): user scenario that may
   affect the verdict, or context that never does. Blocks wiring.
9. **Future versions** (#143-#145): V1.x compare, V2 accounts and
    email, V3 monetization. Money and identity gates, not MVP.
    Decision table and measurable gates: `docs/evidence/future-gates.md`.

## Launch sequence (when Donray approves)

1. Clear or explicitly accept every Blocked item above.
2. Freeze the launch snapshot; record pointer version and rollback target.
3. Verify health, Hamburg golden, ZIP 70506, and the noindex header
   on culdei.com.
4. Flip only gated places to indexable; submit the sitemap.
5. Watch budget alerts, health, and corrections for the first week.

Traceability: PRD Space `housing-cost-website-prd`, backend spec
`culdei-backend-spec-2`, frontend spec `culdei-frontend-spec`,
design Spaces, `docs/design/never-lost.md`, and tickets #118,
#119, #122, #123, #128, #129, #130, #135, #136, #137, #139,
#140, #141.
