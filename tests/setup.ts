import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from "vue";

/**
 * Nuxt auto-imports Vue helpers in app code. Component tests run
 * outside Nuxt, so provide the same globals here.
 */
Object.assign(globalThis, {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
});
