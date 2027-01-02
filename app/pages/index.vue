<script setup lang="ts">
import {
  PhArrowDown,
  PhChartBar,
  PhCheckCircle,
  PhHouse,
} from "~/components/icons";
import type {
  CalculateRequest,
  CalculateResponse,
  PlaceSearchResponse,
  PriceTierId,
} from "#shared/contracts";
import {
  formatMoney,
  parseMoneyInput,
  parseRateInput,
} from "~/composables/format";
import {
  CASH_LABELS,
  MONTHLY_LABELS,
  cashBand,
  monthlyBand,
} from "~/composables/verdict";
import {
  budgetError,
  cashError,
  formatMoneyEntry,
  locationErrorMessage,
  normalizePlaceInput,
  parseSavedInputs,
  placeLabel,
  resolutionFromSearch,
  roundCoordinate,
  type PlaceOption,
} from "~/composables/homepageTool";
import { usePageSeo } from "~/composables/usePageSeo";
import { track } from "~/composables/useAnalytics";
import { buildSeo, isStaleData } from "~/data/seo";
import { freshnessLabel } from "#shared/freshness";
import newsreaderItalicLatin from "@fontsource/newsreader/files/newsreader-latin-600-italic.woff2?url";

// The full result is hidden until submit, so its code stays out of
// the initial bundle. The loader is awaited during submit (and
// preloaded on CTA intent) so scroll and focus still land on the
// rendered heading.
const loadVerdictResult = () => import("~/components/VerdictResult.vue");
const loadAssumptionDrawer = () => import("~/components/AssumptionDrawer.vue");
const VerdictResult = defineAsyncComponent(loadVerdictResult);
const ComparePlaces = defineAsyncComponent(
  () => import("~/components/ComparePlaces.vue"),
);
const AssumptionDrawer = defineAsyncComponent(loadAssumptionDrawer);
function preloadResult(): void {
  void loadVerdictResult();
  void loadAssumptionDrawer();
}

// The hero headline paints in Newsreader italic; preload that face
// here only, since other pages do not use it above the fold.
useHead({
  link: [
    {
      rel: "preload",
      as: "font",
      type: "font/woff2",
      crossorigin: "anonymous",
      href: newsreaderItalicLatin,
    },
  ],
});

usePageSeo(
  buildSeo({
    path: "/",
    title: "culdei | Can you actually afford to live there?",
    description:
      "See if a place fits your monthly budget and cash, before you tour.",
    indexable: true,
  }),
);

