<script setup lang="ts">
import type { Appearance } from "~/composables/useAppearance";

defineProps<{ modelValue: Appearance }>();
defineEmits<{ "update:modelValue": [value: Appearance] }>();

const options: { value: Appearance; label: string }[] = [
  { value: "automatic", label: "Automatic" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
</script>

<template>
  <div class="appearance">
    <span id="appearance-label" class="appearance-label">Appearance</span>
    <div class="segmented" role="radiogroup" aria-labelledby="appearance-label">
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        role="radio"
        :aria-checked="modelValue === option.value"
        :class="{ 'is-active': modelValue === option.value }"
        @click="$emit('update:modelValue', option.value)"
      >
        {{ option.label }}
      </button>
    </div>
  </div>
</template>
