export default defineNuxtConfig({
  compatibilityDate: "2026-12-31",
  devtools: { enabled: false },
  css: ["~/assets/css/main.css"],
  typescript: { strict: true, typeCheck: false },
  build: { transpile: ["@phosphor-icons/vue"] },
  app: {
    head: {
      title: "culdei | Can you actually afford to live there?",
      meta: [
        {
          name: "description",
          content:
            "See if a place fits your monthly budget and cash, before you tour.",
        },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
      ],
      htmlAttrs: { lang: "en" },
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
    // Public pages are prerendered and cached. The private calculation
    // is never cached: budget and cash travel in its request body.
    prerender: {
      routes: [
        "/",
        "/places/hamburg-nj",
        "/guides",
        "/guides/monthly-budget-versus-cash-to-close",
        "/guides/what-owning-cost-includes",
        "/guides/reading-a-place-page",
        "/methodology",
        "/corrections",
        "/how-we-make-money",
        "/privacy",
        "/terms",
        "/disclaimer",
        "/sitemap.xml",
        "/robots.txt",
      ],
    },
    routeRules: {
      "/api/calculate": {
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