// Empty start (#187): no prefilled place, budget, or cash. Examples
// live in placeholder attributes only. Saved inputs restore below.
const placeInput = ref("");
const resolvedPlace = ref<PlaceOption | null>(null);
const placeField = ref<{
  openWith: (matches: PlaceOption[], attribution?: string) => void;
  close: () => void;
  setAttribution: (attribution: string) => void;
} | null>(null);
const locating = ref(false);
const hasSaved = ref(false);
const budgetInput = ref("");
const cashInput = ref("");
const rateInput = ref("7.21");
const utilitiesInput = ref("");
const hoaInput = ref("");
const priceInput = ref("");
const priceTier = ref<PriceTierId>("typical");
const errors = reactive({ place: "", budget: "", cash: "" });
const statusOverride = ref("");
const pending = ref(false);
let submitting = false;
const resultUpdated = ref(false);
const lastSubmitted = ref<CalculateRequest | null>(null);
const hasSubmitted = ref(false);
const resultRevealed = ref(false);
const currentRequest = computed<CalculateRequest | null>(() => {
  const placeId =
    placeMatchesResolved(placeInput.value) && resolvedPlace.value
      ? resolvedPlace.value.id
      : "";
  const monthlyBudgetCents = parseMoneyInput(budgetInput.value);
  const cashCents = parseMoneyInput(cashInput.value);
  const rateBps = parseRateInput(rateInput.value);
  const utilitiesCents = utilitiesInput.value.trim()
    ? parseMoneyInput(utilitiesInput.value)
    : null;
  const hoaCents = hoaInput.value.trim()
    ? parseMoneyInput(hoaInput.value)
    : null;
  const priceCents = priceInput.value.trim()
    ? parseMoneyInput(priceInput.value)
    : null;
  if (
    !placeId ||
    monthlyBudgetCents === null ||
    budgetError(budgetInput.value) ||
    cashCents === null ||
    cashError(cashInput.value) ||
    rateBps === null ||
    (utilitiesInput.value.trim() && utilitiesCents === null) ||
    (hoaInput.value.trim() && hoaCents === null) ||
    (priceInput.value.trim() && priceCents === null)
  ) {
    return null;
  }
  return {
    placeId,
    monthlyBudgetCents,
    cashCents,
    rateBps,
    utilitiesCents,
    hoaCents,
    priceCents,
    priceTier: priceCents ? "typical" : priceTier.value,
  };
});
function sameRequest(
  a: CalculateRequest | null,
  b: CalculateRequest | null,
): boolean {
  return Boolean(a && b && JSON.stringify(a) === JSON.stringify(b));
}
const inputsDirty = computed(
  () =>
    Boolean(lastSubmitted.value) &&
    !sameRequest(currentRequest.value, lastSubmitted.value),
);
const previewPaused = computed(() => inputsDirty.value || !hasSubmitted.value);
const previewEmptyCopy = computed(() => {
  if (inputsDirty.value)
    return {
      eyebrow: "Numbers changed",
      title: "Your previous result is below.",
      body: `Update the form, then press \u201cUpdate the result for ${resolvedPlace.value?.name ?? "your place"}\u201d to refresh this preview.`,
    };
  if (
    placeInput.value.trim() &&
    budgetInput.value.trim() &&
    cashInput.value.trim()
  )
    return {
      eyebrow: "Ready to preview",
      title: "Your preview updates when you submit.",
      body: "Press \u201cSee the result\u201d to see monthly cost, cash needed, and nearby places.",
    };
  return {
    eyebrow: "No preview yet",
    title: "Finish the form to see your preview.",
    body: "Monthly cost, cash needed, and nearby places will appear here.",
  };
});
const status = computed(() => {
  if (statusOverride.value) return statusOverride.value;
  if (pending.value) return "Calculating your cost.";
  if (inputsDirty.value) return "Your numbers changed. Update the result.";
  if (hasSubmitted.value) return "Result ready below.";
  const fieldsReady =
    placeInput.value.trim() !== "" &&
    !budgetError(budgetInput.value) &&
    !cashError(cashInput.value);
  return fieldsReady
    ? "Your numbers are ready. See the result."
    : "Enter your place, budget, and cash.";
});
// Non-blocking sanity hints (#187): a $30,000 budget typo once
// produced a false "Comfortable." The hint names the yearly
// equivalent and asks about an extra zero; submit always proceeds.
const budgetHint = computed(() => {
  const cents = parseMoneyInput(budgetInput.value);
  if (cents === null || cents < 1_000_000) return "";
  return `${formatMoney(cents * 12)}/year. Extra zero?`;
});
const cashHint = computed(() => {
  const cents = parseMoneyInput(cashInput.value);
  if (cents === null || cents < 50_000_000) return "";
  return "Check for an extra zero.";
});
// Programmatic field changes (locate, clear, restore) set their own
// status sentence; the watcher must not wipe it on the same flush.
let keepStatusOnNextInputChange = false;
watch([placeInput, budgetInput, cashInput], () => {
  if (keepStatusOnNextInputChange) {
    keepStatusOnNextInputChange = false;
  } else {
    statusOverride.value = "";
  }
  resultUpdated.value = false;
  // Errors clear live once the field is fixed; empty stays guidance, not red,
  // until a submit attempt.
  if (errors.place && currentRequest.value) errors.place = "";
  if (errors.budget && !budgetError(budgetInput.value)) errors.budget = "";
  if (errors.cash && !cashError(cashInput.value)) errors.cash = "";
  if (placeMatchesResolved(placeInput.value)) errors.place = "";
});

