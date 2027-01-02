import { readFileSync } from "node:fs";

// package.json `version` is the single version source (#235): it
// bakes into the client (refresh-prompt comparison), /api/version,
// and the Sentry release. shared/releases.ts and the README tag
// are drift-tested against it.
const appVersion = (
  JSON.parse(
    readFileSync(new URL("./package.json", import.meta.url), "utf8"),
  ) as { version?: string }
).version;

export default defineNuxtConfig({
  compatibilityDate: "2026-12-31",
  devtools: { enabled: false },
  css: ["~/assets/css/main.css"],
  // Observability (#129/#236): same-origin analytics and client
  // error reporting enabled Jan 2, 2027 with Donray approval.
  // Sentry project `culdei` exists; reporting to it stays off until
  // a DSN arrives via Amplify env at build time (SSR never sees
  // runtime env there). Env: NUXT_SENTRY_DSN +
  // NUXT_PUBLIC_SENTRY_DSN (same DSN), NUXT_SENTRY_WEBHOOK_SECRET,
  // NUXT_GITHUB_TOKEN. Analytics kill switch:
  // NUXT_PUBLIC_ANALYTICS_ENABLED=false. Runbook:
  // docs/backend/sentry.md.
  runtimeConfig: {
    // Corrections intake (#130) open since DynamoDB provisioning
    // (#141); the route also refuses when storage is unconfigured.
    // Kill switch env: NUXT_CORRECTIONS_INTAKE_ENABLED=false.
    correctionsIntakeEnabled: true,
    sentryDsn: "",
    sentryWebhookSecret: "",
    githubToken: "",
    githubRepo: "wdonray/culdei",
    release: appVersion,
    public: {
      version: appVersion,
      sentryDsn: "",
      sentrySampleRate: "1",
      analyticsEndpoint: "/api/analytics",
      analyticsEnabled: true,
    },
  },
  typescript: { strict: true, typeCheck: false },
  vite: { build: { modulePreload: { polyfill: false } } },
  app: {
    head: {
      title: "culdei | Can you actually afford to live there?",
      link: [
        { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
        { rel: "icon", sizes: "any", href: "/favicon.ico" },
        {
          rel: "icon",
          type: "image/png",
          sizes: "32x32",
          href: "/favicon-32x32.png",
        },
        {
          rel: "icon",
          type: "image/png",
          sizes: "16x16",
          href: "/favicon-16x16.png",
        },
        { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
        { rel: "manifest", href: "/site.webmanifest" },
      ],
      meta: [
        { name: "theme-color", content: "#256f63" },
        {
          name: "description",
          content:
            "See if a place fits your monthly budget and cash, before you tour.",
        },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
      ],
      htmlAttrs: { lang: "en" },
      noscript: [
        {
          // No-JS: result tabs cannot switch, so show every panel.
          innerHTML:
            "<style>.result-panel[hidden]{display:block}.result-tabs{display:none}</style>",
        },
      ],
      script: [
        {
          // Pre-paint appearance: no theme flash, system default.
          innerHTML:
            "try{var a=localStorage.getItem('culdei-appearance');if(a==='light'||a==='dark')document.documentElement.dataset.appearance=a}catch(e){}",
          tagPosition: "head",
        },
      ],
    },
  },
  nitro: {
    // Amplify compute must run Node 22: the app requires Node >=22
    // (package.json engines). Nitro defaults the Amplify runtime to
    // nodejs20.x, which crashes the SSR function and returns 502.
    awsAmplify: {
      runtime: "nodejs22.x",
    },
    // Icons are vendored regular-weight paths (app/components/icons.ts);
    // no icon package for Nitro to trace into the Amplify Lambda.
    // Do not prerender HTML on Amplify. The deploy manifest routes
    // /* to Compute, and the compute bundle has no static/ beside
    // it in Lambda: prerendered pages resolve to ../../static/*.html
    // asset paths that do not exist there, so SSR hangs ~6s and
    // Amplify returns 502. Pages render dynamically with public
    // cache headers below. Sitemap/robots are plain files served
    // by the /*.* static route. The private calculation is never
    // cached: budget and cash travel in its request body.
    prerender: {
      routes: ["/sitemap.xml", "/robots.txt"],
    },
    routeRules: {
      "/how-we-make-money": { redirect: "/privacy" },
      // Public SSR pages cache like place/guide pages. The homepage
      // HTML carries only the labeled sample result; saved numbers
      // stay in browser storage and never reach SSR.
      "/": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/privacy": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/methodology": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/terms": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/disclaimer": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/corrections": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/api/calculate": {
        headers: { "cache-control": "private, no-store" },
      },
      "/api/corrections": {
        headers: { "cache-control": "private, no-store" },
      },
      "/api/health": {
        headers: { "cache-control": "private, no-store" },
      },
      "/api/analytics": {
        headers: { "cache-control": "private, no-store" },
      },
      "/api/errors": {
        headers: { "cache-control": "private, no-store" },
      },
      "/version": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/analytics": {
        headers: {
          "cache-control": "public, max-age=300, stale-while-revalidate=3600",
        },
      },
      // The refresh check must never read a cached version.
      "/api/version": {
        headers: { "cache-control": "private, no-store" },
      },
      "/api/analytics-summary": {
        headers: {
          "cache-control": "public, max-age=300, stale-while-revalidate=3600",
        },
      },
      "/api/sentry-webhook": {
        headers: { "cache-control": "private, no-store" },
      },
      "/api/places": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/places/**": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/guides/**": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/sitemap.xml": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
      "/robots.txt": {
        headers: {
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      },
    },
  },
});
