# Never get lost

Donray guidance, December 31, 2026: users must never get lost. Designers
control flow and direction: what the user sees and does, step by step.
Donray himself should not get lost in his own app.

## Acceptance checklist for every screen and state

- Where am I? Page title, step eyebrow, breadcrumb, or current nav state.
- What is the answer or purpose? One focal point before detail.
- What do I do next? One clear primary action, named with a verb.
- What changed? Loading, success, error, dirty, and stale states are visible
  in reserved space, with no layout shift.
- Where did focus go? Submit moves to the result; validation moves to the
  first error; dialogs trap focus, Escape closes, focus returns to opener.
  Result arrival uses scroll position, the step label, a small status dot,
  and a brief headline settle. Never ring or tint the whole result section.
  Keyboard focus on a heading uses a clear underline, not a giant box.
- How do I go back or escape? Change numbers, Cancel, menu Escape, footer
  and header navigation, and a clear path to Check a place.
- What is optional detail? Progressive disclosure after the answer:
  breakdown, cash, nearby, move context, assumptions, share.
- Result detail is headline verdict plus evidence plus in-page tabs,
  not a segmented control and not anchor scrollspy. The headline is
  the focal answer and always names both axes; a labeled Why this
  result evidence strip (money strongest, verdict word in the detail
  line, transparent tiles, never white answer cards) sits above the
  tab bar. One panel shows at a time (Monthly, Cash,
  Nearby, Context) with a Next footer guiding the reading order.
  Panels stay in the DOM hidden, never unmounted, for print,
  find-in-page, and crawling; print expands every panel. Assumptions,
  share, sources, and the disclaimer stay below the panels, always
  visible. Change numbers is an escape link, never a fifth tab. The
  tab bar sticks; there is no bottom sticky summary sandwiching content.
  No border under the tab bar in any state; separation is shadow only
  while stuck. Pointer tab clicks smooth-scroll only when the revealed
  panel top is out of meaningful view (deep in a long panel, or tabs
  near the viewport bottom), landing the bar stuck with the panel
  below; no scroll at the result top, none on keyboard arrow
  activation, already-selected click is a no-op, reduced motion
  instant, focus stays on the tab.
- Reduced motion and 390px: instant scroll, no spinner motion, one-line
  status, targets at least 44px, no sideways scroll.

## Screen audit

| Screen or state       | Orientation                                  | Next action                                       |
| --------------------- | -------------------------------------------- | ------------------------------------------------- |
| Home sample           | Step 1 Check a place, sample status          | See the result for Hamburg                        |
| Home edited           | Dirty status and Update label                | Update the result                                 |
| Home pending          | Spinner, Calculating, aria-busy              | Wait, focus stays on button                       |
| Home validation       | One-line field error                         | Fix focused first error                           |
| Home result           | Step 2 result, headline, summary tiles, tabs | Monthly, Cash, Nearby, Context, or Change numbers |
| Assumptions           | Dialog title, Cancel and Done                | Done recalculates, Cancel or Escape returns focus |
| Place page            | Breadcrumb, answer, stats, Next step form    | See my answer, then full breakdown                |
| Guides                | Guide list with read time                    | Read a guide or Check a place                     |
| Guide and trust pages | Tabs or byline, sections                     | Check a place or Read the guides                  |
| Error and stale       | Plain title, cause, preserved entries        | Try again or Check a place                        |
| Mobile menu           | Expanded state, current page                 | Choose a page or Escape to return focus           |
| Appearance            | Radiogroup, checked option                   | Arrow keys or tap Automatic, Light, Dark          |

## Design-first release process (Donray, December 31, 2026)

No frontend visual change ships from code alone. The order is fixed:

1. Design agent updates the design artifact first (core flow checkpoint),
   looks at the full page at desktop and 390px, and writes the
   justification: what changed, which common pattern it follows, and
   the exact measurements (container width, spacing scale, states).
2. Frontend builds to the artifact. The artifact is the target, not a
   suggestion; deviations need a designer decision recorded here.
3. Design agent reviews the build against the artifact with full-page
   desktop and 390px screenshots, element by element. Cropped or
   viewport-only screenshots do not count as evaluation.
4. Pass before release. A fail loops back to the builder; if the build
   cannot match the artifact, revert to the prior layout instead of
   shipping a mushed approximation.

Element guardrails from the December 31, 2026 regression:

- Result content spans the full page container (1200px shell, 1144px
  verdict content). Never cap summary, tabs, panels, or below-block to
  a narrow column inside the container.
- Spacing comes from the token scale only. A marker label (for example
  the $3,727 band marker) must clear the card below it by a full
  spacing step; touching or mushed spacing is a fail.
- Selected tab state is the filled pill plus aria-selected. No
  underline on tab labels; underline is for links and keyboard focus
  on headings, not a tab pattern.
- Every element is compared before release: header, hero, form,
  summary tiles, tab bar, axis bands and marker, panel card, rows,
  bars, total, next button, assumptions, share, sources, footer.

## Dec 31, 2026 result and CTA guardrails (PRs #157-#164)

- Cash detail is one stacked total bar on the needed/you-have scale with a
  labeled legend. It replaced the cash waterfall; do not bring the
  waterfall back.
- The headline is the focal answer and names both axes. The "Why this
  result" strip is evidence, demoted below the headline: transparent
  tiles, the money figure strongest, the verdict word only in the detail
  line. Tiles are navigation into the matching tab, never white answer
  cards competing with the headline.
- Arrival cue stays subtle: scroll position, step label change, small
  status dot, brief headline settle. No giant border, ring, shadow, or
  background tint around the whole result section.
- Full width means the full container (1200px shell, 1144px verdict
  content). The Dec 31 regression capped summary, tabs, panels, and the
  below-block at 800px inside that container; that cap is banned.