const result = ref<CalculateResponse | null>(null);
const comparePlaceIds = ref<string[]>([]);
const comparePlaces = ref<{
  addPlace: (place: PlaceOption) => void;
  clearComparison: () => void;
} | null>(null);

const resultStale = computed(() =>
  result.value
    ? isStaleData(result.value.assumptions.sourceDate, new Date())
    : false,
);

const ctaLabel = computed(() => {
  if (inputsDirty.value && resolvedPlace.value)
    return `Update the result for ${resolvedPlace.value.name}`;
  if (currentRequest.value && resolvedPlace.value)
    return `See the result for ${resolvedPlace.value.name}`;
  return "See the result";
});
const placeholderCopy = computed(() =>
  placeInput.value.trim() && budgetInput.value.trim() && cashInput.value.trim()
    ? "Press the button to see your result."
    : "Enter your numbers above, then press the button.",
);

onMounted(() => {
  // Places index handoff (#135): ?place= carries the place only.
  // Budget and cash stay empty; nothing submits or saves until
  // the user enters numbers and presses the button.
  const queryPlace = useRoute().query.place;
  const queryPlaceId = useRoute().query.placeId;
  if (typeof queryPlace === "string" && queryPlace.trim()) {
    keepStatusOnNextInputChange = true;
    placeInput.value = queryPlace.slice(0, 80);
    // County/state estimate handoff from Places carries the record
    // id, since its label is not a city search string (#123).
    if (
      typeof queryPlaceId === "string" &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(queryPlaceId)
    ) {
      resolvedPlace.value = {
        id: queryPlaceId,
        name: placeInput.value,
        state: "",
        zip: "",
      };
    }
    statusOverride.value = `${placeInput.value} is ready. Enter your budget and cash.`;
    document.getElementById("budget")?.focus();
    return;
  }
  // A bare hash reveals nothing; only the user's own saved inputs
  // restore, and they recalculate below. Restore never steals
  // focus, even when the saved place is no longer covered (#133).
  const saved = readSavedInputs();
  if (!saved) return;
  hasSaved.value = true;
  placeInput.value = saved.place;
  budgetInput.value = saved.budget;
  cashInput.value = saved.cash;
  void submit(false, false);
});

function readSavedInputs(): {
  place: string;
  budget: string;
  cash: string;
} | null {
  try {
    const raw = localStorage.getItem("culdei-inputs");
    const saved = parseSavedInputs(raw);
    if (raw && !saved) {
      // Corrupt or out-of-bounds saved data is discarded whole.
      try {
        localStorage.removeItem("culdei-inputs");
      } catch {
        // Storage is unavailable; the empty start still stands.
      }
    }
    return saved;
  } catch {
    // Blocked storage: empty start, no error shown on load.
    return null;
  }
}

function saveInputs(): void {
  try {
    // Place name and money only. Coordinates are never saved.
    localStorage.setItem(
      "culdei-inputs",
      JSON.stringify({
        place: placeInput.value,
        budget: budgetInput.value,
        cash: cashInput.value,
      }),
    );
    hasSaved.value = true;
  } catch {
    statusOverride.value = "This browser could not save your numbers.";
  }
}

/**
 * Clear saved numbers resets storage and screen (#133): on a shared
 * device the numbers must not stay visible after clearing.
 */
function clearSaved(): void {
  try {
    localStorage.removeItem("culdei-inputs");
    localStorage.removeItem("culdei-compare-places");
  } catch {
    // Nothing to clear if storage is unavailable.
  }
  comparePlaces.value?.clearComparison();
  hasSaved.value = false;
  keepStatusOnNextInputChange = true;
  placeInput.value = "";
  budgetInput.value = "";
  cashInput.value = "";
  priceTier.value = "typical";
  resolvedPlace.value = null;
  errors.place = "";
  errors.budget = "";
  errors.cash = "";
  result.value = null;
  lastSubmitted.value = null;
  hasSubmitted.value = false;
  resultRevealed.value = false;
  resultUpdated.value = false;
  statusOverride.value = "Saved numbers cleared.";
  document.getElementById("place")?.focus();
}

