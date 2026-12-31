import tailwindcss from "@tailwindcss/vite";

export default defineNuxtConfig({
  compatibilityDate: "2026-12-31",
  devtools: { enabled: false },
  css: ["~/assets/css/main.css"],
  typescript: { strict: true, typeCheck: false },
  vite: { plugins: [tailwindcss()] },
  app: {
    head: {
      title: "Culdei | See if a place fits your budget",
      meta: [
        {
          name: "description",
          content:
            "See if a place fits your monthly budget and cash, before you tour.",
        },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
      ],
      htmlAttrs: { lang: "en" },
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
