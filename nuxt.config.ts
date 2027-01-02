export default defineNuxtConfig({
  compatibilityDate: "2026-12-31",
  devtools: { enabled: false },
  css: ["~/assets/css/main.css"],
  // Observability (#129): everything off by default. No DSN or
  // endpoint lives in the repo; enabling analytics also requires
  // the privacy-copy update and Donray approval. Env names:
  // NUXT_SENTRY_DSN, NUXT_RELEASE, NUXT_PUBLIC_ANALYTICS_ENDPOINT,
  // NUXT_PUBLIC_ANALYTICS_ENABLED.
  runtimeConfig: {
    // Corrections intake (#130) open since DynamoDB provisioning
    // (#141); the route also refuses when storage is unconfigured.
    // Kill switch env: NUXT_CORRECTIONS_INTAKE_ENABLED=false.
    correctionsIntakeEnabled: true,
    sentryDsn: "",
    release: "",
    public: {
      analyticsEndpoint: "",
      analyticsEnabled: false,
    },
  },
  typescript: { strict: true, typeCheck: false },
  build: { transpile: ["@phosphor-icons/vue"] },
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
    // Inline Phosphor into the server bundle. Left external, Nitro
    // traces thousands of icon files into the Amplify Lambda and
    // cold start dies with EMFILE (502). Transpile alone does not
    // stop Nitro external tracing.
    externals: {
      inline: ["@phosphor-icons/vue"],
    },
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