function onPlaceSelect(place: PlaceOption): void {
  // A tier scenario belongs to the place it was picked for; a new
  // place starts at Typical so its verdict is the published basis.
  if (resolvedPlace.value?.id !== place.id) priceTier.value = "typical";
  resolvedPlace.value = place;
  errors.place = "";
}

function onTierChange(tier: PriceTierId): void {
  if (tier === priceTier.value && result.value?.priceTier === tier) return;
  priceTier.value = tier;
  track("price_tier", { tier });
  // Recompute in place: no scroll, no focus move, headline updates
  // under the control the user just pressed.
  void submit(false);
}

function placeMatchesResolved(input: string): boolean {
  // Label or ZIP only: a bare name may be ambiguous (Springfield),
  // so it must never keep an earlier resolution alive. Submit
  // resolves bare names through search and normalizes to the label.
  if (!resolvedPlace.value) return false;
  const normalized = normalizePlaceInput(input).toLowerCase();
  return (
    normalized === placeLabel(resolvedPlace.value).toLowerCase() ||
    (resolvedPlace.value.zip !== "" && normalized === resolvedPlace.value.zip)
  );
}

type PlaceOutcome = "resolved" | "ambiguous" | "uncovered" | "failed";

async function resolvePlaceInput(): Promise<PlaceOutcome> {
  if (placeMatchesResolved(placeInput.value)) return "resolved";
  if (!normalizePlaceInput(placeInput.value)) return "uncovered";
  try {
    const input = normalizePlaceInput(placeInput.value);
    // Search by full entry, then by name part: sample-mode search
    // matches names/ZIPs, not "City, ST" strings. A ZIP is one
    // exact query returning every candidate (#123).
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
    if (!response) return "uncovered";
    placeField.value?.setAttribution(response.attribution ?? "");
    const resolution = resolutionFromSearch(input, response);
    if (resolution.kind === "resolved") {
      resolvedPlace.value = resolution.place;
      return "resolved";
    }
    if (resolution.kind === "ambiguous") {
      // ZIP spans places, or same name in several states: the user
      // chooses from the alphabetical list; nothing is preselected.
      placeField.value?.openWith(
        resolution.matches,
        response.attribution ?? "",
      );
      return "ambiguous";
    }
    if (resolution.kind === "failed") return "failed";
    return "uncovered";
  } catch {
    // A failed check is not "not covered": wording tells the user
    // to retry rather than retype a correct place.
    return "failed";
  }
}

/**
 * Location runs only from the place field button press, never on
 * load. Coordinates are rounded to about 1 km before sending, used
 * once to find the nearest covered place, and never saved.
 */
function locate(): void {
  if (locating.value) return;
  if (!("geolocation" in navigator)) {
    statusOverride.value = "Location unavailable. Type a place instead.";
    return;
  }
  locating.value = true;
  statusOverride.value = "Finding your place.";
  navigator.geolocation.getCurrentPosition(
    (position) => {
      void (async () => {
        try {
          const response = await $fetch<{ place: PlaceOption | null }>(
            "/api/nearest-place",
            {
              method: "POST",
              body: {
                lat: roundCoordinate(position.coords.latitude),
                lng: roundCoordinate(position.coords.longitude),
              },
            },
          );
          if (response.place) {
            resolvedPlace.value = response.place;
            keepStatusOnNextInputChange = true;
            placeInput.value = placeLabel(response.place);
            errors.place = "";
            statusOverride.value = `Nearest covered place: ${placeLabel(response.place)}.`;
          } else {
            statusOverride.value = "No covered place nearby. Type a place.";
          }
        } catch {
          statusOverride.value = "Could not check location. Type a place.";
        } finally {
          locating.value = false;
        }
      })();
    },
    (error) => {
      locating.value = false;
      statusOverride.value = locationErrorMessage(error.code);
    },
    { timeout: 10_000, maximumAge: 300_000 },
  );
}

