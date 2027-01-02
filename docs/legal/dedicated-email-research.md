# Dedicated Culdei email: AWS vs Spaceship (Jan 2, 2027)

Status: RESEARCH ONLY. Nothing bought, no account created, no DNS
changed. Awaiting Donray's approval of the exact spend in
"Recommendation" below. Terms stay unpublished; site stays
`noindex, nofollow`; this is not a launch step.

Context: Donray approved Terms naming him operator, a dedicated
Culdei email (AWS or Spaceship), and a $100 liability cap
(`docs/legal/terms-draft.md`, PR #231). culdei.com and www serve
branch main on Amplify over HTTPS since Jan 1, 2027, with DNS in a
Route 53 hosted zone in Donray's AWS account (873097943690,
us-east-1). The email must receive terms, privacy, copyright, and
legal notices reliably, and let Donray reply as Culdei. The
Corrections form stays for number errors; it cannot receive legal
notices or reply.

All prices checked Jan 2, 2027 on the providers' own pages unless
noted. Prices exclude tax; checkout may add tax.

## Recommendation

**Spaceship Spacemail Pro: $18.88 for 2 years ($0.79/month),
after a 30-day free trial, renewing at $18.88/2 years.**

Plain English: it is the only option of the two that is a real
mailbox Donray can buy today. AWS's mailbox product (WorkMail)
closed to new customers on April 30, 2026 and shuts down March 31,
2027, so it cannot be started. The remaining AWS route (SES) is
not a mailbox at all: it is parts (receiving rules, storage, a
Lambda function we write and maintain) that forward mail to
Donray's personal inbox. That is cheaper by about $9/year and
worse at the one job that matters here: a legal notice landing
somewhere obvious, in a spam folder Donray can check, with a reply
that comes from the Culdei address. $9.44/year buys the boring,
supported version of that.

Exact approval needed from Donray before anyone acts:

1. Create a Spaceship account (or use his existing one if he has
   it) and start Spacemail Pro for culdei.com: 30-day free trial,
   then **$18.88 charged for the first 2 years**, renewing at
   $18.88/2 years, plus any tax checkout shows. Whether the trial
   needs a payment method up front is shown at checkout; do not
   enter one without his word.
2. Add the DNS records listed under "Spaceship setup" to the
   existing Route 53 hosted zone. No domain transfer, no
   nameserver change, no Amplify change.

Suggested addresses (one mailbox, aliases deliver to it):

- `contact@culdei.com` — the mailbox itself, and the address
  published in Terms and Privacy. Clear to a lawyer, a regulator,
  and a normal user alike; replies come from it natively.
- `legal@culdei.com`, `privacy@culdei.com`,
  `copyright@culdei.com` — aliases (Pro includes 10), so notices
  addressed the formal way still land in the same inbox. Publish
  `legal@` alongside `contact@` in Terms if Donray wants the
  formal route named; verify send-as-alias works during setup
  before relying on replying from an alias.
- Not `hello@`: friendly, but it reads as marketing, and this
  address exists mainly so formal notices have a credible home.
- Leave catch-all off at first. It catches misspellings but also
  every spam dictionary attack; the aliases cover the expected
  names. Revisit only if real mail is missed.

Also set mailbox forwarding to Donray's personal inbox with
"keep a copy" on, so a notice exists in two places, and enable
2FA. Check the spam folder when checking the inbox; no filter is
perfect and a legal notice in spam is still delivered mail.

## Option A: AWS

### WorkMail: not available

Amazon WorkMail was AWS's hosted mailbox: $4.00 per user per
month with 50 GB storage. AWS ended new sign-ups on April 30,
2026 and ends support March 31, 2027, after which the console and
resources are inaccessible; AWS itself points customers to
third-party providers (Kopano Cloud, Zoho Mail, Zoom Mail). Unless
Donray's account had a WorkMail organization before April 30, 2026
(nothing in the repo suggests one, and even then it dies March 31,
2027), WorkMail is not an option at any price. Do not start here.

### SES receiving + Lambda forwarding: cheap parts, no mailbox

