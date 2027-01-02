<script setup lang="ts">
const props = defineProps<{
  error: { statusCode?: number; statusMessage?: string };
}>();

useHead({
  title: `${props.error.statusMessage || "We could not load that page"} | Culdei`,
  meta: [{ name: "robots", content: "noindex, follow" }],
});
</script>

<template>
  <PageShell>
    <ResultState
      kind="error"
      :heading-level="1"
      :title="error.statusMessage || 'We could not load that page'"
      message="Check a place by city and state, or ZIP."
    />
    <p class="content-cta">
      <a class="primary-link" href="/">Check a place</a>
      <a href="/places">Browse places</a>
      <a href="/guides">Read the guides</a>
    </p>
  </PageShell>
</template>
