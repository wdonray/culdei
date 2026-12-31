<script setup lang="ts">
import {
  PhChartBar,
  PhCheckCircle,
  PhHouseLine,
  PhLockSimple,
} from "@phosphor-icons/vue";
import {
  DEFAULT_REQUEST,
  type CalculateRequest,
  type CalculateResponse,
} from "#shared/contracts";
import { parseMoneyInput, parseRateInput } from "~/composables/format";
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo, isStaleData } from "~/data/site";
import {
  applyAppearance,
  isAppearance,
  type Appearance,
} from "~/composables/useAppearance";

usePageSeo(
  buildSeo({
    path: "/",
    title: "culdei | Can you actually afford to live there?",
    description:
      "See if a place fits your monthly budget and cash, before you tour.",
    indexable: true,
  }),
);

const appearance = ref<Appearance>("automatic");
const placeInput = ref("Hamburg, NJ");
const budgetInput = ref("3,500");
const cashInput = ref("50,000");
const rateInput = ref("7.21");
const utilitiesInput = ref("285");
const hoaInput = ref("");
const errors = reactive({ place: "", budget: "", cash: "" });
const placeSuccess = ref("");
const status = ref(
  "These are sample numbers. Change any number to see your cost.",
);
const pending = ref(false);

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
  const place = placeInput.value.trim().split(",")[0]?.trim();
  return place ? `See the result for ${place}` : "See the result";
});

watch(appearance, (value) => {
  applyAppearance(value);
  if (import.meta.client) localStorage.setItem("culdei-appearance", value);
});

onMounted(() => {
  const savedAppearance = localStorage.getItem("culdei-appearance");
  if (isAppearance(savedAppearance)) appearance.value = savedAppearance;
  const saved = readSavedInputs();
  if (!saved) return;
  placeInput.value = saved.place;
  budgetInput.value = saved.budget;
  cashInput.value = saved.cash;
  void submit();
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

async function submit(): Promise<void> {
  const request = validate();
  if (!request) return;
  pending.value = true;
  status.value = "Calculating your cost.";
  try {
    result.value = await $fetch<CalculateResponse>("/api/calculate", {
      method: "POST",
      body: request,
    });
    saveInputs();
    status.value =
      "Result updated. Your numbers are saved on this device only.";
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
  void submit();
}
</script>

<template>
  <div class="shell">
    <header class="site-header">
      <a class="brand" href="/" aria-label="culdei home">
        <LogoMark />
        <span class="wordmark">culdei</span>
      </a>
      <nav class="site-nav" aria-label="Site">
        <a href="/places/hamburg-nj">Places</a>
        <a href="/guides">Guides</a>
        <a href="/methodology">How it works</a>
      </nav>
    </header>

    <main id="main" tabindex="-1">
      <section class="hero">
        <div class="hero-copy">
          <h1>Can you <em>actually afford</em> to live there?</h1>
          <p class="lede">
            Choose a place. Enter your monthly budget and the cash you have.
            Culdei estimates the total cost to own a home there each month and
            the cash you need before you move in.
          </p>
          <ul class="trust-chips">
            <li>
              <PhLockSimple :size="16" aria-hidden="true" />
              Budget not stored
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
          <p class="source-note">
            Estimates use public data for the area. Each number shows its source
            and date.
          </p>
        </div>

        <form class="tool-card" novalidate @submit.prevent="submit">
          <h2 class="tool-title">Check a place</h2>
          <p class="tool-sub">Takes about 30 seconds.</p>

          <MoneyField
            id="place"
            v-model="placeInput"
            label="Place"
            description="ZIP code, or city and state"
            inputmode="text"
            autocomplete="postal-code"
            list="place-options"
            :error="errors.place"
            :success="placeSuccess"
          />
          <datalist id="place-options">
            <option value="Hamburg, NJ" />
            <option value="07419" />
          </datalist>

          <div class="money-row">
            <MoneyField
              id="budget"
              v-model="budgetInput"
              label="Monthly budget"
              description="Total housing cost"
              prefix="$"
              :error="errors.budget"
            />
            <MoneyField
              id="cash"
              v-model="cashInput"
              label="Cash available"
              description="Down payment and closing. $0 is OK"
              prefix="$"
              :error="errors.cash"
            />
          </div>

          <p class="privacy-box">
            <PhLockSimple :size="24" aria-hidden="true" />
            <span>
              Your budget and cash stay saved on this device. We send them to
              our server to calculate, and we do not store or log them there.
            </span>
          </p>

          <button class="primary-button" type="submit" :disabled="pending">
            {{ pending ? "Calculating your cost" : ctaLabel }}
          </button>
          <p class="status-line" aria-live="polite">{{ status }}</p>
        </form>
      </section>

      <p v-if="result && resultStale" class="sample-banner" role="note">
        This answer uses the last good data release from
        {{ result.assumptions.sourceDate }}. A newer release is being checked,
        so treat the figures as a guide until the date updates.
      </p>
      <VerdictResult
        v-if="result"
        :result="result"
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
        @action="submit"
      />
    </main>

    <footer class="site-footer">
      <div class="footer-copy">
        <p class="brand-line">kul-DAY. Can you afford to live there?</p>
        <p>
          Estimates only. This is not financial advice, a quote, or loan
          approval.
        </p>
        <nav class="footer-links" aria-label="Trust and legal">
          <a href="/methodology">Methodology</a>
          <a href="/corrections">Corrections</a>
          <a href="/how-we-make-money">How we make money</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/disclaimer">Disclaimer</a>
        </nav>
      </div>
      <AppearanceSegmented v-model="appearance" />
    </footer>
  </div>
</template>
