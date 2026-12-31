<script setup lang="ts">
import { PhMoonStars } from "@phosphor-icons/vue";
import type { Appearance } from "~/composables/useAppearance";

defineProps<{ modelValue: Appearance }>();
defineEmits<{ "update:modelValue": [value: Appearance] }>();
</script>

<template>
  <label class="appearance">
    <PhMoonStars :size="20" aria-hidden="true" />
    Appearance
    <select
      :value="modelValue"
      aria-label="Appearance"
      @change="
        $emit(
          'update:modelValue',
          ($event.target as HTMLSelectElement).value as Appearance,
        )
      "
    >
      <option value="automatic">Automatic</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
    </select>
  </label>
</template>
