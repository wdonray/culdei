<script setup lang="ts">
defineProps<{ error: { statusCode?: number; statusMessage?: string } }>();
</script>

<template>
  <PageShell>
    <ResultState
      kind="error"
      :title="error.statusMessage || 'We could not load that page'"
      message="Check the spelling. This preview covers Hamburg, NJ (07419); more places are coming."
    />
    <p class="content-cta">
      <a class="primary-link" href="/">Check Hamburg</a>
      <a href="/places/hamburg-nj">Try Hamburg, NJ or 07419</a>
      <a href="/guides">Read the guides</a>
    </p>
  </PageShell>
</template>
