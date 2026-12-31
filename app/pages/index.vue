<script setup lang="ts">
import {
  PhArrowDown,
  PhChartBar,
  PhCheckCircle,
  PhHouseLine,
  PhLockSimple,
  PhWarningCircle,
} from "@phosphor-icons/vue";
import {
  DEFAULT_REQUEST,
  type CalculateRequest,
  type CalculateResponse,
} from "#shared/contracts";
import { parseMoneyInput, parseRateInput } from "~/composables/format";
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
const status = ref(
  "These are sample numbers. Change any number to see your cost.",
);
const pending = ref(false);
const resultUpdated = ref(false);
const lastSubmitted = ref("");
const hasSubmitted = ref(false);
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
    status.value = "Your numbers changed. See the updated result.";
  } else if (status.value.startsWith("Your numbers changed")) {
    status.value = hasSubmitted.value
      ? "Result ready below. Your numbers are saved on this device only."
      : "These are sample numbers. Change any number to see your cost.";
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
    status.value =
      "Result ready below. Your numbers are saved on this device only.";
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
        <p class="lede">
          Preview with Hamburg, NJ. See what owning there costs each month and
          the cash needed to move in.
        </p>
        <ul class="trust-chips">
          <li>
            <PhLockSimple :size="16" aria-hidden="true" />
            Saved on device
          </li>
          <li>
            <PhHouseLine :size="16" aria-hidden="true" />
            No home listings
          </li>
          <li>
            <PhChartBar :size="16" aria-hidden="true" />
            No place scores
          </li>
          <li>
            <PhCheckCircle :size="16" aria-hidden="true" />
            Free to use
          </li>
        </ul>
      </div>

      <form
        id="check-place"
        class="tool-card"
        novalidate
        @submit.prevent="submit()"
      >
        <p class="step-eyebrow">1 · Check a place</p>
        <h2 class="tool-title">Start with your numbers</h2>
        <p class="tool-sub">
          Hamburg is the only place in this preview. More places are coming.
        </p>

        <MoneyField
          id="place"
          v-model="placeInput"
          label="Sample place"
          description="Hamburg, NJ or 07419 in this preview"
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

        <p class="privacy-box">
          <PhLockSimple :size="24" aria-hidden="true" />
          <span>
            Your numbers stay saved on this device. We send them to our server
            to calculate, and do not store or log them there.
          </span>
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

    <div v-if="result && resultStale" class="sample-banner" role="note">
      <PhWarningCircle :size="20" aria-hidden="true" />
      <p>
        <strong>Update pending.</strong> This answer uses the last good data
        release from {{ result.assumptions.sourceDate }}. A newer release is
        being checked, so treat the figures as a guide until the date updates.
      </p>
    </div>
    <VerdictResult
      v-if="result"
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
    <ResultState
      v-else
      kind="error"
      title="We could not load place data"
      message="Your entries are still here. Check your connection, then try again."
      action-label="Try again"
      @action="submit()"
    />
  </PageShell>
</template>
