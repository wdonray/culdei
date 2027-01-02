<script setup lang="ts">
import { PhCrosshair, PhWarningCircle } from "~/components/icons";
import {
  normalizePlaceInput,
  placeLabel,
  type PlaceOption,
} from "~/composables/homepageTool";

/**
 * Place entry (#133): plain text input with a covered-place
 * suggestion listbox overlay and an in-field location button.
 * No select, no datalist. The listbox overlays, so opening it
 * moves nothing on the page. Keyboard: arrows move, Home and End
 * jump, Enter chooses the active option, Escape closes.
 */
const props = withDefaults(
  defineProps<{
    modelValue: string;
    error: string;
    locating?: boolean;
    showLocate?: boolean;
    idPrefix?: string;
    label?: string;
  }>(),
  { locating: false, showLocate: true, idPrefix: "place", label: "Place" },
);

const emit = defineEmits<{
  "update:modelValue": [value: string];
  select: [place: PlaceOption];
  locate: [];
}>();

const suggestions = ref<PlaceOption[]>([]);
const attribution = ref("");
const open = ref(false);
const activeIndex = ref(-1);
let debounce: ReturnType<typeof setTimeout> | null = null;
let fetchSequence = 0;

const activeId = computed(() =>
  open.value && activeIndex.value >= 0
    ? `${props.idPrefix}-option-${activeIndex.value}`
    : undefined,
);

function close(): void {
  // Cancel any pending fetch so the list cannot reopen after
  // Escape, blur, or choosing an option.
  if (debounce) clearTimeout(debounce);
  debounce = null;
  fetchSequence++;
  open.value = false;
  activeIndex.value = -1;
}

/**
 * Open with a fixed match list (ambiguous submit disambiguation).
 * No option is preselected for a ZIP choice: active starts unset
 * so Enter cannot silently pick the first candidate (#123).
 */
function openWith(matches: PlaceOption[], zipAttribution = ""): void {
  suggestions.value = matches;
  attribution.value = zipAttribution;
  open.value = matches.length > 0;
  activeIndex.value = -1;
}
/** Show ZIP attribution after a resolution with no choice list. */
function setAttribution(zipAttribution: string): void {
  attribution.value = zipAttribution;
}
defineExpose({ openWith, close, setAttribution });

async function fetchSuggestions(query: string): Promise<void> {
  const sequence = ++fetchSequence;
  try {
    const response = await $fetch<{
      places: PlaceOption[];
      attribution: string | null;
    }>("/api/places", {
      query: { q: query },
    });
    if (sequence !== fetchSequence) return; // stale response
    attribution.value = response.attribution ?? "";
    // Exact ZIP shows every match; typing prefixes cap at six.
    suggestions.value = /^\d{5}$/.test(query)
      ? response.places
      : response.places.slice(0, 6);
    open.value = suggestions.value.length > 0;
    activeIndex.value = -1;
  } catch {
    // Suggestion failure is silent; submit reports the real error.
    if (sequence === fetchSequence) close();
  }
}

function onInput(event: Event): void {
  const value = (event.target as HTMLInputElement).value;
  emit("update:modelValue", value);
  if (debounce) clearTimeout(debounce);
  // Suggestions describe the previous text until the new fetch
  // lands; never let an arrow key reopen that stale list.
  suggestions.value = [];
  open.value = false;
  activeIndex.value = -1;
  const query = normalizePlaceInput(value);
  if (query.length < 2) {
    fetchSequence++;
    suggestions.value = [];
    close();
    return;
  }
  debounce = setTimeout(() => void fetchSuggestions(query), 250);
}

function choose(place: PlaceOption): void {
  emit("update:modelValue", placeLabel(place));
  emit("select", place);
  close();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    if (!open.value && suggestions.value.length) {
      open.value = true;
      activeIndex.value =
        event.key === "ArrowDown" ? 0 : suggestions.value.length - 1;
    } else if (open.value) {
      const delta = event.key === "ArrowDown" ? 1 : -1;
      activeIndex.value =
        activeIndex.value < 0
          ? delta > 0
            ? 0
            : suggestions.value.length - 1
          : (activeIndex.value + delta + suggestions.value.length) %
            suggestions.value.length;
    } else {
      return;
    }
    event.preventDefault();
  } else if (event.key === "Home" && open.value) {
    activeIndex.value = 0;
    event.preventDefault();
  } else if (event.key === "End" && open.value) {
    activeIndex.value = suggestions.value.length - 1;
    event.preventDefault();
  } else if (
    event.key === "Enter" &&
    open.value &&
    activeIndex.value >= 0 &&
    suggestions.value[activeIndex.value]
  ) {
    event.preventDefault();
    choose(suggestions.value[activeIndex.value]!);
  } else if (event.key === "Escape" && open.value) {
    event.preventDefault();
    close();
  }
}

onBeforeUnmount(() => {
  if (debounce) clearTimeout(debounce);
});
</script>

<template>
  <div class="field place-field">
    <label class="field-title" :for="props.idPrefix">{{ props.label }}</label>
    <span :id="`${props.idPrefix}-description`" class="field-description">
      City and state, or ZIP
    </span>
    <div class="input-wrap">
      <input
        :id="props.idPrefix"
        :class="{ 'has-locate': props.showLocate }"
        :value="props.modelValue"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="open"
        :aria-controls="`${props.idPrefix}-listbox`"
        :aria-activedescendant="activeId"
        :aria-describedby="`${props.idPrefix}-description ${props.idPrefix}-message`"
        :aria-invalid="props.error ? 'true' : undefined"
        aria-required="true"
        autocomplete="off"
        inputmode="text"
        placeholder="Example: Phoenix, AZ"
        @input="onInput"
        @keydown="onKeydown"
        @blur="close"
      />
      <button
        v-if="props.showLocate"
        type="button"
        class="locate-button"
        aria-label="Use my location"
        title="Use my location"
        :aria-busy="props.locating || undefined"
        @click="emit('locate')"
      >
        <PhCrosshair :size="20" aria-hidden="true" />
      </button>
      <div v-if="open" class="place-suggestions">
        <ul
          :id="`${props.idPrefix}-listbox`"
          class="place-suggestions-list"
          role="listbox"
          aria-label="Covered places"
        >
          <li
            v-for="(place, index) in suggestions"
            :id="`${props.idPrefix}-option-${index}`"
            :key="place.id"
            class="place-option"
            :class="{ 'is-active': index === activeIndex }"
            role="option"
            :aria-selected="index === activeIndex"
            @mousedown.prevent="choose(place)"
            @mouseenter="activeIndex = index"
          >
            <span>{{ placeLabel(place) }}</span>
            <span v-if="place.zip" class="place-option-zip">
              {{ place.zip }}
            </span>
          </li>
        </ul>
        <p v-if="attribution" class="place-attribution">
          {{ attribution }}
        </p>
      </div>
    </div>
    <p
      :id="`${props.idPrefix}-message`"
      class="field-message"
      :class="{ 'is-error': props.error }"
    >
      <PhWarningCircle v-if="props.error" :size="16" aria-hidden="true" />
      <span class="field-message-text">{{ props.error }}</span>
    </p>
    <!-- Below-field attribution only with an error: after a choice
         the overlay already carried it, and appearing here would
         shift the money fields. -->
    <p v-if="attribution && !open && props.error" class="place-attribution">
      {{ attribution }}
    </p>
  </div>
</template>
