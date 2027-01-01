<script setup lang="ts">
import { PhArrowDown, PhChartBar, PhCheckCircle } from "@phosphor-icons/vue";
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
import { buildSeo, isStaleData } from "~/data/site";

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
const budgetInput = ref(
  (DEFAULT_REQUEST.monthlyBudgetCents / 100).toLocaleString("en-US"),
);
const cashInput = ref(
  (DEFAULT_REQUEST.cashCents / 100).toLocaleString("en-US"),
);
const rateInput = ref("7.21");
const utilitiesInput = ref("285");
const hoaInput = ref("");
const errors = reactive({ place: "", budget: "", cash: "" });
const placeSuccess = ref("");
const status = ref("Sample numbers. Change any number.");
const pending = ref(false);
const resultUpdated = ref(false);
const lastSubmitted = ref("");
const hasSubmitted = ref(false);
const resultRevealed = ref(false);
const currentInputs = computed(() =>
  [
    placeInput.value,
    budgetInput.value,
    cashInput.value,
    rateInput.value,
    utilitiesInput.value,
    hoaInput.value,
  ].join("|"),
);
const inputsDirty = computed(
  () =>
    Boolean(lastSubmitted.value) && currentInputs.value !== lastSubmitted.value,
);
watch(currentInputs, () => {
  if (pending.value) return;
  if (inputsDirty.value) {
    resultUpdated.value = false;
    status.value = "Your numbers changed. Update the result.";
  } else if (status.value.startsWith("Your numbers changed")) {
    status.value = hasSubmitted.value
      ? "Result ready below."
      : "Sample numbers. Change any number.";
  }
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

const supportedPlace = computed(() =>
  ["hamburg, nj", "hamburg", "07419"].includes(
    placeInput.value.trim().toLowerCase(),
  ),
);
const ctaLabel = computed(() => {
  if (!supportedPlace.value) return "See the Hamburg sample";
  return inputsDirty.value
    ? "Update the result for Hamburg"
    : "See the result for Hamburg";
});

onMounted(() => {
  if (window.location.hash) resultRevealed.value = true;
  const saved = readSavedInputs();
  if (!saved) {
    lastSubmitted.value = currentInputs.value;
    return;
  }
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
    status.value = "This browser could not save your numbers.";
  }
}

function clearSaved(): void {
  try {
    localStorage.removeItem("culdei-inputs");
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}

function validate(): CalculateRequest | null {
  const normalizedPlace = placeInput.value.trim().toLowerCase();
  const placeId =
    normalizedPlace === "hamburg, nj" ||
    normalizedPlace === "hamburg" ||
    normalizedPlace === "07419"
      ? "hamburg-nj"
      : "";
  const monthlyBudgetCents = parseMoneyInput(budgetInput.value);
  const cashCents = parseMoneyInput(cashInput.value);
  const rateBps = parseRateInput(rateInput.value);
  const utilitiesCents = parseMoneyInput(utilitiesInput.value);
  const hoaCents = hoaInput.value.trim()
    ? parseMoneyInput(hoaInput.value)
    : null;

  errors.place = placeId ? "" : "Enter Hamburg, NJ or 07419.";
  placeSuccess.value = placeId ? "Hamburg, NJ found." : "";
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
    utilitiesCents === null ||
    errors.budget
  ) {
    status.value = "Check the highlighted fields.";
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
  status.value = "Calculating your cost.";
  try {
    result.value = await $fetch<CalculateResponse>("/api/calculate", {
      method: "POST",
      body: request,
    });
    saveInputs();
    lastSubmitted.value = currentInputs.value;
    hasSubmitted.value = true;
    resultRevealed.value = true;
    status.value = "Result ready below.";
    resultUpdated.value = true;
    if (scrollToResult) {
      await nextTick();
      const heading = document.getElementById("verdict-heading");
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
    status.value = "We could not calculate your cost. Try again.";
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
        <p class="lede">Monthly cost and cash needed to own in Hamburg, NJ.</p>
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
        <aside v-if="result" class="sample-preview" aria-label="Sample preview">
          <p class="sample-preview-eyebrow">
            {{ hasSubmitted ? "Your preview" : "Sample preview" }}
          </p>
          <dl>
            <div>
              <dt>Monthly cost</dt>
              <dd>
                <strong>{{ formatMoney(result.owningMonthlyCents) }}/mo</strong>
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
              <dd><span>Lower-cost places included</span></dd>
            </div>
          </dl>
          <p>Full result opens when you press the button.</p>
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
        <p class="tool-sub">Hamburg, NJ only in this preview.</p>

        <MoneyField
          id="place"
          v-model="placeInput"
          label="Place"
          description="Hamburg, NJ or 07419"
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
      <p>Check the sample numbers, change any number, then press the button.</p>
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
