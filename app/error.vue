<script setup lang="ts">
defineProps<{ error: { statusCode?: number; statusMessage?: string } }>();
</script>

<template>
  <PageShell>
    <ResultState
      kind="error"
      :title="error.statusMessage || 'We could not load that page'"
      message="Check the spelling, or try a ZIP code. Culdei covers places with enough public data to model a typical home."
    />
    <p class="content-cta">
      <a class="primary-link" href="/">Check a place</a>
      <a href="/places/hamburg-nj">Try Hamburg, NJ or 07419</a>
      <a href="/guides">Read the guides</a>
    </p>
  </PageShell>
</template>
