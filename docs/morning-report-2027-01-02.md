# Culdei morning report, Jan 2, 2027

Plain summary for Donray. The site is up at culdei.com, still
hidden from search (`noindex`), and not launched. Nothing that
spends money, launches, or changes legal wording was decided
overnight. Those calls are listed at the end, for you.

## Checked live this morning (Jan 2, 2027, main `0f70180`)

- Health: `GET https://culdei.com/api/health` returned 200,
  `status: ok`, `dataMode: live`. Real data is serving, not
  sample data.
- Hidden from search: home, Places, Hamburg, health, and
  robots.txt all returned the header
  `X-Robots-Tag: noindex, nofollow`. Pages also carry
  `<meta name="robots" content="noindex, follow">`.
  robots.txt allows crawling (so search engines can see the
  noindex) and blocks only `/api/`. The sitemap lists 10 pages
  and no place pages. It has not been submitted anywhere.
- Favicon: present. `/favicon.ico` and `/favicon.svg` return
  200, and pages link the icon set.
- ZIP 70506: the live place search returns exactly two choices,
  Lafayette, LA and Scott, LA, marked ambiguous. It never
  silently picks one.
- Hamburg golden check ($3,500 budget, $50,000 cash), read from
  the live Hamburg page: modelled price $336,153, owning
  $3,483.49 a month, lender part $3,063.30, utilities $408.72,
  minimum cash $33,248.71. Nearby, in order: Matamoras, PA
  ($2,576), Port Jervis, NY ($2,897), Franklin, NJ ($3,341).
  All match the expected numbers exactly.
- One limit on this check: direct POST calls to
  `/api/calculate` from the agent machine were held by an
  approval gate and timed out, so the golden numbers above
  come from the live Hamburg page payload (same calculation,
  server-rendered), not from a fresh calculate POST. Worth one
  manual submit on the homepage to see the result screen end
  to end.
- Places search alignment (your Jan 1 screenshot): fixed.
  PR #215 aligned the button with the input (same 52px height,
  label-stack offset), and PR #219 verified alignment in the
  visual QA sweep. No further change was needed.

## Done overnight

Merged to main, CI green, through PR #228. In plain terms:

- Any-ZIP coverage is live (seed v3, 7,579 places): a ZIP that
  spans two towns asks you to choose; uncovered ZIPs say so
  honestly instead of guessing a nearby town (#205, #123).
- Places page: search first, browse by state, featured places
  kept separate from coverage (#203, #135).
- Launch places: 31 proposed places with unique intros and
  search-result review done; nearby and source/date gates
  signed for seed v3 only. Data-quality and legal-copy gates
  stay unsigned. Nothing is indexable (#206, #207, #215).
- Validation honesty: first real sale-price checks (CT/PA deed
  data and a national county check) are recorded with their
  error numbers. They do not yet support an accuracy claim,
  and the site does not make one (#216, #217, #218).
- Trust pages, guides, and corrections intake: privacy,
  methodology, and terms say only what is true; the corrections
  form is open; guides were rewritten in plain English
  (#200, #208, #222).
- Hardening and speed: API limits and error handling, CSP
  report-only, cache bounds, license and data-refresh gates
  (hash checked before parsing, allowlisted sources), lighter
  icons, visual QA fixes (#210 to #214, #219 to #221, #223,
  #224, #228).
- Domain: culdei.com and www serve the site over HTTPS.
  Connected is not launched; every route stays noindex.
- CloudWatch alarms are applied in AWS. The SNS email
  subscription still needs confirmation from the inbox, so
  alarm email is not proven yet.

## Blocked (not on you, unless noted)

- SNS confirmation: one click in the owner inbox (see below).
- Held-out sale-price validation: no free national dataset
  proves the modelled prices yet. Next free sources are NJ
  and Florida records. Until then, no accuracy claim.
- Data freeze for launch: waits on the validation call above.
- Closing-cost state citations and automated inflation data:
  research gaps, current numbers stand with their labels.
- Manual screen-reader pass: script is ready; it needs a
  human on real VoiceOver or NVDA.
- Production performance proof at launch shape: lab numbers
  are clean; real-traffic proof waits for traffic.

## Decisions for Donray

Nothing below was decided for you. Each needs your word.

1. Launch and indexation: remove noindex, make gated places
   indexable, submit the sitemap. This is the launch call.
2. Money for held-out paid sale data, or accept the free
   triangulated checks as the standard. Blocks any accuracy
   claim and the data-quality gate.
3. Terms operator, contact, and liability wording. Agents
   will not invent it. Blocks the legal-copy gate.
4. Realtor.com prior notice: approve sending it, or keep the
   link off. Notice has not been sent.
5. Analytics and error reporting: built and off. Enabling
   needs your approval and a privacy-copy update together.
6. Price-tier classification (#187): should a price tier be
   able to change the verdict, or is it context only?
7. SNS confirmation: confirm the alarm subscription email so
   CloudWatch alarms can actually reach you.
8. Manual screen-reader pass: who runs it, and when.
9. Data freeze acceptance at launch, including any gate still
   unsigned at that point.
10. Future versions (compare, accounts/email, monetization):
    money and identity gates, not part of this launch.

Full checklist with evidence: `docs/launch-readiness.md`.
Gate evidence: `docs/evidence/launch-gate-signoff.md`.
