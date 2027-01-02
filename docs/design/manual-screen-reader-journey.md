# Manual screen-reader journey script (#137)

Automated axe checks pass on every route. This script is the human
pass on real assistive technology that automation cannot replace.
Run it before launch and after any result-flow change. Record date,
tester, OS, browser, screen reader, and pass/fail per step on #137.

## Setup

- VoiceOver + Safari on macOS and iOS; NVDA + Firefox or Chrome on
  Windows. One full run each.
- Start from a cleared browser profile on culdei.com. Keyboard only
  for desktop runs; swipe navigation for iOS.

## Journey

1. Home: heading order makes sense; skip link lands on the form;
   empty form announces labels, descriptions, and placeholders as
   examples, never as entered values.
2. Place field: typing announces suggestions; arrow keys move,
   Enter selects, Escape closes without losing typed text; an
   ambiguous name asks for a choice instead of guessing.
3. Use my location: button purpose is clear before pressing; denial
   is announced in plain words and focus stays usable.
4. Money fields: invalid entry announces the one-line error at the
   field; extra-zero hint is announced without blocking submit.
5. Submit: Calculating state announced; result heading receives
   focus and names both monthly and cash axes; no duplicate live
   announcements.
6. Tabs: Monthly, Cash, Nearby, Context announce selected state;
   arrow keys, Home, and End move; panels announce their headings.
7. Charts: every chart has a table or text equivalent with the same
   numbers; stacked cash bar segments are readable in order.
8. Nearby: criteria subhead read before rows; distance announced
   with each place; show-more and farther-tier buttons announce how
   many more rows appear and focus does not jump.
9. Assumptions drawer: opens as a dialog, background inert, Escape
   closes and returns focus; your-price reset announces the modelled
   price is back.
10. Places index: search and state browse are reachable in order;
    featured pages are explained as page quality, not coverage.
11. Trust pages: Privacy, Methodology, Corrections form labels and
    errors announced; external links warn they open a new tab.
12. Print: all tab panels present in reading order.

## Fail criteria

Any step where the tester cannot complete the task, hears wrong or
stale numbers, or loses focus is a launch blocker. File it on #137
with the exact announcement heard.