- Tab bar separation: no border under the tabs at rest or stuck; shadow
  only while stuck over panel content. Selected tab is the filled pill
  plus `aria-selected`, with no underline on the label. Axis band marker
  labels clear the card below by at least one full spacing step.
- Conditional tab reveal: pointer clicks smooth-scroll only when the
  revealed panel top is out of meaningful view (hidden above the sticky
  bar deep in a long panel, or barely showing near the viewport bottom),
  landing the bar stuck with the panel below. No scroll at the result
  top, no scroll on keyboard arrow activation, clicking the selected tab
  is a no-op, reduced motion scrolls instantly, and focus stays on the
  tab. Summary tiles and Next buttons navigate from elsewhere and always
  scroll to the tabs.
- Place entry is plain text. The select/datalist pattern was removed;
  do not reintroduce a select or datalist for place entry without a
  designer artifact decision first.
- CTA states: clean sample reads "See the result for Hamburg"; editing
  any input marks the shown answer as the previous result (stale banner,
  step label, status line) and relabels the CTA "Update the result for
  Hamburg"; pending disables repeat submits, shows a spinner and
  "Calculating your cost" with `aria-busy`, and keeps focus on the
  button; success scrolls to the result and focuses the verdict heading
  (instant under reduced motion); validation focuses the first error
  field. Dirty, pending, scroll, and focus behavior ship together, never
  as separate optional polish.

## Copy duplication guardrail (Dec 31, 2026)

Donray flagged too much unnecessary copy. Audit verdict: homepage
duplication, not volume everywhere; guides/trust keep substance.
Say each trust fact once per surface at the decision point. Panel
headings do not get narrating intro sentences. Privacy short form at
number entry is one quiet muted line, never a boxed lock callout:
"Not stored or logged. Saved only in this browser. Privacy" with
Privacy linked. The Privacy page carries sent-to-calculate detail.
No standalone How we make money page while Culdei has no ads,
affiliate links, or paid placements: no material connection exists
to disclose, unlike monetized competitors. One funding sentence
lives in Privacy; nearby order and outbound earns-nothing stay at
point of use. Future monetization needs point-of-use disclosure
before launch. Old /how-we-make-money redirects to /privacy.
Disclaimer once below the result plus footer.
Context-never-changes-order once in Context, not Nearby. Do not cut
legal/source/sample labels, step/status/Next/escape copy, or guide
and methodology substance for word count alone.

## Callout system (Jan 1, 2027)

One Callout component only: info, success, warning, action variants.
Compact content-sized height, no min-height void, 20px icon aligned
to first text line, 12px gap, 12/16 padding. Cash spare/gap, sample
place, stale/update pending, dirty result, and guide try action all
use it. Do not add one-off banner/callout classes.

Homepage initial state: prefilled sample numbers plus compact Sample
preview in hero; full result hidden until explicit submit (saved
numbers/hash may reveal). Do not pre-reveal full verdict below CTA.

Cleared/edited input state (Jan 1, 2027): preview amounts show only for
pristine sample or submitted-clean inputs. Editing or clearing before
submit replaces preview rows with one unavailable-content message
(Apple ContentUnavailableView pattern: icon, eyebrow, title, one sentence
naming monthly cost/cash needed/nearby once; never repeated "Not yet"
placeholder rows), CTA reads
"See the result", status and placeholder name the next step truthfully,
and validation focuses the first invalid field. After submit, editing or
clearing pauses the preview, keeps the previous result labeled previous,
and CTA reads "Update the result for Hamburg". Never "See the Hamburg
sample" for a button that validates, and never "Update the result" when
no result has been revealed.

## Accessibility journey audit (Jan 1, 2027, #137)

Screen-reader journey audited end to end (home sample, edit, validation,
submit, tabs, assumptions dialog, nearby/context, place page, guides and
trust pages, menu, appearance) with axe on every route and on the error,
dialog-open, dialog-error, and dark states, plus 390px, 320px reflow,
print, and reduced-motion checks. Semantic fixes only, except three
visual corrections justified here under the artifact-first rule:

- Footer appearance control wraps its label above the segmented control
  when the row cannot fit. At 320px the nowrap row forced 29px of
  sideways scroll on every page (WCAG 1.4.10 reflow), the breadcrumb
  forced 6px more on place pages, the primary CTA label clipped inside
  its button, and the nearby table clipped money values. Breadcrumb
  and CTA now wrap, and nearby-table cells use tighter padding under
  640px. At 390px and desktop everything fits as before, so nothing
  moves there. Verified with full-page desktop, 390px, and 320px
  screenshots.
- Automatic dark (system preference) now carries the same cash-chart
  tokens as explicit dark. The five cash tokens were missing from the
  `prefers-color-scheme` block, so the "You have" marker rendered
  near-black on the dark card. No layout change; colors now match the
  already-approved explicit-dark palette exactly.
- Breakdown table gains a Utilities row and the matching total when
  "Include utilities in the total" is on, so table and chart totals
  agree ($4,012 Hamburg sample either way). Row appears only in that
  state, inside the table, no page geometry change.

Non-visual fixes: 404 page gets its own h1 and document title (it had
neither; axe `page-has-heading-one`); assumptions dialog makes the page
behind it `inert` and focuses its first invalid field on Done, matching
the main form; required fields carry `aria-required` (HOA is the only
optional field and says so); live-region duplicates removed (field
messages read once through `aria-describedby` on focus, place answer
announced by its focused heading plus alert/status, dirty-result
callout no longer repeats the form status line, error state is
`role="alert"` without a conflicting polite live region); external
links warn "(opens in new tab)" for screen readers; nearby show-more
controls its list with `aria-controls`; appearance radiogroup supports
Home and End; the monthly total is a polite live region so toggling
utilities announces the new total.

