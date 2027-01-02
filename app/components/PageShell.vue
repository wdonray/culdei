<script setup lang="ts">
import { PhCaretDown } from "~/components/icons";
import {
  applyAppearance,
  isAppearance,
  type Appearance,
} from "~/composables/useAppearance";

/** One header and footer for every page, home included. */
withDefaults(defineProps<{ padded?: boolean }>(), { padded: true });

const appearance = ref<Appearance>("automatic");
const menuOpen = ref(false);
const route = useRoute();
const menuButton = ref<HTMLButtonElement | null>(null);
function closeMenu(returnFocus = false): void {
  menuOpen.value = false;
  if (returnFocus) menuButton.value?.focus();
}

watch(
  () => route.path,
  () => closeMenu(),
);

watch(appearance, (value) => {
  applyAppearance(value);
  if (!import.meta.client) return;
  try {
    localStorage.setItem("culdei-appearance", value);
  } catch {
    // Blocked storage: appearance still applies for this visit.
  }
});

onMounted(() => {
  try {
    const saved = localStorage.getItem("culdei-appearance");
    if (isAppearance(saved)) appearance.value = saved;
  } catch {
    // Blocked storage: keep automatic.
  }
});
</script>

<template>
  <div class="shell">
    <header class="site-header">
      <a class="brand" href="/" aria-label="culdei home">
        <LogoMark />
        <span class="wordmark">culdei</span>
      </a>
      <button
        ref="menuButton"
        type="button"
        class="menu-button"
        aria-controls="site-nav"
        :aria-expanded="menuOpen ? 'true' : 'false'"
        @click="menuOpen = !menuOpen"
        @keydown.esc="closeMenu(true)"
      >
        Menu
        <PhCaretDown :size="20" aria-hidden="true" />
      </button>
      <nav
        id="site-nav"
        class="site-nav"
        :class="{ 'is-open': menuOpen }"
        aria-label="Site"
        @click="closeMenu()"
        @keydown.esc="closeMenu(true)"
      >
        <a href="/" :aria-current="route.path === '/' ? 'page' : undefined"
          >Check a place</a
        >
        <a
          href="/places"
          :aria-current="
            route.path === '/places' || route.path.startsWith('/places/')
              ? 'page'
              : undefined
          "
          >Places</a
        >
        <a
          href="/guides"
          :aria-current="
            route.path === '/guides' || route.path.startsWith('/guides/')
              ? 'page'
              : undefined
          "
          >Guides</a
        >
        <a
          href="/methodology"
          :aria-current="route.path === '/methodology' ? 'page' : undefined"
          >How it works</a
        >
        <AppearanceSegmented v-model="appearance" />
      </nav>
    </header>

    <main id="main" :class="{ 'page-main': padded }" tabindex="-1">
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
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/disclaimer">Disclaimer</a>
          <a href="/version">Version</a>
          <a href="/analytics">Analytics</a>
          <a href="/licenses.txt">Licenses</a>
        </nav>
      </div>
    </footer>
  </div>
</template>
