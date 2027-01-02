<script setup lang="ts">
import { PhArrowRight } from "@phosphor-icons/vue";
import type { PlaceSearchResponse } from "#shared/contracts";
import {
  normalizePlaceInput,
  placeLabel,
  resolutionFromSearch,
  type PlaceOption,
} from "~/composables/homepageTool";
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo, FEATURED_PLACE_SLUGS } from "~/data/site";

/**
 * Places index (#135, #123): search and browse are coverage,
 * featured pages are page quality. Browse scales: a state index
 * with derived counts, then a paginated state view at 50 places
 * per page. Counts come from served data, so sample fallback says
 * six places and hides featured links.
 */
usePageSeo(
  buildSeo({
    path: "/places",
    title: "Places | Culdei",
    description:
      "Search covered places or browse by state, then check monthly cost and cash needed.",
    indexable: false,
  }),
);

interface CoveredPlace extends PlaceOption {
  dataMode: "real" | "sample";
}
interface CoveredResponse {
  dataMode: "real" | "sample";
  totalPlaces: number;
  totalStates: number;
  states: { state: string; count: number }[];
  featured: CoveredPlace[];
  featuredIds: string[];
}
interface StatePageResponse {
  dataMode: "real" | "sample";
  state: string;
  total: number;
  pageSize: number;
  places: CoveredPlace[];
  nextCursor: string | null;
}

const route = useRoute();
const selectedState = computed(() => {
  const state = route.query.state;
  return typeof state === "string" && /^[A-Za-z]{2}$/.test(state)
    ? state.toUpperCase()
    : "";
});

const { data, pending, error, refresh } = await useFetch<CoveredResponse>(
  "/api/covered-places",
  { key: "covered-places" },
);
const { data: statePageData } = await useFetch<StatePageResponse>(
  "/api/covered-places",
  {
    key: "covered-state-page",
    query: computed(() => ({ state: selectedState.value })),
    watch: [selectedState],
    immediate: Boolean(selectedState.value),
  },
);

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "District of Columbia",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

const isReal = computed(() => data.value?.dataMode === "real");
const totalPlaces = computed(() => data.value?.totalPlaces ?? 0);
const totalStates = computed(() => data.value?.totalStates ?? 0);
const stateIndex = computed(() =>
  [...(data.value?.states ?? [])]
    .map((entry) => ({
      state: entry.state,
      stateName: STATE_NAMES[entry.state] ?? entry.state,
      count: entry.count,
    }))
    .sort((a, b) => a.stateName.localeCompare(b.stateName)),
);
const featured = computed(() => {
  if (!isReal.value) return [];
  // Registry and snapshot must agree; a featured link only renders
  // when both name it, so no link can 404.
  return (data.value?.featured ?? [])
    .filter((place) => FEATURED_PLACE_SLUGS.includes(place.id))
    .sort((a, b) => a.name.localeCompare(b.name));
});

// Paginated state view: cursor stack so Previous returns to the
// exact prior page; page position is always named.
const statePlaces = ref<CoveredPlace[]>([]);
const stateTotal = ref(0);
const statePageSize = ref(50);
const nextCursor = ref<string | null>(null);
const cursorStack = ref<(string | null)[]>([null]);
const pageIndex = ref(0);
const stateLoading = ref(false);
const statePageError = ref("");
watch(
  statePageData,
  (page) => {
    if (!page) return;
    statePlaces.value = page.places;
    stateTotal.value = page.total;
    statePageSize.value = page.pageSize;
    nextCursor.value = page.nextCursor;
    cursorStack.value = [null];
    pageIndex.value = 0;
  },
  { immediate: true },
);
const pageCount = computed(() =>
  Math.max(1, Math.ceil(stateTotal.value / statePageSize.value)),
);
async function loadStatePage(cursor: string | null): Promise<boolean> {
  stateLoading.value = true;
  statePageError.value = "";
  try {
    const page = await $fetch<StatePageResponse>("/api/covered-places", {
      query: { state: selectedState.value, cursor: cursor ?? undefined },
    });
    statePlaces.value = page.places;
    stateTotal.value = page.total;
    nextCursor.value = page.nextCursor;
    return true;
  } catch {
    // Keep the current page and label; never advance on failure.
    statePageError.value =
      "That page did not load. You are still on the page below. Try again.";
    return false;
  } finally {
    stateLoading.value = false;
  }
}
async function nextPage(): Promise<void> {
  if (!nextCursor.value || stateLoading.value) return;
  const cursor = nextCursor.value;
  if (await loadStatePage(cursor)) {
    cursorStack.value.push(cursor);
    pageIndex.value += 1;
  }
}
async function previousPage(): Promise<void> {
  if (pageIndex.value === 0 || stateLoading.value) return;
  const cursor = cursorStack.value[cursorStack.value.length - 2] ?? null;
  if (await loadStatePage(cursor)) {
    cursorStack.value.pop();
    pageIndex.value -= 1;
  }
}

