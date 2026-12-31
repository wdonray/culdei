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

- Live SERP review: not run. Unique intros: not written. Data/nearby/source
  gates: pending the county rerun and pipeline. Therefore **no candidate is
  launch-ready**, #119 acceptance is not met, and no place page may publish
  from this list as-is.
- Hamburg, NJ stays tool-only even though it is the vertical-slice place.
