# Nearby count research (#128)

Jan 1, 2027. Donray asked why nearby shows only three places and
asked for research before any change. Five perspectives: PM,
designer, backend/data, marketing, legal. Research only; no code,
display, or method change in this slice.

## Plain answer

Three is right as the first view and wrong as an unexplained
ceiling. Same-radius depth already exists for most origins at equal
quality, so expansion should reveal it on request. Hamburg is the
hard case: exactly three qualify within 25 miles, and only a
separately labeled farther tier helps there. Lowering the $50
threshold buys noise. A radius control solves a problem the
adaptive radius already solved and creates empty states.

The immediate defect is labeling, not count: the panel never states
its radius or threshold, so three reads as arbitrary scarcity. The
subhead should say, in one line: at least $50 less a month, within
the actual straight-line miles of the entered place, lowest monthly
cost first.

## Quantified evidence (45 origins, ratified scenario)

Rebuilt snapshot identical to committed `data/nearby-evidence.json`;
ordering replication matched 45/45 origins. Counts are scenario
counts (20% down, 721 bps); displayed deltas recompute from user
inputs and per-user counts will shift somewhat.

Qualifying places per origin, median, saving at least $50/month:
1 within 10 miles, 6 within 25, 22 within 50, 39 within 75, 59
within 100. Radius is the whole story; threshold barely moves
counts ($0/$25/$50/$100 medians at 25 miles: 7/7/6/6).

At the current adaptive radius and $50 threshold: median 6
qualifying, 37 of 45 origins have a fourth row, 30 fill five, 26
have at least six, 13 at least ten, 8 have exactly three (Newark,
Cleveland, Denver, Sacramento, Detroit, Milwaukee, Kansas City,
Hamburg).

Same-radius rows 4 to 10 are not farther, smaller, or noisier than
the shown three: median distance 16.5 vs 17.0 miles, median saving
about $457 vs $710 a month, median relative MOE 7.0% vs 7.7%. The
only cost of showing them is smaller, still material, savings.

Hamburg: exactly 3 within 25 miles at $50 (also at $25 and $100);
21 within 50 miles. Its fourth row inside 25 miles saves $1 a
month. A 50-mile farther tier would show savings over $1,100 a
month (Bangor, Honesdale, Monticello, Easton, Pen Argyl, PA/NY),
dwarfing the shown list, so labeling and ordering honesty are the
whole design problem there.

Widening one radius step and re-ranking into one list displaces a
shown row from the top three for 42 of 45 origins and moves median
top-three distance from 17.0 to 40.2 miles, relative MOE 7.7% to
10.5%. Farther rows must append under their own label, never
re-sort into the shown three.

Lowering the threshold: $50 to $25 adds a fourth row for 2 origins;
all 27 marginal rows under $50 save $10 to $36 a month, every one
inside its own approximate MOE. It does not fix Hamburg.

CDP inclusion would grow the pool 7,570 to 11,220 and Hamburg's
25-mile count from 3 to 9, but its entire top four becomes lake or
seasonal CDPs with relative MOE up to 24.2%. Exclusion is what
keeps Hamburg at three; coverage does not depend on CDPs. The
ratified large-suburban-CDP rule remains the path, not count
expansion.

Implementation note: the committed snapshot stores only top five
per origin. Anything beyond showing five requires shipping the pool
or per-origin candidate lists, not just UI work.

## Competitor and legal findings

No affordability calculator shows nearby cheaper places at all;
Redfin and NerdWallet end at a price or payment. Homes.com's
curated comparison table uses three nearby neighborhoods; portal
lists of ten are internal-link meshes, not cheaper-place claims.
Culdei's differentiation is modelled full owning-cost difference
with drivers, not row count. More rows are not an SEO gain: nearby
targets are mostly tool-only places, and scaled thin pages are the
launch guardrail.

Legally, more rows and user-initiated expansion reduce curation and
are the less-restrictive alternative; the risk is presentation.
Guardrails: same cost/distance order throughout, no tiers, badges,
top pick, or paid placement; disclose radius, threshold, ordering,
and shown-versus-qualifying count; never call 75 to 100 miles
nearby without the number; keep banned demographic, crime, school,
and score fields out of ranking; same inputs, same list for
everyone. Pool exclusions are a larger omission surface than row
count and stay documented with the pending CDP rule.

## Decision table

| Option | Verdict | Order and guardrails |
| --- | --- | --- |
| Keep 3 | Adopt as first view, reject as ceiling | Criteria in subhead first: threshold, actual radius, ordering. |
| Show more, same radius | Adopt, primary expansion | Existing pattern, cap 5 now, about 6 only if data ships; exact-count label naming radius; originals never move; render all rows for print. Hamburg gains nothing here. |
| Widen radius, labeled | Adopt as second stage only | One append-only farther section after reserves run out, own heading with miles and threshold, cap +3, never re-rank or displace shown rows, drop the word nearby at 75 to 100 miles. Only lever that helps Hamburg-like origins. |
| Lower $50 threshold | Reject | Buys 27 noise rows across 45 origins, all inside MOE; label would disclose weakness without adding decision value. |
| User radius control | Defer to V1.x Compare | Legally autonomy-friendly but adds a pre-answer decision, empty states at 10 miles (only 10 of 45 origins have three), and commute misreading of straight-line miles. Revisit only on proven demand. |

One expansion button at a time: same radius first, farther second.
Any implementation ships through the artifact-first loop with
full-page desktop and 390px designer review, and after the #128
display blockers (user-input recomputation, attribution, CDP rule)
rather than ahead of them.