function checkHref(place: PlaceOption): string {
  const label = encodeURIComponent(placeLabel(place));
  // County/state estimates carry their record id; the label alone
  // is not a city search string (#123).
  return place.geography && place.geography !== "place"
    ? `/?place=${label}&placeId=${encodeURIComponent(place.id)}`
    : `/?place=${label}`;
}

const placeInput = ref("");
const placeError = ref("");
const status = ref("Pick a place to start your check.");
const selected = ref<PlaceOption | null>(null);
const placeField = ref<{
  openWith: (matches: PlaceOption[], attribution?: string) => void;
  close: () => void;
  setAttribution: (attribution: string) => void;
} | null>(null);

const selectedFeatured = computed(
  () =>
    selected.value !== null &&
    featured.value.some((place) => place.id === selected.value?.id),
);

watch(placeInput, (value) => {
  if (selected.value && value !== placeLabel(selected.value)) {
    selected.value = null;
    status.value = "Pick a place to start your check.";
  }
  if (value.trim()) placeError.value = "";
});

function onSelect(place: PlaceOption): void {
  selected.value = place;
  placeError.value = "";
  status.value = `${placeLabel(place)} is covered.`;
}

async function submit(): Promise<void> {
  const input = normalizePlaceInput(placeInput.value);
  if (!input) {
    placeError.value = "Enter a city and state, or ZIP, like Phoenix, AZ.";
    status.value = "Pick a place to start your check.";
    document.getElementById("place")?.focus();
    return;
  }
  let place =
    selected.value && placeInput.value === placeLabel(selected.value)
      ? selected.value
      : null;
  if (!place) {
    try {
      const queries = /^\d{5}$/.test(input)
        ? [input]
        : [input, input.split(",")[0]?.trim() ?? ""].filter(
            (q, i, all) => q && all.indexOf(q) === i,
          );
      let response: PlaceSearchResponse | null = null;
      for (const q of queries) {
        response = await $fetch<PlaceSearchResponse>("/api/places", {
          query: { q },
        });
        if (response.places.length) break;
      }
      if (!response) throw new Error("empty search");
      placeField.value?.setAttribution(response.attribution ?? "");
      const resolution = resolutionFromSearch(input, response);
      if (resolution.kind === "ambiguous") {
        placeError.value = /^\d{5}$/.test(input)
          ? `Choose a place in ${input}.`
          : `Choose which ${input.split(",")[0]}.`;
        placeField.value?.openWith(
          resolution.matches,
          response.attribution ?? "",
        );
        document.getElementById("place")?.focus();
        return;
      }
      if (resolution.kind === "failed") {
        placeError.value = "We could not check that place. Try again.";
        document.getElementById("place")?.focus();
        return;
      }
      if (resolution.kind === "uncovered") {
        placeError.value = /^\d{5}$/.test(input)
          ? "That ZIP is not covered yet."
          : "That place is not covered yet.";
        status.value = "Browse covered places below.";
        document.getElementById("place")?.focus();
        return;
      }
      place = resolution.place;
    } catch {
      placeError.value = "We could not check that place. Try again.";
      document.getElementById("place")?.focus();
      return;
    }
  }
  await navigateTo(checkHref(place));
}
</script>

