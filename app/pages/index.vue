<script setup lang="ts">
import { PhMapPin } from "@phosphor-icons/vue";
import {
  DEFAULT_REQUEST,
  type CalculateRequest,
  type CalculateResponse,
} from "#shared/contracts";
import { parseMoneyInput, parseRateInput } from "~/composables/format";
import {
  applyAppearance,
  isAppearance,
  type Appearance,
} from "~/composables/useAppearance";

const appearance = ref<Appearance>("automatic");
const placeInput = ref("Hamburg, NJ");
const budgetInput = ref("3,500");
const cashInput = ref("50,000");
const rateInput = ref("7.21");
const utilitiesInput = ref("285");
const hoaInput = ref("");
const errors = reactive({
  place: "",
  budget: "",
  cash: "",
  rate: "",
  utilities: "",
  hoa: "",
});
const status = ref("Sample numbers shown. Edit them to check your budget.");
const pending = ref(false);

const { data: result } = await useFetch<CalculateResponse>("/api/calculate", {
  method: "POST",
  body: DEFAULT_REQUEST,
  key: "hamburg-default-result",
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

  errors.place = placeId ? "" : "Try Hamburg, NJ or 07419 for this slice.";
  errors.budget =
    monthlyBudgetCents !== null && monthlyBudgetCents >= 10_000
      ? ""
      : "Enter at least $100 per month.";
  errors.cash = cashCents !== null ? "" : "Enter cash saved, like 50,000.";
  errors.rate =
    rateBps !== null && rateBps <= 2_000 ? "" : "Enter a rate up to 20%.";
  errors.utilities =
    utilitiesCents !== null ? "" : "Enter utilities, like 285.";
  errors.hoa =
    hoaInput.value.trim() === "" || hoaCents !== null
      ? ""
      : "Enter HOA dues or leave blank.";

  if (
    !placeId ||
    monthlyBudgetCents === null ||
    cashCents === null ||
    rateBps === null ||
    utilitiesCents === null ||
    errors.budget ||
    errors.rate ||
    errors.hoa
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
  status.value = "Checking the numbers.";
  try {
    result.value = await $fetch<CalculateResponse>("/api/calculate", {
      method: "POST",
      body: request,
    });
    localStorage.setItem(
      "culdei-inputs",
      JSON.stringify({
        place: placeInput.value,
        budget: budgetInput.value,
        cash: cashInput.value,
      }),
    );
    status.value = "Result updated. Budget and cash stay on this device.";
  } catch {
    status.value = "We could not update the result. Try again.";
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <div class="shell">
    <header class="site-header">
      <a class="brand" href="/" aria-label="Culdei home">
        <LogoMark />
        Culdei
      </a>
      <AppearanceSelect v-model="appearance" />
    </header>

    <main>
      <section class="hero">
        <h1>See if a place fits your monthly budget and cash.</h1>
        <p>
          Enter a place, what you can afford each month, and cash saved. Culdei
          shows the verdict, monthly breakdown, cash gap, and nearby places that
          cost less.
        </p>
      </section>

      <div class="tool-grid">
        <form class="card tool-form" novalidate @submit.prevent="submit">
          <h2>Check a place</h2>

          <div class="field">
            <label for="place">Place</label>
            <span id="place-description" class="field-description">
              ZIP or city and state
            </span>
            <div class="input-wrap">
              <PhMapPin :size="20" aria-hidden="true" />
              <input
                id="place"
                v-model="placeInput"
                aria-describedby="place-description place-message"
                :aria-invalid="errors.place ? 'true' : undefined"
                autocomplete="postal-code"
                list="place-options"
              />
              <datalist id="place-options">
                <option value="Hamburg, NJ" />
                <option value="07419" />
              </datalist>
            </div>
            <p id="place-message" class="field-message" aria-live="polite">
              {{ errors.place }}
            </p>
          </div>

          <MoneyField
            id="budget"
            v-model="budgetInput"
            label="Monthly budget"
            description="What owning can cost each month"
            :error="errors.budget"
          />
          <MoneyField
            id="cash"
            v-model="cashInput"
            label="Cash available"
            description="Down payment, closing, buffer, and reserve"
            :error="errors.cash"
          />

          <details>
            <summary>Assumptions you can edit</summary>
            <div class="field">
              <label for="rate">Mortgage rate estimate</label>
              <span id="rate-description" class="field-description">
                Editable estimate, not a quote
              </span>
              <div class="input-wrap">
                <input
                  id="rate"
                  v-model="rateInput"
                  aria-describedby="rate-description rate-message"
                  :aria-invalid="errors.rate ? 'true' : undefined"
                  inputmode="decimal"
                />
                <span aria-hidden="true">%</span>
              </div>
              <p id="rate-message" class="field-message" aria-live="polite">
                {{ errors.rate }}
              </p>
            </div>
            <MoneyField
              id="utilities"
              v-model="utilitiesInput"
              label="Utilities estimate"
              description="Monthly estimate you can change"
              :error="errors.utilities"
            />
            <MoneyField
              id="hoa"
              v-model="hoaInput"
              label="HOA dues"
              description="Leave blank if unknown or none"
              :error="errors.hoa"
            />
          </details>

          <button class="primary-button" type="submit" :disabled="pending">
            {{ pending ? "Checking" : "Check fit" }}
          </button>
          <p class="status-line" aria-live="polite">{{ status }}</p>
        </form>

        <VerdictResult v-if="result" :result="result" />
        <section v-else class="card result-region" aria-live="polite">
          <h2>Result unavailable</h2>
          <p class="lede">Try checking the numbers again.</p>
        </section>
      </div>
    </main>
  </div>
</template>
