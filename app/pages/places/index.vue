<script setup lang="ts">
import { PhArrowRight } from "@phosphor-icons/vue";
import {
  normalizePlaceInput,
  placeLabel,
  resolvePlaceMatches,
  type PlaceOption,
} from "~/composables/homepageTool";
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo, FEATURED_PLACE_SLUGS } from "~/data/site";

/**
 * Places index (#135): search and browse are coverage, featured
 * pages are page quality. The 31 featured places never read as
 * the coverage limit. Counts come from served data, so sample
 * fallback says six places and hides featured links.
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
  places: CoveredPlace[];
  featuredIds: string[];
}

const { data, pending, error, refresh } = await useFetch<CoveredResponse>(
  "/api/covered-places",
  { key: "covered-places" },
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

const places = computed(() => data.value?.places ?? []);
const isReal = computed(() => data.value?.dataMode === "real");
const stateGroups = computed(() => {
  const groups = new Map<string, CoveredPlace[]>();
  for (const place of places.value) {
    const list = groups.get(place.state) ?? [];
    list.push(place);
    groups.set(place.state, list);
  }
  return [...groups.entries()]
    .map(([state, list]) => ({
      state,
      stateName: STATE_NAMES[state] ?? state,
      places: [...list].sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.stateName.localeCompare(b.stateName));
});
const featured = computed(() => {
  if (!isReal.value) return [];
  const ids = new Set(data.value?.featuredIds ?? []);
  // Registry and snapshot must agree; a featured link only renders
  // when both name it, so no link can 404.
  return places.value
    .filter(
      (place) => ids.has(place.id) && FEATURED_PLACE_SLUGS.includes(place.id),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
});

function checkHref(place: PlaceOption): string {
  return `/?place=${encodeURIComponent(placeLabel(place))}`;
}

const placeInput = ref("");
const placeError = ref("");
const status = ref("Pick a place to start your check.");
const selected = ref<PlaceOption | null>(null);
const placeField = ref<{
  openWith: (matches: PlaceOption[]) => void;
  close: () => void;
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
      const queries = [input, input.split(",")[0]?.trim() ?? ""].filter(
        (q, i, all) => q && all.indexOf(q) === i,
      );
      let found: PlaceOption[] = [];
      for (const q of queries) {
        const response = await $fetch<{ places: PlaceOption[] }>(
          "/api/places",
          { query: { q } },
        );
        found = response.places;
        if (found.length) break;
      }
      const resolution = resolvePlaceMatches(input, found);
      if (resolution.kind === "ambiguous") {
        placeError.value = `Choose which ${input.split(",")[0]}.`;
        placeField.value?.openWith(resolution.matches);
        document.getElementById("place")?.focus();
        return;
      }
      if (resolution.kind === "uncovered") {
        placeError.value = "That place is not covered yet.";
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
        {{ places.length }} places in {{ stateGroups.length }} states, and
        coverage grows as more places pass our data checks.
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

        <section class="places-section" aria-labelledby="browse-heading">
          <h2 id="browse-heading">Browse by state</h2>
          <p class="places-section-sub">
            Pick one to check it against your budget and cash.
          </p>
          <div
            v-for="group in stateGroups"
            :key="group.state"
            class="places-state"
          >
            <h3>
              {{ group.stateName }}
              <span class="places-count">
                · {{ group.places.length }}
                {{ group.places.length === 1 ? "place" : "places" }}
              </span>
            </h3>
            <ul class="places-list">
              <li v-for="place in group.places" :key="place.id">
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
          </div>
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
            quality, not coverage. Every place above works in the checker,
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
EOF echo done
