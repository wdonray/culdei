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
      message="This preview covers Hamburg, NJ (07419)."
    />
    <p class="content-cta">
      <a class="primary-link" href="/">Check Hamburg</a>
      <a href="/places/hamburg-nj">Hamburg place page</a>
      <a href="/guides">Read the guides</a>
    </p>
  </PageShell>
</template>
