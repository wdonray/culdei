<script setup lang="ts">
import type {
  CalculateRequest,
  CalculateResponse,
  PlaceSearchResponse,
} from "#shared/contracts";
import {
  COMPARE_MAX_PLACES,
  COMPARE_STORAGE_KEY,
  addComparePlace,
  compareRequest,
  compareShareText,
  parseStoredComparePlaces,
  removeComparePlace,
  replaceComparePlace,
  serializeComparePlaces,
  type CompareSlot,
} from "~/composables/compare";
import {
  normalizePlaceInput,
  placeLabel,
  resolutionFromSearch,
  type PlaceOption,
} from "~/composables/homepageTool";
import { track } from "~/composables/useAnalytics";

/**
 * Compare places (#143): the origin result plus up to two
 * user-chosen places, in the user's order, never sorted, no
 * winner. Added places run through the same calculate API with
 * the submitted inputs; budget and cash never enter storage, the
 * URL, share text, or print. See docs/evidence/compare-places.md.
 */
const props = defineProps<{
  result: CalculateResponse;
  submitted: CalculateRequest | null;
  dirty?: boolean;
}>();
const emit = defineEmits<{ placesChange: [ids: string[]] }>();

const added = ref<PlaceOption[]>([]);
const results = reactive(new Map<string, CalculateResponse>());
const pendingIds = reactive(new Set<string>());
const errorIds = reactive(new Set<string>());
const input = ref("");
const selected = ref<PlaceOption | null>(null);
const inputError = ref("");
const status = ref("");
const changingIndex = ref<number | null>(null);
const adding = ref(false);
const placeField = ref<{
  openWith: (matches: PlaceOption[], attribution?: string) => void;
  close: () => void;
  setAttribution: (attribution: string) => void;
} | null>(null);
const fetchSequences = new Map<string, number>();

const slots = computed<CompareSlot[]>(() => [
  { place: props.result.place },
  ...added.value.map((place) => ({ place })),
]);
const isFull = computed(() => slots.value.length >= COMPARE_MAX_PLACES);
const readyResults = computed(() => [
  props.result,
  ...added.value
    .map((place) => results.get(place.id))
    .filter((r): r is CalculateResponse => Boolean(r)),
]);
const canCopy = computed(
  () => readyResults.value.length >= 2 && pendingIds.size === 0,
);

watch(
  () => slots.value.map((slot) => slot.place.id),
  (ids) => emit("placesChange", ids),
  { immediate: true },
);

onMounted(() => {
  let stored: PlaceOption[] = [];
  try {
    stored = parseStoredComparePlaces(
      localStorage.getItem(COMPARE_STORAGE_KEY),
    );
  } catch {
    stored = [];
  }
  added.value = stored.filter((place) => place.id !== props.result.place.id);
  for (const place of added.value) void fetchPlace(place);
});

function persist(): void {
  try {
    if (added.value.length) {
      localStorage.setItem(
        COMPARE_STORAGE_KEY,
        serializeComparePlaces(added.value),
      );
    } else {
      localStorage.removeItem(COMPARE_STORAGE_KEY);
    }
  } catch {
    // Storage unavailable: compare still works for this visit.
  }
}

async function fetchPlace(place: PlaceOption): Promise<void> {
  if (!props.submitted) return;
  const sequence = (fetchSequences.get(place.id) ?? 0) + 1;
  fetchSequences.set(place.id, sequence);
  pendingIds.add(place.id);
  errorIds.delete(place.id);
  try {
    const response = await $fetch<CalculateResponse>("/api/calculate", {
      method: "POST",
      body: compareRequest(props.submitted, place.id),
    });
    if (fetchSequences.get(place.id) !== sequence) return;
    results.set(place.id, response);
  } catch {
    if (fetchSequences.get(place.id) !== sequence) return;
    errorIds.add(place.id);
  } finally {
    if (fetchSequences.get(place.id) === sequence) {
      pendingIds.delete(place.id);
    }
  }
}

// New submitted numbers or a new price tier recompute every added
// place with the same inputs; the origin column is the result
// already on screen.
watch(
  () => (props.submitted ? JSON.stringify(props.submitted) : ""),
  () => {
    for (const place of added.value) void fetchPlace(place);
  },
);

// A new origin place can collide with an added slot; drop the
// duplicate rather than showing one place twice.
watch(
  () => props.result.place.id,
  (originId) => {
    if (added.value.some((place) => place.id === originId)) {
      added.value = added.value.filter((place) => place.id !== originId);
      persist();
    }
  },
);

