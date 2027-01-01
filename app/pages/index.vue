<script setup lang="ts">
import {
  PhArrowDown,
  PhChartBar,
  PhCheckCircle,
  PhHouse,
} from "@phosphor-icons/vue";
import {
  DEFAULT_REQUEST,
  type CalculateRequest,
  type CalculateResponse,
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
import { usePageSeo } from "~/composables/usePageSeo";
import { track } from "~/composables/useAnalytics";
import { buildSeo, isStaleData } from "~/data/site";
import newsreaderItalicLatin from "@fontsource/newsreader/files/newsreader-latin-600-italic.woff2?url";

// The full result is hidden until submit, so its code stays out of
// the initial bundle. The loader is awaited during submit (and
// preloaded on CTA intent) so scroll and focus still land on the
// rendered heading.
const loadVerdictResult = () => import("~/components/VerdictResult.vue");
const loadAssumptionDrawer = () => import("~/components/AssumptionDrawer.vue");
const VerdictResult = defineAsyncComponent(loadVerdictResult);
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

const placeInput = ref("Hamburg, NJ");
const resolvedPlace = ref<{ id: string; name: string; state: string }>({
  id: "hamburg-nj",
  name: "Hamburg",
  state: "NJ",
});
const budgetInput = ref(
  (DEFAULT_REQUEST.monthlyBudgetCents / 100).toLocaleString("en-US"),
);
const cashInput = ref(
  (DEFAULT_REQUEST.cashCents / 100).toLocaleString("en-US"),
);
const rateInput = ref("7.21");
const utilitiesInput = ref("");
const hoaInput = ref("");
const errors = reactive({ place: "", budget: "", cash: "" });
const statusOverride = ref("");
const pending = ref(false);
const resultUpdated = ref(false);
const lastSubmitted = ref<CalculateRequest | null>(null);
const hasSubmitted = ref(false);
const resultRevealed = ref(false);
const currentRequest = computed<CalculateRequest | null>(() => {
  const placeId = placeMatchesResolved(placeInput.value)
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
  if (
    !placeId ||
    monthlyBudgetCents === null ||
    monthlyBudgetCents < 10_000 ||
    cashCents === null ||
    rateBps === null ||
    (utilitiesInput.value.trim() && utilitiesCents === null) ||
    (hoaInput.value.trim() && hoaCents === null)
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
  };
});
function sameRequest(
  a: CalculateRequest | null,
  b: CalculateRequest | null,
): boolean {
  return Boolean(a && b && JSON.stringify(a) === JSON.stringify(b));
}
const isSample = computed(() =>
  sameRequest(currentRequest.value, DEFAULT_REQUEST),
);
const inputsDirty = computed(
  () =>
    Boolean(lastSubmitted.value) &&
    !sameRequest(currentRequest.value, lastSubmitted.value),
);
const previewPaused = computed(
  () => inputsDirty.value || (!hasSubmitted.value && !isSample.value),
);
const previewEmptyCopy = computed(() => {
  if (inputsDirty.value)
    return {
      eyebrow: "Numbers changed",
      title: "Your previous result is below.",
      body: `Update the form, then press \u201cUpdate the result for ${resolvedPlace.value.name}\u201d to refresh this preview.`,
    };
  if (currentRequest.value)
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
  if (isSample.value) return "Sample numbers. Change any number.";
  return currentRequest.value
    ? "Your numbers are ready. See the result."
    : "Finish your numbers to see the result.";
});
watch([placeInput, budgetInput, cashInput], () => {
  statusOverride.value = "";
  resultUpdated.value = false;
  // Errors clear live once the field is fixed; empty stays guidance, not red,
  // until a submit attempt.
  if (errors.place && currentRequest.value) errors.place = "";
  if (
    errors.budget &&
    parseMoneyInput(budgetInput.value) !== null &&
    (parseMoneyInput(budgetInput.value) ?? 0) >= 10_000
  )
    errors.budget = "";
  if (errors.cash && parseMoneyInput(cashInput.value) !== null)
    errors.cash = "";
  if (placeMatchesResolved(placeInput.value)) errors.place = "";
});

const { data: result } = await useFetch<CalculateResponse>("/api/calculate", {
  method: "POST",
  body: DEFAULT_REQUEST,
  key: "hamburg-default-result",
});

const resultStale = computed(() =>
  result.value
    ? isStaleData(result.value.assumptions.sourceDate, new Date())
    : false,
);

const ctaLabel = computed(() => {
  if (inputsDirty.value)
    return `Update the result for ${resolvedPlace.value.name}`;
  if (!hasSubmitted.value && !isSample.value) return "See the result";
  return `See the result for ${resolvedPlace.value.name}`;
});
const placeholderCopy = computed(() => {
  if (isSample.value)
    return "Check the sample numbers, change any number, then press the button.";
  return currentRequest.value
    ? "Press the button to see your result."
    : "Enter your numbers above, then press the button.";
});

onMounted(() => {
  if (window.location.hash) {
    preloadResult();
    resultRevealed.value = true;
    hasSubmitted.value = true;
    lastSubmitted.value = { ...DEFAULT_REQUEST };
  }
  const saved = readSavedInputs();
  if (!saved) return;
  placeInput.value = saved.place;
  budgetInput.value = saved.budget;
  cashInput.value = saved.cash;
  void submit(false);
});

function readSavedInputs(): {
  place: string;
  budget: string;
  cash: string;
} | null {
  try {
    const raw = localStorage.getItem("culdei-inputs");
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.place !== "string" ||
      typeof record.budget !== "string" ||
      typeof record.cash !== "string" ||
      record.place.length > 80 ||
      parseMoneyInput(record.budget) === null ||
      parseMoneyInput(record.cash) === null
    ) {
      return null;
    }
    return {
      place: record.place,
      budget: record.budget,
      cash: record.cash,
    };
  } catch {
    return null;
  }
}

