<script setup lang="ts">
import {
  applyAppearance,
  isAppearance,
  type Appearance,
} from "~/composables/useAppearance";

const appearance = ref<Appearance>("automatic");

watch(appearance, (value) => {
  applyAppearance(value);
  if (import.meta.client) localStorage.setItem("culdei-appearance", value);
});

onMounted(() => {
  const saved = localStorage.getItem("culdei-appearance");
  if (isAppearance(saved)) appearance.value = saved;
});
</script>

<template>
  <div class="shell">
    <header class="site-header">
      <a class="brand" href="/" aria-label="culdei home">
        <LogoMark />
        <span class="wordmark">culdei</span>
      </a>
      <nav class="site-nav" aria-label="Site">
        <a href="/">Check a place</a>
        <a href="/places/hamburg-nj">Places</a>
        <a href="/guides">Guides</a>
        <a href="/methodology">How it works</a>
      </nav>
    </header>

    <main id="main" class="page-main" tabindex="-1">
      <slot />
    </main>

    <footer class="site-footer">
      <div class="footer-copy">
        <p class="brand-line">kul-DAY. Can you afford to live there?</p>
        <p>
          Estimates only. This is not financial advice, a quote, or loan
          approval.
        </p>
        <nav class="footer-links" aria-label="Trust and legal">
          <a href="/methodology">Methodology</a>
          <a href="/corrections">Corrections</a>
          <a href="/how-we-make-money">How we make money</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/disclaimer">Disclaimer</a>
        </nav>
      </div>
      <AppearanceSegmented v-model="appearance" />
    </footer>
  </div>
</template>