Already good and pinned by `e2e/a11y.spec.ts`: skip link to a focusable
main, landmarks with labeled navs, heading order, tab pattern with
arrows/Home/End and roving tabindex, chart/table parity, dialog Escape
and focus return, menu Escape and focus return, 44px standalone
targets, focus-visible outlines, print expands every panel, reduced
motion instant. Remaining gap: a manual VoiceOver/NVDA pass on real
assistive technology has still not been done; automated checks cannot
prove announcement wording or order.

## Real-data display (Jan 1, 2027, #140/#141)

Designer justification, recorded before frontend changes. The layout,
hierarchy, tabs, and spacing do not change; only provenance copy and
nearby detail change, in reserved geometry, so zero layout shift and
the approved composition hold at desktop and 390px.

- Source line replaces the sample label in the same slot under the
  step eyebrow: real mode reads the place, ZIP when known, and
  "ACS 2020-2024 + FHFA HPI through 2025"; sample fallback keeps
  "Sample data" wording. The mode is never ambiguous: a figure is
  either real with vintage or sample, never blended.
- Attribution sits next to the figures it covers, per the #130
  contracts: Census derived-value non-endorsement and FHFA
  neither-endorsed-nor-certified text render in the result source
  block directly below the panels, same muted source-line style,
  before the disclaimer. Methodology carries BLS/EIA/FCC text.
- Modelled price shows its range where the price figure appears
  (breakdown principal-and-interest detail line): "Modeled price
  $336,153 (range $306,742 to $365,564). Rate in assumptions." The
  range is the ACS margin of error propagated through the trend
  factor, labeled a range, never a confidence promise.
