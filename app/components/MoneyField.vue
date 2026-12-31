<script setup lang="ts">
defineProps<{
  id: string;
  label: string;
  description: string;
  modelValue: string;
  error: string;
  autocomplete?: string;
}>();

defineEmits<{ "update:modelValue": [value: string] }>();
</script>

<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <span :id="`${id}-description`" class="field-description">
      {{ description }}
    </span>
    <div class="input-wrap">
      <span aria-hidden="true">$</span>
      <input
        :id="id"
        :value="modelValue"
        :aria-describedby="`${id}-description ${id}-message`"
        :aria-invalid="error ? 'true' : undefined"
        :autocomplete="autocomplete"
        inputmode="decimal"
        @input="
          $emit('update:modelValue', ($event.target as HTMLInputElement).value)
        "
      />
    </div>
    <p :id="`${id}-message`" class="field-message" aria-live="polite">
      {{ error }}
    </p>
  </div>
</template>