function applySlots(next: CompareSlot[] | null, place: PlaceOption): boolean {
  if (!next) {
    status.value = slots.value.some((slot) => slot.place.id === place.id)
      ? `${placeLabel(place)} is already in the comparison.`
      : `You can compare ${COMPARE_MAX_PLACES} places. Remove one first.`;
    return false;
  }
  added.value = next.slice(1).map((slot) => slot.place);
  persist();
  void fetchPlace(place);
  return true;
}

/** Entry point for nearby rows: add, then bring compare into view. */
function addPlace(place: PlaceOption): void {
  const next = addComparePlace(slots.value, place);
  if (!applySlots(next, place)) {
    scrollToCompare();
    return;
  }
  track("compare_action", {
    action: "add",
    count: String(slots.value.length),
  });
  status.value = `${placeLabel(place)} added. Comparing ${slots.value.length} places in your order.`;
  scrollToCompare();
}

function scrollToCompare(): void {
  const heading = document.getElementById("compare-heading");
  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  document
    .getElementById("compare-places")
    ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  heading?.focus({ preventScroll: true });
}

function onSelect(place: PlaceOption): void {
  selected.value = place;
  inputError.value = "";
}

async function resolveInput(): Promise<PlaceOption | null> {
  const typed = normalizePlaceInput(input.value);
  if (
    selected.value &&
    (typed.toLowerCase() === placeLabel(selected.value).toLowerCase() ||
      (selected.value.zip !== "" && typed === selected.value.zip))
  ) {
    return selected.value;
  }
  if (!typed) {
    inputError.value = "Enter a city and state, or ZIP.";
    return null;
  }
  const queries = /^\d{5}$/.test(typed)
    ? [typed]
    : [typed, typed.split(",")[0]?.trim() ?? ""].filter(
        (q, i, all) => q && all.indexOf(q) === i,
      );
  let response: PlaceSearchResponse | null = null;
  for (const q of queries) {
    response = await $fetch<PlaceSearchResponse>("/api/places", {
      query: { q },
    });
    if (response.places.length) break;
  }
  if (!response) {
    inputError.value = "That place is not covered yet.";
    return null;
  }
  placeField.value?.setAttribution(response.attribution ?? "");
  const resolution = resolutionFromSearch(typed, response);
  if (resolution.kind === "resolved") return resolution.place;
  if (resolution.kind === "ambiguous") {
    // ZIP spans places: alphabetical choice, nothing preselected.
    placeField.value?.openWith(resolution.matches, response.attribution ?? "");
    inputError.value = /^\d{5}$/.test(typed)
      ? `Choose a place in ${typed}.`
      : `Choose which ${typed.split(",")[0]}.`;
    return null;
  }
  inputError.value =
    resolution.kind === "failed"
      ? "We could not check that place. Try again."
      : /^\d{5}$/.test(typed)
        ? "That ZIP is not covered yet."
        : "That place is not covered yet.";
  return null;
}

async function submitAdd(): Promise<void> {
  if (adding.value) return;
  adding.value = true;
  try {
    const place = await resolveInput();
    if (!place) {
      document.getElementById("compare-place")?.focus();
      return;
    }
    const next =
      changingIndex.value === null
        ? addComparePlace(slots.value, place)
        : replaceComparePlace(slots.value, changingIndex.value + 1, place);
    if (!applySlots(next, place)) return;
    track("compare_action", {
      action: changingIndex.value === null ? "add" : "change",
      count: String(slots.value.length),
    });
    status.value =
      changingIndex.value === null
        ? `${placeLabel(place)} added. Comparing ${slots.value.length} places in your order.`
        : `${placeLabel(place)} is now in the comparison, in the same position.`;
    changingIndex.value = null;
    input.value = "";
    selected.value = null;
    inputError.value = "";
    placeField.value?.close();
  } catch {
    inputError.value = "We could not check that place. Try again.";
  } finally {
    adding.value = false;
  }
}

function startChange(index: number): void {
  changingIndex.value = index;
  input.value = "";
  selected.value = null;
  inputError.value = "";
  status.value = `Choose a place to replace ${placeLabel(added.value[index]!)}.`;
  void nextTick(() => document.getElementById("compare-place")?.focus());
}

function cancelChange(): void {
  changingIndex.value = null;
  input.value = "";
  selected.value = null;
  inputError.value = "";
  status.value = "Change cancelled. The comparison is unchanged.";
}

function removeAt(index: number): void {
  const place = added.value[index]!;
  added.value = removeComparePlace(slots.value, index + 1)
    .slice(1)
    .map((slot) => slot.place);
  results.delete(place.id);
  errorIds.delete(place.id);
  if (changingIndex.value === index) changingIndex.value = null;
  persist();
  track("compare_action", {
    action: "remove",
    count: String(slots.value.length),
  });
  status.value = `${placeLabel(place)} removed.`;
  document.getElementById("compare-heading")?.focus({ preventScroll: true });
}

