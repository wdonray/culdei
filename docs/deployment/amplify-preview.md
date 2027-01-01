# Amplify preview: status and lessons (Dec 31, 2026)

## Status: preview, not launch

- The Amplify preview is live at
  https://main.d21auo8rk01p2m.amplifyapp.com. Donray removed the preview
  password, so it is public to anyone with the link.
- It is still a preview, not a public launch. `customHttp.yml` sends
  `X-Robots-Tag: noindex, nofollow` on every route, which overrides the
  indexable meta some pages carry for the future launch.
- Not done and not authorized by the preview existing: connecting the
  culdei.com domain, provisioning DynamoDB or any other AWS resource,
  sending the Realtor notice, publishing launch place pages, submitting a
  sitemap, or announcing a launch. Each stays behind its ticket and
  Donray approval (#141, #142).
- Canonical and sitemap URLs already name `https://culdei.com` as the
  future origin. Those strings do not mean the domain is connected or
  live, and the preview must not be indexed under either origin.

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

Preview liveness and the removed password are Donray-confirmed Dec 31,
2026 state recorded here so agents do not re-add a password, re-enable
indexing, or mistake the preview for launch readiness. Re-verify against
the live preview and Amplify console before any launch step; this file
does not authorize spending, provisioning, or domain changes.
