# MVP parity design artifact (#232-#236, Jan 2, 2027)

Designer artifact, written before the build. The build is reviewed
against this file with full-page desktop and 390px screenshots;
a mismatch loops back to the builder (docs/design/never-lost.md).

## Decision table

| Decision                                                                 | Who              | Why                                                               | Implementation effect                                                               |
| ------------------------------------------------------------------------ | ---------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| /version and /analytics reuse the trust doc card, no new visual system   | Designer         | Parity pages are trust pages; one card pattern users already know | `doc-wrap`/`doc-card`/`doc-eyebrow`/`doc-title`/`doc-lede`, token spacing only      |
| Current version is the focal answer on /version                          | Designer         | Where am I / what changed must read in one glance                 | Eyebrow "Version", H1 names the current version, lede gives the date, history below |
| /analytics leads with the honest state, not zeroed charts                | Designer + PM    | Totals may be unreadable; fake zeros would claim measurement      | One unavailable-content message, range choices keep reserved space, method below    |
| Unique visitors are "Not counted", never estimated                       | Designer + Legal | Counting uniques needs an identifier Culdei refuses to set        | Tile explains why; page views and funnel counts are aggregate-only when enabled     |
| Refresh prompt is a fixed bottom card, never a banner that pushes layout | Designer         | Zero layout shift; inputs stay visible and untouched              | `position: fixed`, role=status, Refresh / Later, 44px targets, safe-area inset      |
| Footer gains Version and Analytics links, header unchanged               | Designer         | Trust/legal row is where parity pages live on the other sites     | Two footer links; no header crowding at 390px                                       |

## /version layout

- Shell, header, footer identical to /privacy. Doc card max width is
  the existing `--place-max` column inside the 1200px shell.
- Eyebrow: `VERSION`. H1: `Culdei v0.1.0`. Lede: release date in
  plain English plus one sentence on what a version means here.
- "Release history" H2, then one doc section per release: H3
  `vX.Y.Z - Month D, YYYY`, plain-English bullets. Current release
  carries a `Current` chip. No commit hashes, no jargon.
- Escape: "Check a place" primary link at the card foot, same as
  trust pages.
- 390px: card padding `--space-24`/`--space-20` (existing rule),
  H1 wraps, bullets full width, no sideways scroll.

## /analytics layout

- Eyebrow: `ANALYTICS`. H1: `What Culdei counts, in the open`.
  Lede: aggregate counts only, nothing that identifies a person.
- Range choices (Last 7 days / Last 30 days / All time) as pressed
  buttons in a reserved row; switching never moves the card below.
- Honest empty state while totals are unavailable: one message,
  "No counts to show yet", with the reason. No zero charts.
- When counts exist: three stat tiles (Page views, Unique visitors:
  Not counted, Results seen) plus a funnel list (page views ->
  results seen -> tabs/shares) as plain rows with tabular numbers.
- "How counting works" section: enum-only events, calendar date
  only, no cookies, no identifiers, no budget/cash/place entry,
  Do Not Track and Global Privacy Control honored. Wording matches
  the Privacy page.
- 390px: tiles stack, range buttons wrap inside their reserved row,
  funnel rows keep label left / count right.

## Refresh prompt states

- Hidden by default; appears only when `/api/version` reports a
  newer version than the baked one. Same version, older version,
  offline, or a failed check: nothing shows, nothing retries loudly.
- Card: "A new version of Culdei is available." plus one line that
  saved numbers stay saved. Buttons: Refresh (primary), Later.
- Never auto-reloads. Later hides it for that version for the rest
  of the browser session; a still-newer version may prompt again.
- Keyboard: buttons are real buttons in tab order; the prompt does
  not steal focus. Screen reader: role=status announces it once.
- 390px: card spans the gutter width above the safe area; buttons
  stay 44px and side by side.

## Review checklist (designer, after build)

Full-page desktop (1280) and 390px screenshots of /version,
/analytics, and the prompt over the home page. Compare header,
eyebrow, H1, lede, sections, tiles, buttons, footer link row, and
spacing against this artifact element by element. Axe zero on both
pages; prompt axe-checked while visible.