function clearComparison(): void {
  added.value = [];
  results.clear();
  errorIds.clear();
  changingIndex.value = null;
  persist();
  track("compare_action", { action: "clear", count: "1" });
  status.value = "Comparison cleared. Your single result is unchanged.";
}

async function copySummary(): Promise<void> {
  try {
    await navigator.clipboard.writeText(compareShareText(readyResults.value));
    track("compare_action", {
      action: "copy_summary",
      count: String(readyResults.value.length),
    });
    status.value = "Comparison copied. Your budget and cash are not in it.";
  } catch {
    status.value = "Copy did not work in this browser.";
  }
}

function backToResult(): void {
  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  document
    .getElementById("verdict")
    ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  document.getElementById("verdict-heading")?.focus({ preventScroll: true });
}

defineExpose({ addPlace, clearComparison });
</script>

<template>
  <section
    id="compare-places"
    class="compare-section"
    aria-labelledby="compare-heading"
  >
    <p class="step-eyebrow">3 · Compare places</p>
    <h2 id="compare-heading" tabindex="-1">Compare places</h2>
    <p class="compare-sub">
      Same budget and cash for every place, in your order. Costs only: no
      ranking and no winner. Utilities are shown below each monthly total.
    </p>
    <p v-if="dirty" class="compare-sub">
      Your numbers changed. Update the result above and the comparison updates
      with it.
    </p>

    <div class="compare-grid">
      <article
        class="compare-card"
        :aria-labelledby="`compare-${result.place.id}`"
      >
        <CompareCard :result="result" tag="Your result" />
      </article>

      <article
        v-for="(place, index) in added"
        :key="place.id"
        class="compare-card"
        :aria-labelledby="`compare-${place.id}`"
        :aria-busy="pendingIds.has(place.id) || undefined"
      >
        <CompareCard
          v-if="results.get(place.id)"
          :result="results.get(place.id)!"
          :tag="`Place ${index + 2} of ${slots.length}`"
        />
        <template v-else>
          <p class="compare-tag">Place {{ index + 2 }} of {{ slots.length }}</p>
          <h3 :id="`compare-${place.id}`">{{ placeLabel(place) }}</h3>
        </template>
        <p
          v-if="!results.get(place.id) && errorIds.has(place.id)"
          class="compare-state"
        >
          We could not calculate this place.
          <button
            type="button"
            class="ghost-button compare-retry"
            @click="fetchPlace(place)"
          >
            Try again
          </button>
        </p>
        <p
          v-else-if="!results.get(place.id)"
          class="compare-state"
          aria-live="polite"
        >
          Calculating with your numbers.
        </p>
        <div class="compare-card-actions">
          <button
            type="button"
            class="ghost-button"
            @click="startChange(index)"
          >
            Change place
          </button>
          <button
            type="button"
            class="ghost-button"
            :aria-label="`Remove ${placeLabel(place)} from comparison`"
            @click="removeAt(index)"
          >
            Remove
          </button>
        </div>
      </article>
    </div>

    <form
      v-if="!isFull || changingIndex !== null"
      class="compare-add"
      novalidate
      @submit.prevent="submitAdd"
    >
      <PlaceField
        ref="placeField"
        v-model="input"
        id-prefix="compare-place"
        :label="changingIndex === null ? 'Add a place' : 'Change place'"
        :error="inputError"
        :show-locate="false"
        @select="onSelect"
      />
      <div class="compare-add-actions">
        <button
          type="submit"
          class="primary-button compare-add-button"
          :aria-busy="adding || undefined"
        >
          {{
            adding
              ? "Checking place"
              : changingIndex === null
                ? "Add place"
                : "Use this place"
          }}
        </button>
        <button
          v-if="changingIndex !== null"
          type="button"
          class="ghost-button"
          @click="cancelChange"
        >
          Cancel change
        </button>
      </div>
    </form>
    <p v-else class="compare-sub">
      Comparing {{ COMPARE_MAX_PLACES }} places. Change or remove one to compare
      a different place.
    </p>

    <div class="compare-actions">
      <button
        v-if="canCopy"
        type="button"
        class="ghost-button"
        @click="copySummary"
      >
        Copy comparison
      </button>
      <button
        v-if="added.length"
        type="button"
        class="ghost-button"
        @click="clearComparison"
      >
        Clear comparison
      </button>
      <button type="button" class="ghost-button" @click="backToResult">
        Back to single result
      </button>
    </div>
    <p class="compare-status" aria-live="polite">{{ status }}</p>
  </section>
</template>
