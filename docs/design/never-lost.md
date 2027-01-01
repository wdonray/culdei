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