function saveInputs(): void {
  try {
    localStorage.setItem(
      "culdei-inputs",
      JSON.stringify({
        place: placeInput.value,
        budget: budgetInput.value,
        cash: cashInput.value,
      }),
    );
  } catch {
    statusOverride.value = "This browser could not save your numbers.";
  }
}

function clearSaved(): void {
  try {
    localStorage.removeItem("culdei-inputs");
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}

function placeMatchesResolved(input: string): boolean {
  const place = input.trim().toLowerCase();
  const resolved = resolvedPlace.value;
  return (
    place === `${resolved.name}, ${resolved.state}`.toLowerCase() ||
    place === resolved.name.toLowerCase() ||
    (resolved.id === "hamburg-nj" && place === "07419")
  );
}

async function resolvePlaceInput(): Promise<boolean> {
  if (placeMatchesResolved(placeInput.value)) return true;
  try {
    const response = await $fetch<{
      places: { id: string; name: string; state: string; zip: string }[];
    }>("/api/places", { query: { q: placeInput.value.trim() } });
    const input = placeInput.value.trim().toLowerCase();
    const exact = response.places.filter(
      (place) =>
        input === `${place.name}, ${place.state}`.toLowerCase() ||
        input === place.name.toLowerCase() ||
        (place.zip !== "" && input === place.zip),
    );
    if (exact.length === 1) {
      resolvedPlace.value = {
        id: exact[0]!.id,
        name: exact[0]!.name,
        state: exact[0]!.state,
      };
      return true;
    }
  } catch {
    // Resolution failure is a validation error below, not a crash.
  }
  return false;
}

function validate(): CalculateRequest | null {
  const placeId = placeMatchesResolved(placeInput.value)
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

  errors.place = placeId
    ? ""
    : "Enter a covered city and state, like Phoenix, AZ.";
  errors.budget =
    monthlyBudgetCents === null
      ? "Enter a monthly budget."
      : monthlyBudgetCents >= 10_000
        ? ""
        : "Enter at least $100 per month.";
  errors.cash = cashCents !== null ? "" : "Enter cash available.";

  if (
    !placeId ||
    monthlyBudgetCents === null ||
    cashCents === null ||
    rateBps === null ||
    (utilitiesInput.value.trim() && utilitiesCents === null) ||
    errors.budget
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
  };
}

async function submit(scrollToResult = true): Promise<void> {
  if (pending.value) return;
  await resolvePlaceInput();
  const request = validate();
  if (!request) {
    const firstError = errors.place
      ? "place"
      : errors.budget
        ? "budget"
        : "cash";
    document.getElementById(firstError)?.focus();
    return;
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
}): void {
  rateInput.value = values.rate;
  utilitiesInput.value = values.utilities;
  hoaInput.value = values.hoa;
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
          v-if="result"
          class="sample-preview"
          :aria-label="
            previewPaused
              ? previewEmptyCopy.eyebrow
              : hasSubmitted
                ? 'Your preview'
                : result.dataMode === 'real'
                  ? 'Preview'
                  : 'Sample preview'
          "
        >
          <div v-if="previewPaused" class="preview-empty">
            <p class="sample-preview-eyebrow preview-empty-eyebrow">
              <PhHouse :size="20" aria-hidden="true" />
              {{ previewEmptyCopy.eyebrow }}
            </p>
            <p class="preview-empty-title">{{ previewEmptyCopy.title }}</p>
            <p class="preview-empty-body">{{ previewEmptyCopy.body }}</p>
          </div>
          <template v-else>
            <p class="sample-preview-eyebrow">
              {{
                hasSubmitted
                  ? "Your preview"
                  : result.dataMode === "real"
                    ? "Preview"
                    : "Sample preview"
              }}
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
                <dt>Cash needed</dt>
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
                      : "Nearby places included"
                  }}</span>
                </dd>
              </div>
            </dl>
          </template>
          <p v-if="!previewPaused">
            {{
              hasSubmitted
                ? "Matches your result below."
                : "Full result opens when you press the button."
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
        <p class="tool-sub">
          {{
            result?.dataMode === "real"
              ? "45 places with real Census and FHFA data in this preview."
              : "Hamburg, NJ sample in this preview."
          }}
        </p>

        <MoneyField
          id="place"
          v-model="placeInput"
          label="Place"
          :description="
            result?.dataMode === 'real'
              ? 'City and state, like Phoenix, AZ'
              : 'Hamburg, NJ or 07419'
          "
          inputmode="text"
          autocomplete="off"
          :error="errors.place"
        />

        <div class="money-row">
          <MoneyField
            id="budget"
            v-model="budgetInput"
            label="Monthly budget"
            description="Total housing cost"
            autocomplete="off"
            prefix="$"
            :error="errors.budget"
          />
          <MoneyField
            id="cash"
            v-model="cashInput"
            label="Cash available"
            description="For down payment and closing"
            autocomplete="off"
            prefix="$"
            :error="errors.cash"
          />
        </div>

        <p class="privacy-note">
          Not stored or logged. Saved only in this browser.
          <a href="/privacy">Privacy</a>
        </p>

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
    >
      <template #assumptions>
        <AssumptionDrawer
          :rate="rateInput"
          :utilities="utilitiesInput"
          :hoa="hoaInput"
          @done="applyAssumptions"
        />
      </template>
    </VerdictResult>
    <section v-else-if="result" class="result-placeholder">
      <p class="step-eyebrow">2 · Your result</p>
      <h2>Your full result will appear here.</h2>
      <p>{{ placeholderCopy }}</p>
    </section>
    <ResultState
      v-else
      kind="error"
      title="We could not load place data"
      message="Your entries are still here. Try again."
      action-label="Try again"
      @action="submit()"
    />
  </PageShell>
</template>
