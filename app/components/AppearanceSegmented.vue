<script setup lang="ts">
import type { Appearance } from "~/composables/useAppearance";

const props = defineProps<{ modelValue: Appearance }>();
const emit = defineEmits<{ "update:modelValue": [value: Appearance] }>();

function onKeydown(event: KeyboardEvent): void {
  if (
    ![
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "Home",
      "End",
    ].includes(event.key)
  )
    return;
  event.preventDefault();
  const current = options.findIndex(
    (option) => option.value === props.modelValue,
  );
  const delta =
    event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
  const next =
    event.key === "Home"
      ? options[0]!
      : event.key === "End"
        ? options[options.length - 1]!
        : options[(current + delta + options.length) % options.length]!;
  emit("update:modelValue", next.value);
  requestAnimationFrame(() => {
    document
      .querySelector<HTMLButtonElement>(
        `[data-appearance-option="${next.value}"]`,
      )
      ?.focus();
  });
}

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
        :tabindex="modelValue === option.value ? 0 : -1"
        :data-appearance-option="option.value"
        @click="emit('update:modelValue', option.value)"
        @keydown="onKeydown"
      >
        {{ option.label }}
      </button>
    </div>
  </div>
</template>
