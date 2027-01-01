<script setup lang="ts">
import {
  PhArrowRight,
  PhCheckCircle,
  PhInfo,
  PhWarningCircle,
} from "@phosphor-icons/vue";

withDefaults(
  defineProps<{
    variant?: "info" | "success" | "warning" | "action";
    role?: "note" | "status" | "alert";
  }>(),
  { variant: "info", role: undefined },
);
</script>

<template>
  <div class="callout" :class="`callout-${variant}`" :role="role">
    <PhCheckCircle
      v-if="variant === 'success'"
      class="callout-icon"
      :size="20"
      aria-hidden="true"
    />
    <PhWarningCircle
      v-else-if="variant === 'warning'"
      class="callout-icon"
      :size="20"
      aria-hidden="true"
    />
    <PhArrowRight
      v-else-if="variant === 'action'"
      class="callout-icon"
      :size="20"
      aria-hidden="true"
    />
    <PhInfo v-else class="callout-icon" :size="20" aria-hidden="true" />
    <div class="callout-body">
      <slot />
      <div v-if="$slots.action" class="callout-action">
        <slot name="action" />
      </div>
    </div>
  </div>
</template>
