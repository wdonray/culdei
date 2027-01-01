<script setup lang="ts">
// Preload the two latin faces every page paints with (UI text and
// display headings) so font swap does not shift layout. Other
// subsets load on demand through the @fontsource unicode ranges.
import newsreaderLatin from "@fontsource/newsreader/files/newsreader-latin-600-normal.woff2?url";
import publicSansLatin from "@fontsource-variable/public-sans/files/public-sans-latin-wght-normal.woff2?url";

useHead({
  link: [
    {
      rel: "preload",
      as: "font",
      type: "font/woff2",
      crossorigin: "anonymous",
      href: publicSansLatin,
    },
    {
      rel: "preload",
      as: "font",
      type: "font/woff2",
      crossorigin: "anonymous",
      href: newsreaderLatin,
    },
  ],
});
</script>

<template>
  <a class="skip-link" href="#main">Skip to main content</a>
  <NuxtPage />
</template>
