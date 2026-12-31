export default defineNuxtConfig({
  compatibilityDate: "2026-12-31",
  devtools: { enabled: false },
  css: ["~/assets/css/main.css"],
  typescript: { strict: true, typeCheck: false },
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
    routeRules: {
      "/api/calculate": {
        headers: { "cache-control": "private, no-store" },
      },
    },
  },
});