function validate(placeOutcome: PlaceOutcome): CalculateRequest | null {
  const placeId =
    placeMatchesResolved(placeInput.value) && resolvedPlace.value
      ? resolvedPlace.value.id
      : "";
  const monthlyBudgetCents = parseMoneyInput(budgetInput.value);
  const cashCents = parseMoneyInput(cashInput.value);
  const rateBps = parseRateInput(rateInput.value);
  const utilitiesCents = utilitiesInput.value.trim()
    ? parseMoneyInput(utilitiesInput.value)
    : null;
  const hoaCents = hoaInput.value.trim()
    ? parseMoneyInput(hoaInput.value)
    : null;
  const priceCents = priceInput.value.trim()
    ? parseMoneyInput(priceInput.value)
    : null;

  const normalizedPlace = normalizePlaceInput(placeInput.value);
  errors.place = placeId
    ? ""
    : placeOutcome === "ambiguous"
      ? /^\d{5}$/.test(normalizedPlace)
        ? `Choose a place in ${normalizedPlace}.`
        : `Choose which ${normalizedPlace.split(",")[0]}.`
      : placeOutcome === "failed"
        ? "We could not check that place. Try again."
        : placeInput.value.trim()
          ? /^\d{5}$/.test(normalizedPlace)
            ? "That ZIP is not covered yet."
            : "That place is not covered yet."
          : "Enter a city and state, or ZIP.";
  errors.budget = budgetError(budgetInput.value);
  errors.cash = cashError(cashInput.value);

  if (
    !placeId ||
    monthlyBudgetCents === null ||
    cashCents === null ||
    rateBps === null ||
    (utilitiesInput.value.trim() && utilitiesCents === null) ||
    errors.budget ||
    errors.cash
  ) {
    statusOverride.value = "Check the highlighted fields.";
    return null;
  }
  return {
    placeId,
    monthlyBudgetCents,
    cashCents,
    rateBps,
    utilitiesCents,
    hoaCents,
    priceCents,
    priceTier: priceCents ? "typical" : priceTier.value,
  };
}

async function submit(
  scrollToResult = true,
  focusErrors = true,
): Promise<void> {
  if (pending.value || submitting) return;
  submitting = true;
  try {
    await submitInner(scrollToResult, focusErrors);
  } finally {
    submitting = false;
  }
}

async function submitInner(
  scrollToResult: boolean,
  focusErrors: boolean,
): Promise<void> {
  const placeOutcome = await resolvePlaceInput();
  const request = validate(placeOutcome);
  if (!request) {
    if (focusErrors) {
      const firstError = errors.place
        ? "place"
        : errors.budget
          ? "budget"
          : "cash";
      document.getElementById(firstError)?.focus();
    }
    return;
  }
  placeField.value?.close();
  if (
    resolvedPlace.value &&
    placeInput.value !== placeLabel(resolvedPlace.value)
  ) {
    keepStatusOnNextInputChange = true;
    placeInput.value = placeLabel(resolvedPlace.value);
  }
  pending.value = true;
  resultUpdated.value = false;
  statusOverride.value = "";
  try {
    const [response] = await Promise.all([
      $fetch<CalculateResponse>("/api/calculate", {
        method: "POST",
        body: request,
      }),
      loadVerdictResult(),
      loadAssumptionDrawer(),
    ]);
    result.value = response;
    // Bands only, never amounts. Disabled unless configured.
    track("result_view", {
      monthly_band: monthlyBand(
        response.owningMonthlyCents,
        response.monthlyBudgetCents,
      ),
      cash_band: cashBand(response.cashCents, response.minimumCashCents),
    });
    saveInputs();
    lastSubmitted.value = request;
    hasSubmitted.value = true;
    resultRevealed.value = true;
    resultUpdated.value = true;
    if (scrollToResult) {
      // The result chunk is async: wait for its heading to render
      // before scrolling and focusing, or focus lands nowhere.
      let heading: HTMLElement | null = null;
      for (let attempt = 0; attempt < 120 && !heading; attempt++) {
        await nextTick();
        heading = document.getElementById("verdict-heading");
        if (!heading) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
      }
      const verdict = document.getElementById("verdict");
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      verdict?.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "start",
      });
      heading?.focus({ preventScroll: true });
    }
  } catch {
    track("calculation_error", { code: "network" });
    statusOverride.value = "We could not calculate your cost. Try again.";
  } finally {
    pending.value = false;
  }
}

