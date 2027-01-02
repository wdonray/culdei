# Amplify deployment: status and lessons (Jan 1, 2027)

## Status: preview, not launch

- culdei.com and www were connected Jan 1, 2027 evening at Donray's
  request: Route 53 hosted zone in the same account, Amplify-managed
  SSL, apex and www both map to branch main with no redirect between
  them. The preview URL serves the same branch.
- Domain connected is not a public launch. `customHttp.yml` sends
  `X-Robots-Tag: noindex, nofollow` on every route. Verify that header
  on the custom domain after every deployment change; losing it would
  start indexation ahead of Donray's launch decision.
- Still not done: indexation, sitemap submission, Realtor notice,
  launch place publication, launch announcement. Each stays behind
  its ticket and Donray approval (#142).

## Lessons from PRs #153-#156 (do not regress)

1. Node 22 compute runtime (PR #153). Nitro defaulted the Amplify SSR
   runtime to `nodejs20.x` while the app requires Node >= 22
   (`package.json` engines), crashing compute with 502s.
   `nitro.awsAmplify.runtime` is pinned to `nodejs22.x`, and
   `amplify.yml` builds with `nvm use 22` and
   `NITRO_PRESET=aws_amplify`.
2. Inline Phosphor (PRs #154-#155). Left external, Nitro traced thousands
   of `@phosphor-icons/vue` files into the Amplify Lambda and cold start
   died with EMFILE (502). `build.transpile` alone does not stop Nitro
   external tracing; `nitro.externals.inline: ["@phosphor-icons/vue"]`
   bundles the icons instead.
3. No HTML prerender for Amplify SSR (PR #156). The deploy manifest
   routes `/*` to Compute, but prerendered HTML lives in `static/`, which
   is not beside compute in Lambda; asset paths resolved to missing
   `../../static/*.html`, SSR hung, and Amplify returned 502. Pages
   render dynamically with public cache headers; prerender only the
   sitemap and robots plain files. Ticket text saying "prerender gated
   places" is superseded by this: place pages render through SSR unless
   a future deployment design proves prerendered HTML is served
   correctly on Amplify.
4. The private calculation is never cached: budget and cash travel in
   the `/api/calculate` request body, and the route stays
   `private, no-store` in every deployment shape.

## Verification note

Domain connection is Donray-confirmed Jan 1, 2027 state recorded here
so agents do not re-enable indexing or mistake the live domain for
launch readiness. Re-verify against the live site and Amplify console
before any launch step; this file does not authorize spending or
further domain changes.