<template>
  <PageShell>
    <div class="doc-wrap places-index">
      <p class="doc-eyebrow">Places</p>
      <h1 class="content-title">Find a place to check</h1>
      <p v-if="data" class="lede places-lede">
        Search any covered place, or browse by state. Today that is
        {{ totalPlaces.toLocaleString("en-US") }} places in
        {{ totalStates }} states, and coverage grows as more places pass our
        data checks.
      </p>

      <ResultState
        v-if="pending"
        kind="loading"
        title="Loading covered places"
        message="One moment."
      />
      <ResultState
        v-else-if="error || !data"
        kind="error"
        title="We could not load covered places"
        message="Check your connection, then try again."
        action-label="Try again"
        @action="refresh()"
      />

      <template v-else>
        <form
          class="tool-card places-search"
          novalidate
          aria-label="Search covered places"
          @submit.prevent="submit"
        >
          <div class="places-search-row">
            <PlaceField
              ref="placeField"
              v-model="placeInput"
              :error="placeError"
              :show-locate="false"
              @select="onSelect"
            />
            <button class="primary-button places-search-cta" type="submit">
              Check this place
            </button>
          </div>
          <p class="places-status" role="status">
            {{ status }}
            <a
              v-if="selectedFeatured && selected"
              :href="`/places/${selected.id}`"
            >
              Read the {{ selected.name }} place page
            </a>
          </p>
        </form>
        <p class="places-example">
          New here? See an example first:
          <a href="/places/hamburg-nj">Hamburg, NJ</a>
        </p>

        <Callout v-if="!isReal" variant="warning" role="note">
          <p>
            <strong>Sample data.</strong> Real data is unavailable, so only
            sample places are listed below.
          </p>
        </Callout>

        <section
          v-if="selectedState"
          class="places-section"
          aria-labelledby="state-heading"
        >
          <h2 id="state-heading">
            {{ STATE_NAMES[selectedState] ?? selectedState }}
            <span class="places-count">
              · {{ stateTotal.toLocaleString("en-US") }}
              {{ stateTotal === 1 ? "place" : "places" }}
            </span>
          </h2>
          <p class="places-section-sub">
            Page {{ pageIndex + 1 }} of {{ pageCount }}, alphabetical.
            <a href="/places">All states</a>
          </p>
          <ul class="places-list">
            <li v-for="place in statePlaces" :key="place.id">
              <a class="places-row-link" :href="checkHref(place)">
                <span class="places-row-name">
                  {{ place.name
                  }}<span class="sr-only">, {{ place.state }}</span>
                </span>
                <span class="places-check-link">
                  Check
                  <PhArrowRight :size="20" aria-hidden="true" />
                </span>
              </a>
            </li>
          </ul>
          <p v-if="statePageError" role="alert">{{ statePageError }}</p>
          <div class="places-pagination">
            <button
              type="button"
              :disabled="pageIndex === 0 || stateLoading"
              @click="previousPage"
            >
              Previous
            </button>
            <span role="status">
              Page {{ pageIndex + 1 }} of {{ pageCount }}
            </span>
            <button
              type="button"
              :disabled="!nextCursor || stateLoading"
              @click="nextPage"
            >
              Next
            </button>
          </div>
        </section>

        <section v-else class="places-section" aria-labelledby="browse-heading">
          <h2 id="browse-heading">Browse by state</h2>
          <p class="places-section-sub">
            Pick a state, then a place to check it against your budget and cash.
          </p>
          <ul class="places-state-index">
            <li v-for="entry in stateIndex" :key="entry.state">
              <a class="places-row-link" :href="`/places?state=${entry.state}`">
                <span class="places-row-name">
                  {{ entry.stateName }}
                  <span class="places-count">
                    · {{ entry.count.toLocaleString("en-US") }}
                    {{ entry.count === 1 ? "place" : "places" }}
                  </span>
                </span>
                <span class="places-check-link">
                  Browse
                  <PhArrowRight :size="20" aria-hidden="true" />
                </span>
              </a>
            </li>
          </ul>
        </section>

        <section
          v-if="featured.length"
          class="places-section"
          aria-labelledby="featured-heading"
        >
          <h2 id="featured-heading">Featured place pages</h2>
          <p class="places-section-sub">
            {{ featured.length }} places also get a full page with the example
            cost, cash needed, and nearby places. Featured is about page
            quality, not coverage. Every covered place works in the checker,
            featured or not.
          </p>
          <ul class="places-featured">
            <li v-for="place in featured" :key="place.id">
              <a :href="`/places/${place.id}`">{{ placeLabel(place) }}</a>
            </li>
          </ul>
          <p class="places-footnote">
            Hamburg, NJ is our worked example. Its estimate range is wider, so
            it stays an example, not a featured page.
          </p>
        </section>

        <p class="places-source">
          <template v-if="isReal">
            Estimates use ACS 2020-2024 and FHFA data through 2025.
          </template>
          <template v-else>Sample data, December 2026.</template>
          {{ " " }}<a href="/methodology">How it works</a>
        </p>
      </template>
    </div>
  </PageShell>
</template>
