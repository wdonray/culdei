<script setup lang="ts">
/**
 * Reserved-geometry states. Empty, loading, error, and stale occupy
 * the same frame as the result they stand in for, so the page never
 * shifts when the state changes.
 */
withDefaults(
  defineProps<{
    kind: "empty" | "loading" | "error" | "stale";
    title: string;
    message: string;
    actionLabel?: string;
  }>(),
  { actionLabel: "" },
);

defineEmits<{ action: [] }>();
</script>

<template>
  <section
    class="result-state card"
    :aria-busy="kind === 'loading' ? 'true' : undefined"
    :role="kind === 'error' ? 'alert' : undefined"
    aria-live="polite"
  >
    <h2 class="card-title">{{ title }}</h2>
    <p class="card-sub">{{ message }}</p>
    <div v-if="kind === 'loading'" class="skeleton" aria-hidden="true">
      <span class="skeleton-line skeleton-line-wide" />
      <span class="skeleton-line" />
      <span class="skeleton-line skeleton-line-narrow" />
    </div>
    <button
      v-if="actionLabel"
      type="button"
      class="ghost-button result-state-action"
      @click="$emit('action')"
    >
      {{ actionLabel }}
    </button>
  </section>
</template>