- Nearby rows gain one driver line in the existing meta slot:
  largest cost drivers in plain words ("Mostly lower property tax
  and home price"), then distance as straight-line miles
  ("16.4 straight-line miles"), because haversine distance must not
  read as driving distance. Ordering stays cost, then distance.
- Place entry widens from Hamburg-only to the covered places when
  real data is live: description names the format ("City and state,
  like Phoenix, AZ"), the tool subtitle states coverage truthfully
  for the active mode, and the CTA names the resolved place. In
  sample fallback the Hamburg-only copy stays, because only sample
  places resolve then.
- Utilities estimate defaults to the place basket; the assumptions
  drawer field may stay blank to use the estimate, and any entered
  amount wins. The drawer description says so in one line.

Design review: full-page desktop and 390px screenshots of the real
Hamburg result (local dynalite seed) compared element by element
against the sample result before merge; pass requires identical
geometry except the copy slots above.

## Empty-start form (Jan 1, 2027, #187)

Designer justification, recorded before frontend changes. Donray
decision: start empty, actual placeholder attributes, no prefilled
default data. Prefilled Hamburg/$3,500/$50,000 read as the user's own
data and produced a verdict-shaped preview before any input; that
confusion outweighs immediate-value sample preview.

- First visit: place, budget, and cash are empty. Labels and
  descriptions stay stacked above each field; placeholders are
  examples only ("Phoenix, AZ", "3,500", "50,000"), never the sole
  label, in muted token color at full opacity for contrast.
- Hero preview slot keeps its reserved geometry and shows the one
  unavailable-content message ("No preview yet") until the user
  submits valid inputs. No verdict, amounts, or sample preview
  before submit. After submit the preview matches the result;
  editing pauses it as previous-result state as before.
- One clear next action: CTA reads "See the result" until a covered
  place resolves, then names it. Status line says what to enter.
  Validation focuses first error, one-line messages, reserved space,
  zero layout shift at desktop and 390px.
- Returning user: saved inputs in localStorage are the user's own
  data and restore (with result) as before; Clear saved numbers in
  the result remains the reset affordance. A bare hash with no saved
  inputs reveals nothing.
- Place pages: place is page context and stays named; budget and
  cash start empty with placeholders. Typical-cost figures on the
  page are place data, not user data, and stay.
- Mortgage rate remains a labeled editable assumption in the drawer,
  not user data.

## Clarity labels and editable price (Jan 1, 2027, #187)

Designer/PM justification, recorded before frontend changes, from
the adopted rows of `docs/evidence/bedrooms-research.md`. No
bedrooms, baths, or equity panel. Layout, hierarchy, tabs, and
spacing do not change; new copy sits in existing reserved slots
(place line, field message line, panel sub-line, breakdown note)
so zero layout shift holds at desktop and 390px.

- Price provenance line directly under the place line, before the
  headline verdict is read as personal: modeled mode reads
  "Median-priced owner home, all sizes and types: $X modeled, not
  a listing. Modeled range $A to $B." plus source/vintage already
  in the place line. Sample mode says sample modeled price, not a
  listing. Bare "typical" never carries the claim alone.
- Editable price lives in Assumptions (result), not entry, per
  competitor norm. Blank means modeled price; entered price
  switches the provenance line to "Your price: $X" with the
  modeled median and range still shown for comparison, a reset
  ("Use modeled price") in the drawer, and "Nearby places use
  modeled prices" in the Nearby panel. State travels with the
  verdict, never silently.
- Cash panel heading becomes "Cash needed to buy" with one
  composition line under it: "3% down + closing costs + moving
  and setup + reserve to keep." The reserve is named as kept, not
  paid at closing. No bare "minimum cash to close" label.
- Budget/cash sanity hints are non-blocking, in the reserved
  field-message line, muted with an info icon, never an error:
  budget at or above $10,000/month shows the yearly equivalent
  and "Check for an extra zero." Cash at or above $500,000 shows
  the same check. Submit always proceeds; the hint never judges.
- Equity is one factual line in the Cash panel: loan amount,
  down payment, and share owned at purchase. No panel, no
  sell-clear verdict, no score. The 20% down-payment cap is
  lifted so a 35%-down plan is expressible; PMI stays zero above
  20% down by exact LTV.
- Price range is surfaced next to the price (provenance line and
  principal-and-interest note), called modeled range, rounded by
  the existing money format, never a likely range.

Design review: full-page desktop and 390px screenshots of the
Hamburg result (modeled and your-price states) compared element
by element before merge; pass requires identical geometry except
the copy slots above.

Designer critic pass (Jan 1): FAIL, fixed before release. The
composition line now reads as the minimum ("Minimum to buy: 3%
down + ..."), cash above the minimum is labeled "Above minimum"
and the callout says it is applied to the down payment, so the
equity line, legend, and monthly payment tell one story. Legend
percents are labeled "% of cash needed." Hero preview names
"your price" when the basis is the user's price. Sample mode has
no modeled range (no MOE in seeds); the range claim applies to
real mode and is pinned by component test. Reset button groups
with the price field.

Nearby distance (Donray screenshot feedback, Jan 1): each nearby
card shows subtle muted distance next to the place name,
"16.4 mi from Hamburg," naming the origin. Straight-line is
clarified once in the panel subhead ("Distances are
straight-line from Hamburg."), and the distance is removed from
the card body so it is never duplicated. Same row geometry; the
distance wraps under the name at 390px only if needed.

## Nearby expansion (Jan 1, 2027, #128)

Designer justification, recorded before frontend changes, implementing
`docs/evidence/nearby-count-research.md` exactly. Three rows stay the
first view; expansion reveals same-quality depth on request instead of
re-ranking. No radius control and no threshold lowering.

- Criteria subhead in the existing card-sub slot, one line of facts:
  "Same budget and cash. At least $50 less a month, within 25
  straight-line miles of Hamburg, lowest monthly cost first." The
  radius is the actual adaptive step for that origin, never a generic
  "nearby" claim; at a 75 or 100 mile radius the heading drops the
  word "Nearby" and reads "Places that cost less", because the number
  must carry the claim at that distance. Your-price mode keeps its
  modeled-prices sentence in the same subhead.
- Same-radius show more first: the first three rows never move or
  re-sort when rows four and five (cap five) append below them in the
  same card grid, same card geometry and token spacing. The button
  names the exact count and radius: "Show 2 more places within 50
  straight-line miles" (singular "1 more place"). Only one expansion
  button shows at a time; "Show fewer places" is the escape and resets
  to the first three.
- Farther tier second, only after same-radius reserves are shown (or
  when none exist): one append-only section under its own heading,
  "Farther places that cost less", with its own criteria line naming
  the band ("more than 25 and within 50 straight-line miles"). The
  word "nearby" never labels this tier. At most three farther rows,
  same $50 threshold and lowest-first order, and farther rows never
  displace or re-sort into the rows above, however much cheaper they
  are. The button names the exact count: "Show 3 farther places
  within 50 straight-line miles". One farther tier only; there is no
  second widening and no radius picker.
- Empty state names the criteria instead of a bare absence: "No place
  within 25 straight-line miles costs at least $50 less a month." A
  farther button can still follow it when farther rows qualify.
- Focus stays on the expansion button, which carries `aria-expanded`
  and `aria-controls` for the list it reveals; the farther heading is
  a real heading so screen-reader users can find the new section.
  Expansion state resets when a new result arrives, so a stale
  expanded list never poses as the new answer. All rows render in the
  DOM and print expands every tier; collapsed rows are display-none
  on screen only. Targets stay at least 44px and the layout holds at
  390px with no sideways scroll.

Design review: full-page desktop and 390px screenshots of the sample
Hamburg result (same-radius expansion) and the real-data Hamburg
result (farther tier) compared element by element before merge; pass
requires identical geometry except the subhead, button, and appended
rows above.

Designer critic pass (Jan 1, #128): PASS. Full-page desktop and
390px screenshots (sample same-radius expansion and real-data
farther tier, saved outside the repo) compared element by element:
header, hero, form, summary tiles, tab bar, panel card, criteria
subheads, cards, farther heading, expansion and show-fewer
buttons, assumptions, share, sources, and footer all hold the
approved geometry and token spacing. Originals do not move,
farther cards match nearby card geometry exactly, and no element
overflows at 390px.

## App shell audit (Jan 1, 2027, #132)

Designer justification, recorded before frontend changes. The shell
already matches the approved artifact: centered Logo 2 C arc with
wordmark, one header/footer, Phosphor caret only, Automatic/Light/Dark
segmented control in the footer, pre-paint appearance script, dark
tokens for explicit and system dark, visible focus ring. Audit defects
are orientation defects, fixed without geometry change:

- Current-section marking: Places and Guides stay marked current on
  their child routes (`/places/*`, `/guides/*`), not only on the exact
  Hamburg and guides-index paths, so "where am I" survives navigation.
- Mobile menu closes on any route change (brand link, back button),
  not only on nav-link click or Escape, so an open menu never poses as
  the new page state.
- Appearance: pre-paint script already prevents theme flash; the
  segmented control syncs from storage on mount. Initializing it from
  the DOM attribute during hydration was rejected: server and client
  would disagree and Vue would warn or patch.

Design review: full-page desktop and 390px screenshots, light and
dark, home and a place page, compared element by element before merge;
pass requires identical geometry except current-nav marking.

Design critic pass (Jan 1, #132): PASS. Full-page desktop and 390px
screenshots, light home and dark place page (saved outside the repo),
compared element by element: logo/wordmark, nav and current marking,
menu button, hero, form, preview, result placeholder, footer links,
and appearance segmented control hold approved geometry and tokens;
no sideways overflow at 390px in either theme.

## Homepage tool audit (Jan 1, 2027, #133)

Designer/PM justification, recorded before frontend changes. Donray's
Jan 1 empty-start decision supersedes the ticket's prefilled-sample
scope: blank fields, placeholder examples only, no preview or verdict
before explicit submit, saved inputs restore, clear resets. Audit
defects fixed inside the approved composition; stacked title and
description, one-line reserved validation, Phosphor only, no em
dashes in product copy, zero layout shift at desktop and 390px.

- Place disambiguation: plain text entry stays (no select, no
  datalist). Typing shows covered-place suggestions in an overlay
  listbox under the field, so nothing on the page moves. Full
  combobox keyboard pattern (arrows, Home, End, Enter, Escape),
  aria-expanded, aria-controls, aria-activedescendant, option
  aria-selected. Choosing fills "City, ST" and keeps focus in the
  field. An ambiguous name on submit opens the same list with
  "Choose which <name>." instead of a generic error; no match reads
  "That place is not covered yet."; a failed place check reads
  differently from no match, so users retry instead of retyping.
- Location: one quiet crosshair button inside the place field,
  labeled "Use my location", tab order after the input. Permission
  is requested only on that press, never on load. Denied, timed out,
  and unavailable each get one plain sentence in the status line and
  typing still works. Coordinates are rounded to two decimals before
  they leave the browser, sent once to find the nearest covered
  place, never stored or logged, and the saved inputs keep only the
  chosen place name and the two money fields.
- Money bounds match the API contract at the field, not after a
  failed calculate: budget $100 to $50,000 a month, cash $0 to
  $1,000,000, each with its own one-line message. Malformed money
  ("3.5k", letters) reads "Use numbers only, like 3,500." instead of
  pretending the field is empty. Pasted "$3,500.00" formats to
  "3,500" on blur. Extra-zero hints stay non-blocking.
- Clear saved numbers now resets the screen as well as storage:
  fields empty, result and preview gone, focus back to Place, status
  confirms. On a shared device the numbers must not stay visible
  after clearing. The same clear control sits by the privacy line
  whenever saved numbers exist, so a restored-but-uncovered place
  can still be cleared without a result.
- Restoring saved inputs never steals focus: if the saved place is
  no longer covered, the error shows in place and focus stays where
  the browser put it. Corrupt or out-of-bounds saved data is
  discarded and the empty start stands. Blocked storage still
  calculates; only saving reports the failure, once, in the status
  line.

Traceability: PRD core tool inputs and never-lost flow; frontend
spec FE-002 inputs, localStorage, location permission; backend spec
calculate bounds in shared/contracts.ts and place search (#127);
empty-start decision Jan 1, 2027 (#187) over ticket-body samples.

Design review: full-page desktop and 390px screenshots of empty,
suggestions-open, error, and result states compared element by
element before merge; pass requires identical geometry outside the
overlay listbox and the in-field location button.

Design critic pass (Jan 1, #133): PASS. Full-page desktop and 390px
screenshots of empty, suggestions-open, error, and result states
(saved outside the repo) compared element by element: header, hero,
preview, stacked fields, in-field crosshair button, overlay listbox
covering only the space below the field, one-line errors in reserved
slots, privacy line with clear control, CTA, status line, and result
hold approved geometry and tokens; no sideways overflow at 390px.
Sample Hamburg result unchanged. Empty start holds: placeholders
only, no preview amounts or verdict before submit.

## Result screen audit (Jan 1, 2027, #134)

Designer/PM justification, recorded before frontend changes. The
approved hierarchy, tabs, copy slots, and geometry do not change.
Audit defects are orientation, truthfulness, and focus defects,
fixed inside the approved composition at desktop and 390px:

- Nearby expansion keeps keyboard focus. Expanding or collapsing
  replaces the pressed button, so focus moves to the successor
  button ("Show fewer places" or the next expansion button) in
  the same slot instead of dropping to the page body. The exact
  count label is settled copy, so at 390px the expansion button
  wraps to two lines inside its full-width, at-least-44px frame
  instead of clipping and forcing sideways scroll.
- Move context links must match the place. New Jersey tax and
  NJ Transit links show only for New Jersey places. Other states
  link to the official USA.gov state and local taxes page, and
  the commute item says to check local transit schedules with no
  wrong-state link. Context still never changes the verdict or
  nearby order, and no score language is added.
- Assumptions bounds match the calculate contract at the field:
  utilities and HOA each accept blank or up to $5,000 a month,
  with a one-line error and focus on the first invalid field,
  instead of closing the dialog and failing the recalculation.
  "Use modeled price" returns focus to the price field it
  clears, so focus never leaves the modal dialog.
- A new result clears the share status line. "Summary copied"
  describes the previous numbers and must not pose as the state
  of the new answer. Nearby expansion already resets the same
  way; tab and view choices stay, because the reader chose them.
- Chart and table parity: the breakdown table carries the same
  "Paid through the lender" and "Other costs of owning"
  subtotals the chart groups show, and cash-table cells that
  are not part of the total say so in text a screen reader can
  read, not an aria-label on an empty cell.

Traceability: PRD two-axis verdict, breakdown, cash, nearby,
assumptions, and context sections; frontend spec FE-003 result
screen; calculate bounds in shared/contracts.ts; never-lost
focus, 390px, and truthful-label rules above. Hamburg golden
values, empty start, nearby staging, and sample/real labels
are unchanged.

Design review: full-page desktop and 390px screenshots of the
Hamburg result, 390px nearby expanded, desktop dark cash, and
390px assumptions dialog compared element by element before
merge; pass requires identical geometry except the wrapped
expansion button and the table subtotal rows above.

Designer critic pass (Jan 1, #134): PASS. Full-page desktop and
390px screenshots (Hamburg result, 390px nearby expanded, desktop
dark cash, 390px assumptions dialog, saved outside the repo)
compared element by element: header, hero, form, verdict,
evidence tiles, tab bar, axis bands, panel cards, nearby cards
and wrapped expansion button, assumptions dialog, share, sources,
and footer hold approved geometry and tokens. No sideways
overflow at 390px in any tab, light or dark; focus ring lands on
"Show fewer places" after keyboard expansion. Sample Hamburg
result unchanged ($3,727 a month, $35,108 cash needed).

## Place pages audit (Jan 1, 2027, #135)

Designer/PM/marketing/legal justification, recorded before frontend
changes. No launch, domain, indexation, sitemap submission, or
launchReady change. Hamburg stays tool-only and noindex; the audit
hardens the gate so a status flip alone can never publish a place:
indexable requires launchReady, all six launch gates passed, and a
unique intro passing the intro gate against the other intros.

Order: breadcrumb, title, example answer, scenario and source,
stat evidence, embedded check, notes, nearby, share, outbound.
The place-page figures are an example scenario (default cash, down
payment, modeled median price, rate, term, no HOA), named next to
the figures, never as an intrinsic typical cost. One wrapping
source line replaces the chips; the unsupported income margin chip
is deleted; the not-in-search note moves under About this estimate.
Breadcrumb is Check a place, then the current place. Stat labels
name modeled median price (all sizes and types, not a listing),
example monthly cost, and minimum cash to buy with its composition.
Embedded check reuses homepage validation wording, bounds, and
extra-zero hints; answer scrolls into view and takes focus.
Nearby table names the same example, distance from the place under
each name, empty state, and the farther tier under its own heading,
never called nearby and never re-sorted. Share sits below the form
as Copy place summary: example cost and minimum cash, sample or
ACS/FHFA source named, place canonical URL, no entered budget or
cash. Open Graph image is a 1200x630 PNG with dimensions and alt.

Traceability: PRD place pages and launch set, marketing quality
gate, legal no-score and outbound rules, launch-places evidence
gates, never-lost source-before-figure and one-next-action rules.
Hamburg golden values and empty budget/cash are unchanged.

Design review: full-page desktop and 390px screenshots of the
Hamburg place page, light and dark, compared element by element
before merge.

Designer critic pass (Jan 1, #135): PASS. Full-page desktop and
390px screenshots, light and dark, compared element by element:
breadcrumb, example lede with scenario and source lines, stat
cards, embedded check, share below the form, notes with the
not-in-search note, nearby table with distance under each name,
outbound disclosure, and footer hold approved geometry and
tokens. No sideways overflow at 390px in either theme; Hamburg
golden unchanged ($3,727 a month, $35,108 minimum cash).

## Trust pages audit (#136, Jan 1, 2027)

Designer/PM/legal justification: trust copy must match live behavior.
Privacy names the location button, appearance saving, aggregate analytics and error reports (enabled Jan 2, 2027, #129),
and hosting/rate-limit processing. Methodology explains verdict
bands, cash composition, your price, and nearby rules in plain
English next to the existing source sections. Corrections records
the Jan 1 real-data release instead of stale none-yet wording.
Homes.com link says Browse homes, with earns-nothing and no
partnership at point of use. No layout change; text sections only.

## Frontend tests CLS defect (#138, Jan 1, 2027)

Designer justification: measured layout shift showed the dirty
CTA label wrapping to two lines at 390px, pushing status and
result down. Reserve two-line CTA height on mobile so every CTA
state holds one geometry. No copy or hierarchy change.

## Homepage form spacing (Jan 1, 2027, Donray screenshot feedback)

Designer justification, recorded before frontend changes. Donray
flagged three spacing defects in one screenshot: privacy line too
far from the inputs, Clear saved numbers touching the button, too
much space under "Result ready below." Measured cause: input to
privacy text was 49px (reserved message line plus two margins),
privacy and clear never fit one flex row so clear wrapped to a
second row with 0px above the CTA and its appearance shifted the
card, and status reserved two lines (42px) for one-line text.

Grouping is proximity: inputs plus privacy/clear metadata is one
group (8px within), CTA plus status is the action group (8px
within), 20px between groups, card padding closes the card.
Money fields carry no bottom margin; privacy block margin is
8px top, 20px bottom at desktop and 390px. Desktop privacy/clear
is a grid with a fixed 152px clear slot and 44px row height,
reserved whether or not saved numbers exist, so clear appearing
or disappearing moves nothing and privacy wraps identically in
both states. At 390px clear sits inline after the privacy text
inside the same reserved two-line (40px) block, 44px hit area
via padding and negative margins. Status reserves one line
(21px) at both widths, 8px under the CTA; every status string
must fit one line at 390px (about 290px at 14px), and strings
that cannot fit get shortened, never a second reserved line.
Field message slots stay fixed 21px, so errors and hints swap
in place. The card is shorter than before in every state.

Design review: full-page desktop and 390px screenshots of empty,
saved/clear-present, error, and result-ready states compared
element by element before merge; pass requires identical CTA and
status positions with and without Clear saved numbers, 20px from
clear to CTA, and one-line status with card padding only below it.

## Places index (Jan 1, 2027, #135)

Designer + PM artifact: `/places` is a search-first directory, and
header Places goes there, never to Hamburg. Order answers three
separate questions: can I check my place (search, all covered
places), what is covered (browse by state, full coverage), and
which places have a full page (featured 31). The 31 are a
page-quality set, never the coverage limit; copy says so plainly
and never implies only 31 places exist. Counts are derived from
served data (seed v3 any-ZIP pool live; sample fallback shows
its 6 seeds and hides featured links). Alphabetical everywhere:
evidence ordering is internal, never a user-facing ranking.
Hamburg appears once as the labeled worked example and in browse
under New Jersey. Index is noindex and out of the sitemap; no
launch or indexation change. Featured pages are registered
tool-only/noindex until every launch gate and the unique-intro
gate pass. Layout: 880px content column, search card primary,
example line, browse state groups single column, featured links
three columns desktop and one at 390px, token spacing only,
reserved message/status lines, suggestion overlay moves nothing.
Check destinations carry place only (`/?place=Phoenix, AZ`);
budget and cash stay empty. Search row geometry (Donray, Jan 1,
2027): the Check this place button aligns with the input, top and
bottom edges equal at the shared 52px height; its offset is title
plus description plus the input-wrap gap, never the label stack
alone. At 390px the button stacks full width below the input with
the reserved message line reclaimed only while no error shows.
Scaling: past about 150 covered
places, browse becomes a state list linking to a filtered view;
do not pre-build pagination for 45 rows.

## Any-ZIP coverage (Jan 1, 2027, #123)

Designer + PM artifact, justified before frontend work. The place
field keeps one plain text input; what changes is what a typed ZIP
or city can honestly resolve to, and every resolution state answers
where am I / what next in the same reserved message space:

- Shared resolution states on homepage and Places, one vocabulary:
  `single` (one covered place, named explicitly before submit),
  `ambiguous` (two or more covered places intersect the ZIP, or a
  bare city name matches several states: alphabetical choice list,
  no preselect, no cost or popularity ordering, the user picks),
  `partial` (no covered place intersects, so a county estimate, or
  failing that a state estimate, is offered under its own name,
  never wearing a city name), `uncovered` (no ZCTA geography or no
  calculable fallback: plain not-covered copy, browse stays one
  step away, never a nearest-place substitution), and `failed`
  (the check itself failed: retry wording, never "not covered").
- ZIP copy names the approximation at the point of resolution:
  ZIP matching uses Census 2020 ZCTA relationship files; ZCTAs
  approximate ZIP areas and are not USPS ZIPs. Attribution sits
  under the choice list / status line, not buried in methodology
  only, and methodology repeats it.
- A single-place ZIP resolves to that place by name in the status
  line ("70506 is in Lafayette, LA" only when it is the only
  match); an ambiguous ZIP never auto-picks the largest land share
  or cheapest place. Land share is matching evidence, not a vote.
- Places browse scales past the #135 threshold: search first,
  then a state index with derived counts (one row per state,
  alphabetical), then a paginated state view at 50 places per page
  with explicit previous/next and page position. Featured 31 stay
  a separate section. No state view renders thousands of rows, and
  counts always come from served data, so sample fallback still
  says six places and hides featured links.
- Tool-only fence: coverage adds no `/places/[slug]` pages, no
  `/zip` pages, no sitemap entries, and no indexation change.
  Eligibility "indexable" is a data band, never page indexability;
  the 31 registered pages stay noindex until every launch gate
  passes.
- Layout: existing 880px column, token spacing, suggestion overlay
  moves nothing, choice list is the same listbox pattern with
  44px targets at 390px, one-line status strings, attribution in
  the quiet source-line style. Design review: full-page desktop
  and 390px screenshots of ZIP ambiguous (70506), ZIP single, ZIP
  uncovered, Places state index, and a paginated state page,
  compared element by element before merge.

- Label/range review (Jan 2, 2027, designer artifact justification):
  same price-line slot, tokens, and geometry; only words change.
  Figure named modeled median value of owner-occupied homes, not
  a listing or median sale price, homes that sell can cost more;
  range named survey range for the median estimate. Breakdown
  note deduped so net copy is shorter. Review: full-page desktop
  and 390px screenshots of modeled, your-price, sample, and
  wider-range states before merge; fail reverts copy, not layout.

- Visual QA sweep (Jan 2, 2027, designer/PM/frontend artifact
  justification): every route and result state screenshotted
  desktop/390, light/dark, before edits. Places search input and
  CTA measured identical top and height (52px) after the Jan 1
  alignment fix; no route overflows horizontally. Fixes keep
  geometry and tokens: placeholders name themselves examples so
  empty fields never look filled; nearby amounts carry /month and
  distances say straight-line; monthly total carries a rounding
  note; single-page state browse hides dead pagination; the 404
  page drops verdict bands and the raw path, plain heading, one
  primary action. Review: same screenshot set after edits,
  element by element; fail reverts.

- Visual QA follow-up (Jan 2, 2027): designer/frontend geometry
  review of the sweep screenshots. Monthly total spans the full
  panel, HOA/utilities align with the right column content, dark
  total bar uses the dark surface token instead of a cream slab,
  result-state frame is min-height so its action row cannot clip,
  and field messages wrap at 390px instead of truncating.

## Guides audit justification (Jan 2, 2027)

Designer, PM, marketing, and legal audited the guides together. Changes
follow common documentation patterns: a numbered reading order with a
start marker and trailing arrow on list cards, real heading outline,
breadcrumb aligned to the same 760px content column as the prose
measure, quiet byline with a real review month and honest read time
(words divided by 200, rounded up), and one per-guide next action plus
Next guide and All guides escapes at the end. Copy uses settled terms
only: cash needed to buy, modeled value, survey range. No new claims.

## Data freshness label (Jan 2, 2027, #123/#131)

Designer + PM artifact justification, before frontend work. Donray
approved a weekly data refresh and asked that users be told how
up to date the data is after searching a place, ZIP, county, or
state. Decision table:

| Decision                                                                                                  | Who         | Why                                                                                                                  | Exact effect                                                                                                                           |
| --------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| One plain line: "Data updated <date> · Census ACS <range> · FHFA through <year>"                          | Designer/PM | Answers "how current is this?" in the words a first-time user already has; no snapshot ids, no jargon                | Same wording function on result, place pages, and Places, so screens cannot drift                                                      |
| Date and vintages come from the serving snapshot manifest, never the clock or a hardcoded string          | PM/backend  | A weekly refresh must move the label only when it really publishes; a stale snapshot must keep its old date honestly | Runtime derives freshness from manifest retrievedAt + ACS/FHFA vintages; seed label/date derive from the pool manifest and fail closed |
| Result: freshness rides the existing place line under the headline, and repeats in the source lines below | Designer    | Visible right after searching, without a new card, banner, or focal competition with the verdict                     | Same slot/geometry as the old vintage text; zero layout shift, empty start unchanged                                                   |
| Place page: freshness replaces the old source line above the CTA                                          | Designer    | Same position users already read for provenance                                                                      | One line, then "Modeled estimate, not a listing."                                                                                      |
| Places: freshness sits directly under the search card                                                     | Designer    | Visible before and after searching, not buried under browse lists                                                    | Replaces the bottom source line; methodology link stays on the same line                                                               |
| Sample fallback says "Sample data, December 2026", never "Data updated"                                   | PM/legal    | Sample seeds are not an update and must never borrow real-data freshness                                             | Sample freshness derives from the seed source fields                                                                                   |
| No freshness claim when the manifest cannot name one                                                      | Legal       | Honesty over completeness                                                                                            | Label renders nothing rather than a guessed date                                                                                       |

Review: full-page desktop and 390px screenshots, light and dark,
of the Hamburg result, Hamburg place page, and Places page before
merge; designer pass required, fail reverts. Hamburg golden
numbers must not move.

## Price tier selector (Jan 2, 2027, #187)

Designer + PM artifact justification, before frontend work.
Research: `docs/evidence/price-tiers-ux.md` (88.6% pool
coverage, quartile backtest median absolute drift about 5%).
Donray reclassified tiers as a verdict-changing user scenario.

| Decision | Who | Why | Exact effect |
| --- | --- | --- | --- |
| Segmented control in the result provenance slot, between the price line and the headline | Designer/PM | The user just read what typical means; the scenario choice belongs next to that basis, not on the entry form and not buried in Assumptions | Label "Home price level", three equal segments Lower / Typical / Higher, 44px, radiogroup semantics, arrow keys, selected state not color alone |
| Default Typical; switching recomputes in place | PM | Typical is the published answer; a tier is an explicit what-if | No scroll, no focus move, verdict/monthly/cash update, price line and preview name the tier |
| Helper line under the control, reserved height | Designer/legal | Quartile meaning and the not-size warning must sit at point of use without shifting layout | One line: quartile meaning for the selected tier plus "Price level is not size or bedrooms." |
| Your price replaces the control with a status line in the same slot | Designer | Mutual exclusion must never be silent | "Using your price. Clear it in Assumptions to compare price levels." |
| No control when tiers are unavailable or sample data | PM/legal | Suppression is honest; an apology or disabled control invites distrust | Typical result renders exactly as before |
| Nearby discloses typical basis when origin tier is non-typical | Legal | Rows must not inherit a scenario they did not use | Nearby subhead adds the disclosure sentence |
| Share and print name the tier | Legal/PM | A shared Lower verdict must not pose as typical | Copy summary and printed price line carry the tier basis |

Review: full-page desktop and 390px screenshots, light and
dark, Hamburg typical/lower/higher, your-price status, and a
suppressed-tier place before merge; designer pass required,
fail reverts. Hamburg typical golden numbers must not move.

## Playtest Jan 2 2027 (#251-256)
Designer justification: appearance in header/mobile menu, not footer-only. Verdict recap strip carries your place/budget/cash and Adjust estimate entry so numbers travel after submit scroll. Why tiles carry proportional relation bars (cost vs your budget tick, cash vs needed tick) under headline; categorical AxisBand removed from panels. Programmatic heading focus has no underline (Enter-submit artifact). Panel Next buttons removed; sticky tabs are peer navigation. Copy names your amounts, over/under, spare/gap; no covers-it pronoun.
## Compare places (Jan 2, 2027, #143)

Designer + PM artifact justification, before frontend work.
Research and agent decision table: `docs/evidence/compare-places.md`.
Donray chose compare first among future features.

| Decision | Who | Why | Exact effect |
| --- | --- | --- | --- |
| Section below the single result, step eyebrow "3 · Compare places" | Designer/PM | The single verdict stays focal; compare is the optional next step, never a tab competing with Monthly/Cash/Nearby/Context | Heading "Compare places", one subhead naming same numbers, user order, no ranking |
| Cards in user order, equal weight, no winner/highlight/delta | Designer/legal | Any cheapest marker is a ranking; equal columns keep the user's order as the only order | Grid 3/2/1 columns by width; 390px stacks in order, no sideways scroll; identical dl rows per card |
| Origin card first, from the result on screen | PM | Figures identical to the single result by construction; no refetch, no drift | "Your result" tag on origin; added cards fetch the same calculate API with submitted inputs |
| Add form is the same plain place field, one primary action | Designer | Reuse the learned pattern; ambiguous ZIP choice identical to step 1 | PlaceField with its own ids, "Add place" button, alphabetical choice list, no preselect |
| Change swaps in place; remove and clear are quiet buttons | Designer | Order is the user's; swapping must not reshuffle | Change opens the add form bound to that slot; clear returns to origin-only; "Back to single result" scrolls and focuses the verdict heading |
| Price basis and data mode named on every card | Legal | Your-price/tier/sample/county bases must never blend silently | Basis line per card; tier fallback says typical; sample says sample data |
| Nearby rows gain "Add to compare" | PM/designer | The second place is already in hand there | Button per row, disabled as "In compare" when present or full; adding scrolls to compare and focuses its heading |
| Share/print exclude entered amounts | Legal | Budget/cash privacy contract | Copy summary: places, costs, verdict words, basis only; print hides controls and the form |

States: empty (origin only, prompt to add), pending per added card
(reserved height, aria-busy), error per card with retry, duplicate
and full explained in one status line, dirty numbers recompute on
update. Review: full-page desktop and 390px screenshots, light and
dark, two and three places, before merge; designer pass required,
fail reverts. Hamburg golden numbers must not move.
