<script setup lang="ts">
import { PhCheckCircle, PhInfo, PhWarningCircle } from "@phosphor-icons/vue";
withDefaults(
  defineProps<{
    id: string;
    label: string;
    description: string;
    modelValue: string;
    error: string;
    success?: string;
    hint?: string;
    prefix?: string;
    suffix?: string;
    autocomplete?: string;
    inputmode?: "decimal" | "text";
    list?: string;
    required?: boolean;
    placeholder?: string;
  }>(),
  {
    success: "",
    hint: "",
    prefix: "",
    suffix: "",
    autocomplete: undefined,
    inputmode: "decimal",
    list: undefined,
    required: true,
    placeholder: undefined,
  },
);

defineEmits<{ "update:modelValue": [value: string]; blur: [] }>();
</script>

<template>
  <div class="field">
    <label class="field-title" :for="id">{{ label }}</label>
    <span :id="`${id}-description`" class="field-description">
      {{ description }}
    </span>
    <div class="input-wrap">
      <span v-if="prefix" class="input-prefix" aria-hidden="true">
        {{ prefix }}
      </span>
      <input
        :id="id"
        :class="{ 'has-prefix': prefix, 'has-suffix': suffix }"
        :value="modelValue"
        :aria-describedby="`${id}-description ${id}-message`"
        :aria-invalid="error ? 'true' : undefined"
        :aria-required="required ? 'true' : undefined"
        :autocomplete="autocomplete"
        :inputmode="inputmode"
        :list="list"
        :placeholder="placeholder"
        @input="
          $emit('update:modelValue', ($event.target as HTMLInputElement).value)
        "
        @blur="$emit('blur')"
      />
      <span v-if="suffix" class="input-suffix" aria-hidden="true">
        {{ suffix }}
      </span>
    </div>
    <p
      :id="`${id}-message`"
      class="field-message"
      :class="{
        'is-error': error,
        'is-success': !error && success,
        'is-hint': !error && !success && hint,
      }"
    >
      <PhWarningCircle v-if="error" :size="16" aria-hidden="true" />
      <PhCheckCircle v-else-if="success" :size="16" aria-hidden="true" />
      <PhInfo v-else-if="hint" :size="16" aria-hidden="true" />
      <span class="field-message-text">{{ error || success || hint }}</span>
    </p>
  </div>
</template>
