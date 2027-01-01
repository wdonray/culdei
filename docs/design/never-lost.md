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
- Result detail is summary plus in-page tabs, not a segmented control
  and not anchor scrollspy. Both verdict axes stay visible in summary
  tiles above the tab bar; one panel shows at a time (Monthly, Cash,
  Nearby, Context) with a Next footer guiding the reading order.
  Panels stay in the DOM hidden, never unmounted, for print,
  find-in-page, and crawling; print expands every panel. Assumptions,
  share, sources, and the disclaimer stay below the panels, always
  visible. Change numbers is an escape link, never a fifth tab. The
  tab bar sticks; there is no bottom sticky summary sandwiching content.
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