Amazon SES can receive mail for a verified domain in us-east-1
(MX `10 inbound-smtp.us-east-1.amazonaws.com`) and run receipt
rules: save raw mail to S3, invoke Lambda, publish to SNS, bounce,
or stop. SES has no POP/IMAP and no inbox; the standard forwarding
recipe is SES receipt rule → S3 → Lambda rewrites and re-sends via
SES to a personal address (AWS's own blog documents this).

Cost at legal-notice volume is effectively cents: à la carte
inbound is $0.10 per 1,000 emails plus $0.09 per 1,000 incoming
256 KB chunks, outbound $0.10 per 1,000 recipients; new SES
account/region pairs default to the Essentials plan at $0.16 per
1,000 (switchable to à la carte). S3 storage and Lambda invocations
add fractions of a cent at this volume. The Route 53 hosted zone
($0.50/month) is already being paid and does not change. Realistic
total: under $1/year unless spam volume explodes, in which case
the bill is still small but the forwarding noise is not.

Setup effort is the real price:

1. Verify culdei.com as an SES identity (DKIM CNAMEs in Route 53),
   add the MX record, and SPF/DMARC TXT records.
2. Create an S3 bucket with a bucket policy for SES, a Lambda
   forwarder with IAM roles, and a receipt rule set (only one rule
   set can be active per region).
3. Handle forwarding correctly: rewrite From/Reply-To so SPF and
   DMARC pass at the destination, preserve attachments and the
   original sender, and never drop mail on a spam verdict (SES
   only reports spam/virus/SPF/DKIM/DMARC verdicts; our code
   decides, and a wrong decision silently eats a legal notice).
4. SES starts in a sandbox: sending only to verified addresses,
   200/day. Forwarding to Donray's verified personal address works
   in the sandbox, but replying as `contact@culdei.com` to an
   arbitrary sender needs a production-access request (AWS says
   initial response within 96 hours), and even then replies need
   an SMTP client configured with SES credentials, separate from
   the personal inbox.
5. Own the failure modes forever: Lambda errors, SES rule changes,
   destination spam filtering of forwarded mail, and monitoring so
   a silent break is noticed before a notice is missed. The raw
   copy in S3 is a genuine plus for evidence, but nobody reads an
   S3 bucket daily.

Verdict: fine infrastructure, wrong tool for one low-volume legal
inbox. It trades $9.44/year for code Donray's agents must maintain
and a reply path that is awkward exactly when a formal reply
matters.

## Option B: Spaceship Spacemail

Spacemail is Spaceship's hosted mailbox. Plans checked Jan 2,
2027 on spaceship.com/business-email (30-day free trial on all):

| Plan     | First 2 years     | Renewal /2 yr | Mailboxes | Storage    | Aliases   |
| -------- | ----------------- | ------------- | --------- | ---------- | --------- |
| Pro      | $18.88 ($0.79/mo) | $18.88        | 1         | 5 GB       | 10        |
| Business | $28.68 ($1.20/mo) | $39.84        | 3         | 10 GB each | 50        |
| Advanced | $44.69 ($1.86/mo) | $63.84        | 5         | 15 GB each | Unlimited |

Pro is enough: one mailbox, 5 GB, 10 aliases, catch-all available,
calendar/contacts, IMAP/SMTP/POP3, 2FA, Jellyfish anti-spam
(included, on by default; covers spam, phishing, viruses,
malware), unlimited incoming mail, 500 outgoing/hour on paid plans
(20/hour during trial). One subscription covers one domain and
cannot be used with subdomains, which fits culdei.com exactly.
Refunds are generally non-refundable, with a discretionary
first-purchase cancel within 30 days.

The domain does **not** need to be registered or transferred to
Spaceship. External domains are a supported path: during setup
("Unboxing") Spaceship shows the DNS records to add at the current
DNS provider. DNS stays in Route 53; Amplify records are untouched.
Records for a third-party domain (Spaceship knowledge base,
updated May 18, 2026), added to the Route 53 hosted zone:

| Host                   | Type        | Value                                               |
| ---------------------- | ----------- | --------------------------------------------------- |
| (verification)         | TXT         | Unique value from Spaceship Advanced DNS; add first |
| `@`                    | MX 0        | `mx1.spacemail.com`                                 |
| `@`                    | MX 0        | `mx2.spacemail.com`                                 |
| `@`                    | TXT         | `v=spf1 include:spf.spacemail.com ~all`             |
| `spacemail._domainkey` | TXT         | Unique DKIM value from Spaceship account            |
| `_dmarc`               | TXT         | `v=DMARC1; p=none; rua=mailto:contact@culdei.com`   |
| `_autodiscover._tcp`   | SRV 0 0 443 | `autoconfig.spacemail.com` (optional)               |

Before replacing anything, check the zone for existing MX/SPF
records (none are expected, but verify; two MX sets would split
mail). Spaceship says allow up to 48-72 hours for propagation on
third-party DNS, though Route 53 changes usually land in minutes
to hours. Start DMARC at `p=none` (monitor only) and tighten later
once real sending is proven; do not start at `p=reject`.

### Spaceship setup steps (after Donray approves)

1. Donray creates/logs into Spaceship, starts Spacemail Pro trial
   for culdei.com, approves the $18.88/2-year charge after trial.
2. Add verification TXT, then MX/SPF/DKIM/DMARC records above in
   Route 53 (agent can do this with his go-ahead; it is a DNS
   change, so it waits for the same approval).
3. Create `contact@culdei.com` mailbox; add `legal@`, `privacy@`,
   `copyright@` aliases; enable 2FA; forwarding to personal inbox
   with keep-a-copy.
4. Test from an outside account: send to each address, reply from
   `contact@`, confirm SPF/DKIM/DMARC pass and nothing lands in
   spam on either side.
5. Only then fill the address into Terms/Privacy drafts for
   Donray's publish decision. Publishing Terms is a separate step,
   not part of this task.

## Free forwarding-only alternative (not recommended)

Cloudflare Email Routing forwards domain mail to a verified inbox
for $0, but the domain's DNS must move to Cloudflare nameservers,
which means recreating the Route 53/Amplify records elsewhere and
giving up the current setup to save $9.44/year. It also has no
mailbox and no reply-as-domain. Not worth touching working DNS
for. (Checked against Cloudflare documentation summaries dated
Nov 2026; Donray asked for AWS vs Spaceship, so this is noted only
to close the "isn't forwarding free?" question.)

## Comparison

|                          | AWS SES forwarding                                                         | Spaceship Spacemail Pro                                        |
| ------------------------ | -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Mailbox                  | None; forward to personal inbox                                            | Real mailbox, webmail + IMAP/SMTP                              |
| Cost                     | Cents/year usage; no subscription                                          | $18.88/2 years after 30-day trial                              |
| Setup                    | DKIM/MX + S3 + Lambda + IAM + rules; sandbox/production-access for replies | Buy, add 6 DNS records, create mailbox                         |
| Reply as Culdei          | Needs production access + separate SMTP setup                              | Native                                                         |
| Spam handling            | Verdicts only; our code must not drop legal mail                           | Jellyfish filter + visible spam folder                         |
| Legal-notice reliability | Depends on our Lambda and destination filtering; raw copy in S3            | Provider mailbox + optional forwarded copy; 99.9% uptime claim |
| Lock-in                  | Low; code and raw mail in Donray's AWS                                     | Low; IMAP export, MX change moves provider                     |
| Ongoing burden           | Monitor/maintain forwarder                                                 | Check inbox and spam folder                                    |
| Donray must click/pay    | Approve DNS + AWS resources; no payment                                    | Approve account + $18.88/2 yr (+tax) + DNS records             |

WorkMail is excluded from the table: closed to new customers
April 30, 2026, ends March 31, 2027, $4/user/month for existing
customers only.

## Sources (checked Jan 2, 2027)

- AWS WorkMail end of support (no new customers from April 30,
  2026; support ends March 31, 2027):
  https://docs.aws.amazon.com/pdfs/workmail/latest/adminguide/workmail-ag.pdf
- AWS WorkMail pricing ($4.00/user/month, 50 GB, existing
  customers): https://aws.amazon.com/workmail/pricing
- AWS SES pricing (Essentials $0.16/1,000 default for new
  account/regions since July 21, 2026; à la carte inbound/outbound
  $0.10/1,000 plus $0.09/1,000 chunks):
  https://aws.amazon.com/ses/pricing/
- AWS SES receiving concepts (receipt rules, no POP/IMAP, verdicts
  reported not acted on):
  https://docs.aws.amazon.com/ses/latest/dg/receiving-email-concepts.html
- AWS SES MX record / us-east-1 receiving endpoint:
  https://docs.aws.amazon.com/ses/latest/dg/receiving-email-mx-record.html
- AWS SES sandbox and production access:
  https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html
- AWS blog, forwarding incoming email via SES + S3 + Lambda:
  https://aws.amazon.com/blogs/messaging-and-targeting/forward-incoming-email-to-an-external-destination/
- AWS Route 53 pricing ($0.50/hosted zone/month, already paid):
  https://aws.amazon.com/route53/pricing/
- Spaceship Spacemail plans, trial, aliases, Jellyfish, limits,
  external-domain setup: https://www.spaceship.com/business-email/
- Spaceship DNS records for third-party domains (updated
  May 18, 2026):
  https://www.spaceship.com/knowledgebase/spacemail-dns-records-third-party-domain/
- Spaceship getting started (forwarding with keep-a-copy, spam
  management):
  https://www.spaceship.com/knowledgebase/getting-started-with-spacemail/
