<script setup lang="ts">
import {
  PhCheckCircle,
  PhClock,
  PhInfo,
  PhMapPin,
  PhWarningCircle,
} from "@phosphor-icons/vue";

/**
 * Reserved-geometry states. Empty, loading, error, and stale occupy
 * the exact same frame: tag row, title, message, visual area, and
 * action row are all reserved whether or not a state fills them, so
 * switching states never moves the page.
 */
withDefaults(
  defineProps<{
    kind: "empty" | "loading" | "error" | "stale";
    title: string;
    message: string;
    actionLabel?: string;
    headingLevel?: 1 | 2;
  }>(),
  { actionLabel: "", headingLevel: 2 },
);

defineEmits<{ action: [] }>();

const TAGS = {
  empty: "Start here",
  loading: "Checking",
  error: "Needs a fix",
  stale: "Update pending",
} as const;
</script>

<template>
  <section
    class="result-state card"
    :data-kind="kind"
    :aria-busy="kind === 'loading' ? 'true' : undefined"
    :role="kind === 'error' ? 'alert' : undefined"
    :aria-live="kind === 'error' ? undefined : 'polite'"
  >
    <p class="state-tag" :class="`state-tag-${kind}`">
      <PhMapPin v-if="kind === 'empty'" :size="16" aria-hidden="true" />
      <PhClock v-else-if="kind === 'loading'" :size="16" aria-hidden="true" />
      <PhWarningCircle
        v-else-if="kind === 'error'"
        :size="16"
        aria-hidden="true"
      />
      <PhInfo v-else :size="16" aria-hidden="true" />
      {{ TAGS[kind] }}
    </p>
    <component :is="`h${headingLevel}`" class="state-title">
      {{ title }}
    </component>
    <p class="state-message">{{ message }}</p>
    <div class="state-visual" aria-hidden="true">
      <div v-if="kind === 'loading'" class="skeleton" aria-hidden="true">
        <span class="skeleton-line skeleton-line-wide" />
        <span class="skeleton-line" />
        <span class="skeleton-line skeleton-line-narrow" />
      </div>
      <div v-else-if="kind !== 'error'" class="state-bands">
        <span class="state-band state-band-teal">
          <PhCheckCircle :size="16" aria-hidden="true" /> Fits
        </span>
        <span class="state-band state-band-clay">Stretch</span>
        <span class="state-band state-band-sand">Out of reach</span>
      </div>
    </div>
    <div class="state-action-row">
      <button
        v-if="actionLabel"
        type="button"
        class="ghost-button result-state-action"
        @click="$emit('action')"
      >
        {{ actionLabel }}
      </button>
    </div>
  </section>
</template>
