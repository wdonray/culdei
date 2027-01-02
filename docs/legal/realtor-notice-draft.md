# Realtor.com prior-notice email

Status: **sent Jan 2, 2027, 10:45 AM EST**, from
contact@culdei.com to Webmaster@move.com, verified in the
mailbox Sent folder. Donray approved the draft, the culdei.com
sender, and recording everything after sending. The homepage
link is enabled with the approved attribution in the same
change that records this. No reply is required or expected;
silence is not approval or endorsement. Monitor
contact@culdei.com for revocation and remove the link
immediately on request.

## Research

Move's Terms of Use, "General Use of The Move Network"
(http://www.realtor.com/terms-of-service/), checked Jan 2, 2027:

- No links to any Move Network page without express written
  permission, **except** that upon prior written notice to Move
  at Webmaster@move.com, a link directly to a Move Network home
  page (including https://www.realtor.com/) is allowed.
- The link must carry clear, prominent attribution indicating it
  is connected to the Move Network home page.
- Move may revoke permission at any time; the link must come
  down immediately on request.
- No waiting period and no reply are specified. This is notice,
  not an approval request. Silence is not approval or
  endorsement and must never be described that way.

Format norms for notice/permission emails (legal + PM review,
Jan 2, 2027): short, factual, plain text; who operates the
site; exact destination and placement; exact link and
attribution wording; homepage only, plain text, no logo, no
compensation; a monitored contact for revocation; retain the
sent message with headers and timestamp.

What not to say: no partner, endorsed by, powered by, official,
or data courtesy of; no request for data, API access, or a
business relationship; no home address, traffic projections, or
monetization plans; no invented LLC. Sign as Donray Williams,
individual operator, unless that changes.

Conditions that keep this low risk:

- Exact URL only: https://www.realtor.com/ . No deep links,
  search or ZIP parameters, tracking or affiliate codes,
  redirects, or shorteners.
- Text only. No Move or Realtor.com logos, icons, screenshots,
  or trade dress; the notice does not license them.
- No framing or altered display, no scraping, listings,
  estimates, photos, copy, APIs, or AI ingestion of Move
  content. The notice authorizes a link only.
- Link stays easy to remove site-wide; monitor the contact
  inbox for revocation.
- If Culdei later monetizes, re-review and consider seeking
  express written permission first. Re-check the clause
  periodically; compliance is judged on the current terms.
- Re-notice if wording, placement, destination, or commercial
  relationship materially changes.

## Proposed link presentation

Separate next-step area after the result, not under Culdei data
sources:

> **See homes currently for sale**
> Culdei estimates housing costs. It does not list homes.
> External link: [Realtor.com home page](https://www.realtor.com/)
>: a Move Network home page. Culdei is not affiliated with
> Realtor.com and receives no payment for this link.

## Sent email

To: Webmaster@move.com
Subject: Prior written notice of homepage link: culdei.com to https://www.realtor.com/

Hello,

Pursuant to the linking provision in Move's Terms of Use, this
email is prior written notice that Culdei (https://culdei.com),
a free housing-cost readiness website operated by Donray
Williams in New Jersey, will include a plain text link directly
to the Move Network home page at https://www.realtor.com/.

The link will appear on Culdei result and place pages, for
example https://culdei.com/places/hamburg-nj, in a separate
next-step area, with this adjacent attribution: "External link:
Realtor.com home page: a Move Network home page. Culdei is not
affiliated with Realtor.com and receives no payment for this
link."

The link will point only to that home page, with no framing,
altered display, logo, tracking parameters, or compensation.
Please direct any revocation or concerns to this email address;
I will remove the link immediately upon request.

Thank you,
Donray Williams
Operator of Culdei, https://culdei.com

## Record

- Sent: Jan 2, 2027, 10:45 AM EST.
- From: contact@culdei.com (Spaceship Spacemail Pro trial;
  payment method needed before the Feb 1, 2027 renewal,
  $18.88/2 years, or the mailbox and revocation inbox lapse).
- To: Webmaster@move.com.
- Verified in Sent. Keep the sent message with headers.
- Placement: result Nearby panel and place pages, plain text,
  Homes.com and Realtor.com both rendered from
  `renderableListingLinks()` with adjacent attribution.
- `noticeSent` and `attributionReady` flipped true in
  `shared/trust-contracts.ts` in the enabling change.
