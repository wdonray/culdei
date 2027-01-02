<script setup lang="ts">
const props = defineProps<{
  error: { statusCode?: number; statusMessage?: string };
}>();

const heading =
  props.error.statusMessage &&
  !props.error.statusMessage.startsWith("Page not found")
    ? props.error.statusMessage
    : Number(props.error.statusCode) === 404
      ? "We could not find that page"
      : "We could not load that page";
useHead({
  title: `${heading} | Culdei`,
  meta: [{ name: "robots", content: "noindex, follow" }],
});
</script>

<template>
  <PageShell>
    <ResultState
      kind="error"
      :heading-level="1"
      :title="heading"
      message="Old or mistyped link. Check a place by city and state, or ZIP."
    />
    <p class="content-cta">
      <a class="primary-link" href="/">Check a place</a>
      <a href="/places">Browse places</a>
      <a href="/guides">Read the guides</a>
    </p>
  </PageShell>
</template>
