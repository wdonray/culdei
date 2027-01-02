# Launch place selection (#119)

## Verified constraints (settled rules)

- Launch 25–50 quality-gated Google place pages; other covered places are
  tool-only. No scaled thin pages, place scores, grades, invented metrics, or
  testimonials (marketing rule, `.agents/marketing.md`).
- Context never affects verdict, nearby order, alerts, pricing, or
  recommendations. No safety/school/diversity scores, grades, rankings, or
  filters (legal rule, `.agents/legal.md`).
- Hamburg-class small places remain tool-only (#119 acceptance criteria).

## Provisional candidate list

`data/launch-places.json` holds 44 candidates plus Hamburg as tool-only.
Candidates are diversity slots only: 30 states, all four Census regions
(Northeast 8, Midwest 11, South 15, West 10), a mix of large- and mid-metro
places, no state above 4 candidates. Selection asserts nothing about search
demand, prices, population, or rankings; no live SERP or data value was
invented or checked in this lane. GEOID, source vintage, and source date are
`null`/pending until the data pipeline fills them from Census/FHFA sources.

44 is deliberate headroom inside the 25–50 launch band: candidates that fail
a gate drop to tool-only or excluded, and the launch set must still land at
25–50 without lowering a gate to fill the count.

## Gates (all must pass before `launchReady` may become true)

1. **Data quality** — modelled-price gates in `modelled-price.md` pass
   (ACS CV, true county HPI, vintage recorded).
2. **Nearby coverage** — enough covered nearby places to render the nearby
   comparison honestly, ordered only by the settled cost/distance rules,
   never by context.
3. **Source and date** — every displayed figure carries its source label and
   date; stale vintage fails the gate.
4. **Unique intro** — a human-reviewed intro written for that place, grounded
   in its own verified cost data and geography, not a template with the name
   swapped. Reuse check: intro must fail a swap test (it would be false or
   meaningless for another candidate) and must contain no score, grade,
   ranking, safety/school/diversity claim, or banned selling language.
5. **SERP review** — live search-results review for the place's cost-intent
   queries, recorded with date and queries checked. Status is `not-run` for
   every candidate; this lane did not run it and no SERP result is claimed.
6. **Legal copy** — page copy passes the legal guardrails, including outbound
   link rules (Homes.com homepage plain text only; Realtor.com homepage only
   after notice and attribution, notice not sent; no Zillow/Redfin/deep,
   filter, logo, or branded links).

## Blocked

- Live SERP review: all 31 proposed places observed Jan 1, 2027 (below).
  Unique intros: all 31 written from the pool evidence record, gate-passing
  pairwise, PM/designer/legal/marketing reviewed Jan 1, 2027
  (`shared/place-intros.ts`); they render only on tool-only noindex pages.
  Remaining gates (data quality sign-off, nearby coverage, source/date,
  legal copy) plus Donray launch approval still block publication.
  Therefore **no candidate is launch-ready** and no place page may publish
  from this list as-is.
- Hamburg, NJ stays tool-only even though it is the vertical-slice place.

## Launch-set proposal (Jan 1, 2027, #119)

Record: `data/launch-set-proposal.json`, logic in `shared/launch-set.ts`,
tests in `tests/launch-set.test.ts`. This is a proposal, not a status
change: every candidate stays `candidate-provisional`, `launchReady`
stays false, Hamburg stays tool-only, and nothing is indexed or published.

All 44 candidates pass the relative-MOE indexable band (widest 875 bps
against the 1500 bps gate) and the place-level tax and insurance gates,
so the assumptions fallback level is `place` for all 44. Ranking therefore
orders evidence strength only: penalty bps = relative MOE + backtest
absolute error + 0.25 x tax MOE + 0.1 x insurance median-bin MOE +
county-weight spread / 10, plus 1000 per failed assumptions gate (none
trigger). The penalty is internal ordering, never a place score or grade.
Backtest error is against a later ACS estimate, not held-out sale prices.

Cut line: greedy selection in penalty order under diversity caps (state
max 2; Northeast 5, Midwest 8, South 11, West 7) proposes **31 places**
across 24 states (Northeast 5, Midwest 8, South 11, West 7; 18 large-metro,
12 mid-metro, 1 small-metro). The 13 reserves are held only by a named cap
and form the promotion queue in rank order if a proposed place fails a
later gate. No gate was lowered to fill the count.

| Rank | Place | Region | Metro | Rel. MOE bps | Backtest err bps | Largest county share bps | Penalty bps | Disposition |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Colorado Springs, CO | West | mid-metro | 67 | 122 | 10000 | 291 | proposed |
| 2 | Phoenix, AZ | West | large-metro | 82 | 202 | 10000 | 353 | proposed |
| 3 | Fresno, CA | West | mid-metro | 132 | 136 | 10000 | 381 | proposed |
| 4 | Omaha, NE | Midwest | mid-metro | 96 | 229 | 10000 | 419 | proposed |
| 5 | Tampa, FL | South | large-metro | 201 | 13 | 10000 | 422 | proposed |
| 6 | Spokane, WA | West | mid-metro | 124 | 194 | 10000 | 439 | proposed |
| 7 | Richmond, VA | South | mid-metro | 215 | 77 | 10000 | 462 | proposed |
| 8 | Cleveland, OH | Midwest | large-metro | 270 | 30 | 10000 | 464 | proposed |
| 9 | Indianapolis, IN | Midwest | large-metro | 102 | 363 | 10000 | 554 | proposed |
| 10 | Sacramento, CA | West | large-metro | 177 | 265 | 10000 | 558 | proposed |
| 11 | Salt Lake City, UT | West | large-metro | 260 | 137 | 10000 | 586 | proposed |
| 12 | Raleigh, NC | South | large-metro | 186 | 295 | 9929 | 622 | proposed |
| 13 | Orlando, FL | South | large-metro | 253 | 114 | 10000 | 627 | proposed |
| 14 | Atlanta, GA | South | large-metro | 243 | 179 | 9067 | 654 | proposed |
| 15 | Milwaukee, WI | Midwest | large-metro | 147 | 442 | 10000 | 687 | proposed |
| 16 | Kansas City, MO | Midwest | large-metro | 137 | 43 | 5887 | 699 | proposed |
| 17 | Albany, NY | Northeast | mid-metro | 293 | 45 | 10000 | 715 | proposed |
| 18 | Charlotte, NC | South | large-metro | 111 | 541 | 10000 | 720 | proposed |
| 19 | Boise, ID | West | mid-metro | 116 | 460 | 10000 | 726 | proposed |
| 20 | Charleston, SC | South | mid-metro | 346 | 31 | 8886 | 733 | proposed |
| 21 | St. Louis, MO | Midwest | large-metro | 319 | 248 | 10000 | 735 | proposed |
| 22 | Minneapolis, MN | Midwest | large-metro | 117 | 540 | 10000 | 762 | proposed |
| 23 | Syracuse, NY | Northeast | mid-metro | 373 | 150 | 10000 | 771 | proposed |
| 24 | Wilmington, DE | South | mid-metro | 408 | 46 | 10000 | 791 | proposed |
| 25 | Las Vegas, NV | West | large-metro | 78 | 603 | 10000 | 805 | reserve |
| 26 | Nashville, TN | South | large-metro | 141 | 584 | 10000 | 808 | proposed |
| 27 | Portland, OR | West | large-metro | 102 | 631 | 9965 | 821 | reserve |
| 28 | Denver, CO | West | large-metro | 109 | 687 | 10000 | 888 | reserve |
| 29 | Austin, TX | South | large-metro | 144 | 631 | 9439 | 926 | proposed |
| 30 | Columbus, OH | Midwest | large-metro | 130 | 730 | 9748 | 975 | proposed |
| 31 | Des Moines, IA | Midwest | mid-metro | 173 | 777 | 9974 | 1071 | reserve |
| 32 | Allentown, PA | Northeast | mid-metro | 305 | 635 | 10000 | 1215 | proposed |
| 33 | Scranton, PA | Northeast | small-metro | 249 | 813 | 10000 | 1312 | proposed |
| 34 | New Orleans, LA | South | mid-metro | 235 | 902 | 10000 | 1370 | proposed |
| 35 | Dallas, TX | South | large-metro | 170 | 1064 | 9455 | 1440 | reserve |
| 36 | Baltimore, MD | South | large-metro | 149 | 1205 | 10000 | 1445 | reserve |
| 37 | Cincinnati, OH | Midwest | large-metro | 335 | 1067 | 10000 | 1568 | reserve |
| 38 | Newark, NJ | Northeast | large-metro | 291 | 1069 | 10000 | 1631 | proposed |
| 39 | Rochester, NY | Northeast | mid-metro | 342 | 1138 | 10000 | 1689 | reserve |
| 40 | Detroit, MI | Midwest | large-metro | 157 | 1518 | 10000 | 1801 | reserve |
| 41 | Pittsburgh, PA | Northeast | large-metro | 246 | 1420 | 10000 | 1850 | reserve |
| 42 | Houston, TX | South | large-metro | 122 | 1800 | 9785 | 2045 | reserve |
| 43 | Buffalo, NY | Northeast | mid-metro | 332 | 1745 | 10000 | 2305 | reserve |
| 44 | Birmingham, AL | South | mid-metro | 556 | 1876 | 9963 | 2680 | reserve |

Reserve reasons:

- Rank 25 Las Vegas, NV: Region cap 7 for West reached by stronger-evidence places.
- Rank 27 Portland, OR: Region cap 7 for West reached by stronger-evidence places.
- Rank 28 Denver, CO: Region cap 7 for West reached by stronger-evidence places.
- Rank 31 Des Moines, IA: Region cap 8 for Midwest reached by stronger-evidence places.
- Rank 35 Dallas, TX: Region cap 11 for South reached by stronger-evidence places.
- Rank 36 Baltimore, MD: Region cap 11 for South reached by stronger-evidence places.
- Rank 37 Cincinnati, OH: State cap 2: OH already has 2 proposed places with stronger evidence.
- Rank 39 Rochester, NY: State cap 2: NY already has 2 proposed places with stronger evidence.
- Rank 40 Detroit, MI: Region cap 8 for Midwest reached by stronger-evidence places.
- Rank 41 Pittsburgh, PA: State cap 2: PA already has 2 proposed places with stronger evidence.
- Rank 42 Houston, TX: Region cap 11 for South reached by stronger-evidence places.
- Rank 43 Buffalo, NY: State cap 2: NY already has 2 proposed places with stronger evidence.
- Rank 44 Birmingham, AL: Region cap 11 for South reached by stronger-evidence places.

### SERP observation (Jan 1, 2027)

Web search tool, one query for each of 12 candidates across evidence
tiers and query classes. Not a Google scrape; AI Overview presence is not
observable through this tool and no rank or search-volume claim is made.

| Place | Query | Top result types observed |
| --- | --- | --- |
| colorado-springs-co | Colorado Springs housing costs can I afford to buy | portal buying guide (opendoor.com); affordability calculator with score (monitorbankrates.com); city cost guide (ondenver.com); market data page (housingmarket.com) |
| phoenix-az | cost to live in Phoenix Arizona housing costs | cost-guide aggregators (reverbico.com, expatica.com, salary.com); local agent guide (pamelahobbsrealestate.com); rental portal comparison (rentcafe.com) |
| tampa-fl | can I afford to live in Tampa Florida | rental portal guide (zumper.com); state cost guide (floridaindependent.com); affordability calculator with score (monitorbankrates.com); cost-guide aggregators (calcsmith.net, expatica.com) |
| cleveland-oh | cost to live in Cleveland Ohio | cost-guide aggregators (costliving.org, expatica.com, numbeo.com); rental portal guide (apartments.com); household-basket guide (locationatlas.com) |
| kansas-city-mo | Kansas City housing costs can I afford to live there | relocation cost guide (relocatefacts.com); affordability calculator for the Kansas side, wrong-state match (monitorbankrates.com); cost-guide aggregator (costliving.org); market score page (realtiq.app) |
| charleston-sc | Charleston SC cost to live housing costs | video result from a local agent (youtube.com); cost-guide aggregators (salary.com, wise.com, calcsmith.net); local agent guide (sccoastalislandhomes.com) |
| allentown-pa | Allentown PA housing costs cost of living | rental portal guide (apartments.com); household-basket guide (locationatlas.com); relocation cost guide (relocatefacts.com); cost-guide aggregators (wise.com, metroresearch.org) |
| scranton-pa | cost to live in Scranton Pennsylvania | rental portal guide (apartments.com); cost-guide aggregators (expatica.com, wise.com, citycost.org, salaryliving.com); household-basket guide (locationatlas.com) |
| newark-nj | Newark NJ housing costs cost of living | cost-guide aggregators (costliving.org, expatica.com, citycost.online); relocation cost guide (relocatefacts.com); portal city guide (redfin.com) |
| las-vegas-nv | Las Vegas housing costs cost to live | state/local cost guides (nevadainformation.com, lasvegasrelocationteam.com); cost-guide aggregators (costliving.org, reverbico.com); agent guide (rrr.homes) |
| des-moines-ia | Des Moines Iowa housing costs cost of living | cost-guide aggregators (costliving.org, expatica.com); graded town page (townratings.com); metro profile (metroresearch.org); city guide (usasymbol.com) |
| birmingham-al | can I afford to live in Birmingham Alabama | affordability calculator with score (monitorbankrates.com); relocation cost guide (relocatefacts.com); cost-guide aggregators (expatica.com, costliving.org, ocity.org) |

Findings: cost-guide aggregators and rental-portal guides dominate,
answering with one rent-led monthly figure; affordability calculators
that appear lead with a score and an income rule; city, metro, and county
figures are often mixed without naming the switch (a Kansas City query
surfaced the Kansas-side city); local agent and video guides rank for some
mid and small metros. Culdei must differ by answering the entered monthly
budget and cash directly: lender and owning-before-utilities totals,
minimum cash, modelled range with source and vintage, nearby lower-cost
places, and no score, grade, or single cost-of-living index.

### SERP observation, remaining proposed places (Jan 1, 2027)

Same method: web search tool, one cost-intent query per place, result
types only, no rank or volume claims. Together with the 12-candidate
sample above (9 of which are proposed places), all 31 proposed places
have an observed SERP record.

| Place | Query | Top result types observed |
| --- | --- | --- |
| albany-ny | cost to live in Albany NY housing costs | calculator/aggregator with cost index (salary.com); modelled household-budget aggregator (locationatlas.com); Numbeo-based aggregator (expatica.com); city guide (usasymbol.com) |
| atlanta-ga | cost to live in Atlanta GA housing costs | index aggregator (costliving.org); local relocation guides (upgradeatlanta.com); calculator/aggregator (salary.com); cost-to-own calculator guide (movewithmomentum.com) |
| austin-tx | cost to live in Austin TX housing costs | market/cost-to-own analysis (turbohome.com); local relocation guide (movetoaustin.org); index aggregator (costliving.org); agent guide (themanginteam.com) |
| boise-id | cost to live in Boise ID housing costs | index aggregator (costliving.org); local agent guide (boisegroup.com); calculator/aggregator (salary.com); rental-portal city comparison (apartments.com) |
| charlotte-nc | cost to live in Charlotte NC housing costs | local moving guides (nexlvlcharlotte.com, charlottehomelife.com); calculator/aggregator (salary.com); rental-portal city comparison (apartments.com) |
| columbus-oh | cost to live in Columbus OH housing costs | budget guide (reverbico.com); index aggregator (costliving.org); rental-portal city comparison (apartments.com); agent income-needed guide (betterhomestrategy.com) |
| fresno-ca | cost to live in Fresno CA housing costs | index aggregator (costliving.org); cash-buyer local guide (cashforhousesfresnoca.com); cost aggregators (citycost.online, relocatefacts.com) |
| indianapolis-in | cost to live in Indianapolis IN housing costs | broker/agent guides (yourrealtylink.com, deboorgroup.com); calculator/aggregator (salary.com); Numbeo-based aggregator (expatica.com); fintech cost aggregator (wise.com) |
| milwaukee-wi | cost to live in Milwaukee WI housing costs | index aggregator (costliving.org); budget guide (reverbico.com); modelled household-budget aggregator (locationatlas.com); portal market page (realtor.com) |
| minneapolis-mn | cost to live in Minneapolis MN housing costs | index aggregator (costliving.org); agent guide (mktrealestateadvisors.com); modelled household-budget aggregator (locationatlas.com); Numbeo-based aggregator (expatica.com) |
| nashville-tn | cost to live in Nashville TN housing costs | budget guide (reverbico.com); MLS/agent guide (nashvillesmls.com); index aggregator (costliving.org); relocation guide (slowersundays.com) |

| new-orleans-la | cost to live in New Orleans LA housing costs | index aggregator (costliving.org); modelled household-budget aggregator (locationatlas.com); calculator/aggregator (salary.com); rental-portal city comparisons (apartments.com) |
| omaha-ne | cost to live in Omaha NE housing costs | index aggregator (costliving.org); city guide (usasymbol.com); modelled household-budget aggregator (locationatlas.com); agent guide (justinogburn.com); relocation aggregator (relocatefacts.com) |
| orlando-fl | cost to live in Orlando FL housing costs | index aggregator (costliving.org); cost-to-own calculator guides (movewithmomentum.com, pozek.com); agent guide (serhantorlando.com); rental-portal city comparison (apartments.com) |
| raleigh-nc | cost to live in Raleigh NC housing costs | index aggregator (costliving.org); calculator/aggregator (salary.com); agent line-by-line guide (tidalrealtypartners.com); rental-portal city comparisons (apartments.com) |
| richmond-va | cost to live in Richmond VA housing costs | index aggregator (costliving.org); Numbeo-based aggregators (wise.com); calculator/aggregator (salary.com); relocation guide (smover.co); agent guide (dogwoodhomesrealty.com) |
| sacramento-ca | cost to live in Sacramento CA housing costs | index aggregator (costliving.org); lender budget guide (jvmlending.com); calculator/aggregator (salary.com); Numbeo-based aggregator (expatica.com); relocation aggregator (relocatefacts.com) |
| salt-lake-city-ut | cost to live in Salt Lake City UT housing costs | index aggregator (costliving.org); budget guide (reverbico.com); modelled household-budget aggregator (locationatlas.com); city guide (usasymbol.com); calculator guide (calcsmith.net) |
| spokane-wa | cost to live in Spokane WA housing costs | index aggregator (costliving.org); agent guide (havenrealestategroup.com); modelled household-budget aggregator (locationatlas.com); state guide (washingtoninformation.com); rental-portal city comparison (apartments.com) |
| st-louis-mo | cost to live in St Louis MO housing costs | index aggregator (costliving.org); calculator/aggregator (salary.com); modelled household-budget aggregator (locationatlas.com); budget guide (reverbico.com); Numbeo-based aggregator (expatica.com) |
| syracuse-ny | cost to live in Syracuse NY housing costs | Numbeo-based aggregator (expatica.com); city guide (usasymbol.com); calculator/aggregator (salary.com); portal market page (realtor.com); modelled-scenario aggregator (everycityintheusa.com) |
| wilmington-de | cost to live in Wilmington DE housing costs | rental-portal cost page (apartments.com); modelled household-budget aggregator (locationatlas.com); city guide (usasymbol.com); portal market page (realtor.com); Numbeo-based aggregator (expatica.com) |

Findings across all 31: index and modelled-budget aggregators plus
local agent and relocation guides dominate; rental portals appear
mainly as city-vs-city comparisons or market pages. None answers the
entered monthly budget and cash directly, which remains the Culdei
difference recorded above.

### Unique-intro gate

Measurable requirements, enforced by `introGateFailures` in
`shared/launch-set.ts`: 55-90 words; at least 3 numeric facts from the
evidence record (modelled range, tax anchor, utilities basket, uncertainty
width); data vintage year named; swap test (false for another candidate);
no crime, school, demographic, score, grade, ranking, or steering
language; no em dashes. Duplicate check across the set: pairwise 5-word
shingle Jaccard overlap at most 0.20. Designer, PM, and marketing reviewed
the three exemplars below on Jan 1, 2027. Later the same day all 31
intros were written from `data/pool-evidence.json` figures (modelled
range, tax, insurance, utilities anchors) into `shared/place-intros.ts`,
reviewed by PM, designer, legal, and marketing, and pinned by tests to
pass this gate pairwise. Exemplar figures below are superseded by the
pool record where they differ. Intros render only behind the existing
launch fence: tool-only, noindex, `launchReady` false.

**phoenix-az (large-metro, 66 words).** Phoenix is modelled from the Census ACS 2020-2024 median home value trended with FHFA county prices, giving a current range near $442,000 to $450,000 before any listing is considered. The median property tax anchor is about $1,850 a year and the utilities basket about $390 a month, so the monthly question here is mostly the loan itself. Enter your budget and cash to see both totals.

Review: designer/PM/marketing reviewed 2027-01-01: leads with modelled range and vintage, tax and utilities as place facts, one clear next action, no steering language.

**allentown-pa (mid-metro, 62 words).** In Allentown the ACS 2020-2024 median, trended by FHFA county prices, models a typical home near $249,000 to $265,000, a wider uncertainty band than larger metros carry. Property tax is the line to watch: the median anchor is about $3,829 a year, with utilities near $389 a month. Culdei compares your monthly budget and cash on hand against that full owning cost.

Review: designer/PM/marketing reviewed 2027-01-01: uncertainty width stated plainly, tax anchor is the place-specific hook, both verdict axes named.

**scranton-pa (small-metro, 64 words).** Scranton models lower than most candidates: the ACS 2020-2024 median trended with FHFA county prices lands near $187,000 to $196,000. The offset is running cost, with a median property tax anchor near $3,224 a year and a utilities basket near $440 a month, the highest of these three examples. Check whether your budget and cash cover the whole monthly picture, not just the price.

Review: designer/PM/marketing reviewed 2027-01-01: price-versus-running-cost contrast is evidence-only, no character claims about the place.

### Decision table

| Decision | Who | Why | Implementation effect | Blockers |
| --- | --- | --- | --- | --- |
| Propose 31, reserve 13 | Marketing + PM + designer + legal | Evidence order under diversity caps; every exclusion named | `data/launch-set-proposal.json` only; no status change | Display, nearby, intro-per-place, and legal-copy gates still pending per place |
| Penalty is internal only | Legal + PM | A public ordering would read as a place ranking | Never rendered, never in sitemap or copy | None |
| Intro gate thresholds | Designer + PM + marketing | Measurable uniqueness instead of a promise | `shared/launch-set.ts` + tests | None for intros; launch still gated |
| 31 intros + full SERP review | PM + designer + legal + marketing | Place-specific evidence copy; observed result types per place, no rank claims | `shared/place-intros.ts`, gates uniqueIntro/serpReview true in `app/data/site.ts` | Data/nearby/source/legal-copy gates and Donray launch approval |