function applyAssumptions(values: {
  rate: string;
  utilities: string;
  hoa: string;
  price: string;
}): void {
  rateInput.value = values.rate;
  utilitiesInput.value = values.utilities;
  hoaInput.value = values.hoa;
  priceInput.value = values.price;
  // Your price and a tier are mutually exclusive; entering a price
  // returns the scenario to Typical and the result says so.
  if (values.price.trim()) priceTier.value = "typical";
  void submit(false);
}
</script>

<template>
  <PageShell :padded="false">
    <section class="hero">
      <div class="hero-copy">
        <h1>Can you <em>actually afford</em> to live there?</h1>
        <p class="lede">Monthly cost and cash needed to own a home.</p>
        <ul class="trust-chips">
          <li>
            <PhChartBar :size="16" aria-hidden="true" />
            No place scores
          </li>
          <li>
            <PhCheckCircle :size="16" aria-hidden="true" />
            Free to use
          </li>
        </ul>
        <aside
          class="sample-preview"
          :aria-label="
            previewPaused || !result ? previewEmptyCopy.eyebrow : 'Your preview'
          "
        >
          <div v-if="previewPaused || !result" class="preview-empty">
            <p class="sample-preview-eyebrow preview-empty-eyebrow">
              <PhHouse :size="20" aria-hidden="true" />
              {{ previewEmptyCopy.eyebrow }}
            </p>
            <p class="preview-empty-title">{{ previewEmptyCopy.title }}</p>
            <p class="preview-empty-body">{{ previewEmptyCopy.body }}</p>
          </div>
          <template v-else>
            <p class="sample-preview-eyebrow">
              Your preview<template v-if="result.priceSource === 'yours'">
                · your price {{ formatMoney(result.priceCents) }}</template
              ><template
                v-else-if="(result.priceTier ?? 'typical') !== 'typical'"
              >
                · {{ result.priceTier }}-priced homes
                {{ formatMoney(result.priceCents) }}</template
              >
            </p>
            <dl>
              <div>
                <dt>Monthly cost</dt>
                <dd>
                  <strong
                    >{{ formatMoney(result.owningMonthlyCents) }}/mo</strong
                  >
                  <span>{{
                    MONTHLY_LABELS[
                      monthlyBand(
                        result.owningMonthlyCents,
                        result.monthlyBudgetCents,
                      )
                    ]
                  }}</span>
                </dd>
              </div>
              <div>
                <dt>Cash needed to buy</dt>
                <dd>
                  <strong>{{ formatMoney(result.minimumCashCents) }}</strong>
                  <span>{{
                    CASH_LABELS[
                      cashBand(result.cashCents, result.minimumCashCents)
                    ]
                  }}</span>
                </dd>
              </div>
              <div>
                <dt>Nearby</dt>
                <dd>
                  <span>{{
                    result.nearby.some((n) => n.monthlyDeltaCents < 0)
                      ? "Lower-cost places included"
                      : result.farther.length > 0
                        ? "Farther lower-cost places included"
                        : "No lower-cost places found"
                  }}</span>
                </dd>
              </div>
            </dl>
          </template>
          <p v-if="!previewPaused && result">
            {{
              result.dataMode === "real"
                ? `${freshnessLabel(result.freshness, result.dataMode) ?? "Modeled estimate"}. Matches your result below.`
                : "Sample data. Matches your result below."
            }}
          </p>
        </aside>
      </div>

      <form
        id="check-place"
        class="tool-card"
        novalidate
        @submit.prevent="submit()"
      >
        <p class="step-eyebrow">1 · Check a place</p>
        <h2 class="tool-title">Your numbers</h2>
        <p class="tool-sub">Your numbers. Nothing is prefilled.</p>

        <PlaceField
          ref="placeField"
          v-model="placeInput"
          :error="errors.place"
          :locating="locating"
          @select="onPlaceSelect"
          @locate="locate"
        />

        <div class="money-row">
          <MoneyField
            id="budget"
            v-model="budgetInput"
            label="Monthly budget"
            description="Mortgage, taxes, insurance and upkeep combined"
            placeholder="Example: 3,500"
            autocomplete="off"
            prefix="$"
            :error="errors.budget"
            :hint="budgetHint"
            @blur="budgetInput = formatMoneyEntry(budgetInput)"
          />
          <MoneyField
            id="cash"
            v-model="cashInput"
            label="Cash available"
            description="Down payment, closing, moving and reserve"
            placeholder="Example: 50,000"
            autocomplete="off"
            prefix="$"
            :error="errors.cash"
            :hint="cashHint"
            @blur="cashInput = formatMoneyEntry(cashInput)"
          />
        </div>

        <div class="privacy-row">
          <p class="privacy-note">
            Not stored or logged. Saved only in this browser.
            <a href="/privacy">Privacy</a>
          </p>
          <button
            v-if="hasSaved"
            type="button"
            class="clear-saved-button"
            @click="clearSaved"
          >
            Clear saved numbers
          </button>
        </div>

        <button
          class="primary-button"
          :class="{ 'is-dirty': inputsDirty }"
          type="submit"
          :aria-disabled="pending"
          :aria-busy="pending"
          @pointerenter="preloadResult"
          @focus="preloadResult"
        >
          <span v-if="pending" class="cta-spinner" aria-hidden="true" />
          <span>{{ pending ? "Calculating your cost" : ctaLabel }}</span>
          <PhArrowDown v-if="!pending" :size="20" aria-hidden="true" />
        </button>
        <p
          class="status-line"
          :class="{ 'is-ready': resultUpdated }"
          aria-live="polite"
        >
          {{ status }}
        </p>
      </form>
    </section>

    <Callout v-if="result && resultStale" variant="warning" role="note">
      <p>
        <strong>Update pending.</strong> Using data from
        {{ result.assumptions.sourceDate }}.
      </p>
    </Callout>
    <VerdictResult
      v-if="result && resultRevealed"
      :result="result"
      :updated="resultUpdated"
      :submitted="hasSubmitted"
      :dirty="inputsDirty"
      :aria-busy="pending ? 'true' : undefined"
      @save="saveInputs"
      @clear="clearSaved"
      :compare-place-ids="comparePlaceIds"
      @tier-change="onTierChange"
      @add-to-compare="comparePlaces?.addPlace($event)"
    >
      <template #assumptions>
        <AssumptionDrawer
          :rate="rateInput"
          :utilities="utilitiesInput"
          :hoa="hoaInput"
          :price="priceInput"
          :modeled-price-label="
            result ? formatMoney(result.place.modeledPriceCents) : ''
          "
          @done="applyAssumptions"
        />
      </template>
    </VerdictResult>
    <ComparePlaces
      v-if="result && resultRevealed"
      ref="comparePlaces"
      :result="result"
      :submitted="lastSubmitted"
      :dirty="inputsDirty"
      @places-change="comparePlaceIds = $event"
    />
    <section v-if="!result || !resultRevealed" class="result-placeholder">
      <p class="step-eyebrow">2 · Your result</p>
      <h2>Your full result will appear here.</h2>
      <p>{{ placeholderCopy }}</p>
    </section>
  </PageShell>
</template>
