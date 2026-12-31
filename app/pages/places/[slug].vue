<script setup lang="ts">
import {
  PhArrowRight,
  PhCalendarBlank,
  PhCopy,
  PhInfo,
  PhLockSimple,
  PhReceipt,
  PhWarningCircle,
} from "@phosphor-icons/vue";
import { DEFAULT_REQUEST, type CalculateResponse } from "#shared/contracts";
import { formatMoney, parseMoneyInput } from "~/composables/format";
import { usePageSeo } from "~/composables/usePageSeo";
import {
  findGatedPlace,
  isIndexable,
  isStaleData,
  placeSeo,
  placeShareText,
} from "~/data/site";

const route = useRoute();
const slug = typeof route.params.slug === "string" ? route.params.slug : "";
const foundPlace = findGatedPlace(slug);

if (!foundPlace) {
  throw createError({
    statusCode: 404,
    statusMessage: "We do not recognize that place",
    fatal: true,
  });
}

const place = foundPlace;
usePageSeo(placeSeo(place));

const {
  data: result,
  pending,
  error,
  refresh,
} = await useFetch<CalculateResponse>("/api/calculate", {
  method: "POST",
  body: { ...DEFAULT_REQUEST, placeId: place.placeId },
  key: `place-${place.slug}`,
});

const shareStatus = ref("");
const stale = computed(() =>
  result.value
    ? isStaleData(result.value.assumptions.sourceDate, new Date())
    : false,
);
const taxShare = computed(() =>
  result.value
    ? Math.round(
        (result.value.breakdown.taxCents / result.value.owningMonthlyCents) *
          100,
      )
    : 0,
);
const nearbyRows = computed(() =>
  result.value
    ? [...result.value.nearby].sort(
        (a, b) => a.monthlyOwningCents - b.monthlyOwningCents,
      )
    : [],
);

/*
 * Embedded check: two numbers, answered on this page. Prefill from the same
 * sample request behind the headline and nearby figures, so submitting the
 * form unchanged repeats the headline monthly cost.
 */
const budgetInput = ref(
  (DEFAULT_REQUEST.monthlyBudgetCents / 100).toLocaleString("en-US"),
);
const cashInput = ref(
  (DEFAULT_REQUEST.cashCents / 100).toLocaleString("en-US"),
);
const budgetError = ref("");
const cashError = ref("");
const checking = ref(false);
const answer = ref<CalculateResponse | null>(null);
const answerError = ref("");
const lastChecked = ref("");
const currentCheck = computed(() => `${budgetInput.value}|${cashInput.value}`);
const answerDirty = computed(() =>
  Boolean(
    answer.value &&
    lastChecked.value &&
    currentCheck.value !== lastChecked.value,
  ),
);

async function checkFit(): Promise<void> {
  const monthlyBudgetCents = parseMoneyInput(budgetInput.value);
  const cashCents = parseMoneyInput(cashInput.value);
  budgetError.value =
    monthlyBudgetCents !== null && monthlyBudgetCents >= 10_000
      ? ""
      : "Enter at least $100 a month.";
  cashError.value = cashCents !== null ? "" : "Enter cash available.";
  if (budgetError.value || cashError.value) {
    document
      .getElementById(budgetError.value ? "place-budget" : "place-cash")
      ?.focus();
    return;
  }
  if (checking.value) return;
  checking.value = true;
  answerError.value = "";
  try {
    answer.value = await $fetch<CalculateResponse>("/api/calculate", {
      method: "POST",
      body: {
        ...DEFAULT_REQUEST,
        placeId: place.placeId,
        monthlyBudgetCents: monthlyBudgetCents as number,
        cashCents: cashCents as number,
      },
    });
    lastChecked.value = currentCheck.value;
    await nextTick();
    document
      .getElementById("place-answer-heading")
      ?.focus({ preventScroll: true });
    try {
      localStorage.setItem(
        "culdei-inputs",
        JSON.stringify({
          place: `${place.name}, ${place.state}`,
          budget: budgetInput.value,
          cash: cashInput.value,
        }),
      );
    } catch {
      // Saving is a convenience; the answer above still stands.
    }
  } catch {
    answerError.value = "We could not check that. Try again.";
  } finally {
    checking.value = false;
  }
}

async function copyShareText(): Promise<void> {
  if (!result.value) return;
  const text = placeShareText({
    name: place.name,
    state: place.state,
    monthlyLabel: formatMoney(result.value.owningMonthlyCents),
    sourceDate: result.value.assumptions.sourceDate,
  });
  try {
    await navigator.clipboard.writeText(text);
    shareStatus.value = "Share text copied. It has no budget or cash amounts.";
  } catch {
    shareStatus.value = "Copy did not work in this browser.";
  }
}
</script>

<template>
  <PageShell>
    <div class="place-page">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Check Hamburg</a></li>
          <li>{{ place.stateName }}</li>
          <li aria-current="page">{{ place.name }}</li>
        </ol>
      </nav>

      <h1 class="content-title">
        Can I afford {{ place.name }}, {{ place.state }}?
      </h1>

      <ResultState
        v-if="pending"
        kind="loading"
        :title="`Checking ${place.name} against the sample`"
        message="Loading the modeled estimate for this place."
      />
      <ResultState
        v-else-if="error || !result"
        kind="error"
        title="We could not load place data"
        message="Check your connection, then try again."
        action-label="Try again"
        @action="refresh()"
      />

      <template v-else>
        <p class="lede place-lede">
          A typical home here costs about
          <strong>{{ formatMoney(result.owningMonthlyCents) }} a month</strong>
          to own before utilities, with about
          <strong>{{ formatMoney(result.minimumCashCents) }}</strong>
          cash needed before you move in. Enter your budget and cash below to
          see your own answer.
        </p>
        <p class="content-cta">
          <a class="primary-link" href="#place-check">Check your fit</a>
        </p>

        <div v-if="!isIndexable(place)" class="sample-banner" role="note">
          <PhInfo :size="20" aria-hidden="true" />
          <p><strong>Sample place.</strong> {{ place.gateReason }}</p>
        </div>
        <div v-if="stale" class="sample-banner" role="note">
          <PhWarningCircle :size="20" aria-hidden="true" />
          <p>
            <strong>Update pending.</strong> This answer uses the last good data
            release from {{ result.assumptions.sourceDate }}. A newer release is
            being checked, so treat the figures as a guide until the date
            updates.
          </p>
        </div>

        <div class="stat-grid">
          <section class="stat-card" aria-labelledby="stat-price">
            <h2 id="stat-price" class="stat-label">Typical price</h2>
            <p class="stat-value">
              {{ formatMoney(result.place.modeledPriceCents) }}
            </p>
            <p class="stat-desc">{{ result.place.qualityLabel }}</p>
          </section>
          <section class="stat-card" aria-labelledby="stat-monthly">
            <h2 id="stat-monthly" class="stat-label">Monthly owning cost</h2>
            <p class="stat-value">
              {{ formatMoney(result.owningMonthlyCents) }}
            </p>
            <p class="stat-desc">Loan, tax, insurance, and upkeep.</p>
          </section>
          <section class="stat-card" aria-labelledby="stat-cash">
            <h2 id="stat-cash" class="stat-label">Cash needed</h2>
            <p class="stat-value">
              {{ formatMoney(result.minimumCashCents) }}
            </p>
            <p class="stat-desc">Down payment and closing costs.</p>
          </section>
        </div>

        <ul class="source-chips" aria-label="Sources">
          <li class="chip-sand" :title="result.assumptions.sourceLabel">
            <PhReceipt :size="16" aria-hidden="true" />
            <span>Source: ACS, FHFA</span>
          </li>
          <li class="chip-sand">
            <PhCalendarBlank :size="16" aria-hidden="true" />
            <span>Sample data, {{ result.assumptions.sourceDate }}</span>
          </li>
          <li v-if="!isIndexable(place)" class="chip-clay">
            <PhWarningCircle :size="16" aria-hidden="true" />
            <span>Income margin of error: high</span>
          </li>
        </ul>

        <section class="content-section" aria-labelledby="place-notes">
          <h2 id="place-notes">About this estimate</h2>
          <p v-for="note in place.notes" :key="note">{{ note }}</p>
          <p>
            Property tax is about {{ taxShare }}% of the monthly cost in this
            sample.
          </p>
          <p>
            <a class="method-link" href="/methodology">
              How these numbers are made
              <PhArrowRight :size="20" aria-hidden="true" />
            </a>
          </p>
        </section>

        <section class="content-section" aria-labelledby="nearby-table">
          <h2 id="nearby-table">Nearby places by monthly cost</h2>
          <p>
            Ordered by estimated monthly cost, lowest first. Nearby means lower
            cost in this sample. It never labels a place better or worse.
          </p>
          <div class="nearby-table-card">
            <table class="data-table nearby-table">
              <caption class="sr-only">
                Sample monthly owning cost for
                {{
                  place.name
                }}
                and nearby places
              </caption>
              <thead>
                <tr>
                  <th scope="col">Place</th>
                  <th scope="col" class="num-cell">Monthly cost</th>
                  <th scope="col" class="num-cell">Versus {{ place.name }}</th>
                </tr>
              </thead>
              <tbody>
                <tr class="is-here">
                  <th scope="row">{{ place.name }}, {{ place.state }}</th>
                  <td class="num-cell">
                    {{ formatMoney(result.owningMonthlyCents) }}
                  </td>
                  <td class="num-cell delta-base">This place</td>
                </tr>
                <tr v-for="nearby in nearbyRows" :key="nearby.place.id">
                  <th scope="row">
                    {{ nearby.place.name }}, {{ nearby.place.state }}
                  </th>
                  <td class="num-cell">
                    {{ formatMoney(nearby.monthlyOwningCents) }}
                  </td>
                  <td
                    class="num-cell"
                    :class="
                      nearby.monthlyDeltaCents < 0 ? 'delta-save' : 'delta-base'
                    "
                  >
                    <template v-if="nearby.monthlyDeltaCents < 0">
                      Save {{ formatMoney(-nearby.monthlyDeltaCents) }}
                    </template>
                    <template v-else-if="nearby.monthlyDeltaCents > 0">
                      {{ formatMoney(nearby.monthlyDeltaCents) }} more
                    </template>
                    <template v-else>Same</template>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <form
          id="place-check"
          class="tool-card place-check"
          novalidate
          aria-labelledby="place-next"
          @submit.prevent="checkFit"
        >
          <p class="step-eyebrow">Next step</p>
          <h2 id="place-next" class="tool-title">Check your fit</h2>
          <p class="tool-sub">
            Prefilled with the sample above. Change either number to see your
            own answer.
          </p>
          <div class="money-row">
            <MoneyField
              id="place-budget"
              v-model="budgetInput"
              label="Monthly budget"
              description="The most you want to pay each month"
              prefix="$"
              :error="budgetError"
            />
            <MoneyField
              id="place-cash"
              v-model="cashInput"
              label="Cash available"
              description="For the down payment and closing costs"
              prefix="$"
              :error="cashError"
            />
          </div>
          <p class="privacy-box">
            <PhLockSimple :size="20" aria-hidden="true" />
            <span>
              Your budget and cash are sent to calculate and are not stored or
              logged on the server. They never appear in share text.
            </span>
          </p>
          <button
            class="primary-button"
            type="submit"
            :aria-disabled="checking"
            :aria-busy="checking"
          >
            <span v-if="checking" class="cta-spinner" aria-hidden="true" />
            <span>{{
              checking
                ? "Checking your fit"
                : answerDirty
                  ? "Update my answer"
                  : "See my answer"
            }}</span>
          </button>
          <div class="place-answer" aria-live="polite">
            <h3 id="place-answer-heading" tabindex="-1">Your answer</h3>
            <p v-if="answerDirty" class="stale-banner">
              <strong>Your numbers changed.</strong> This answer is from your
              previous numbers.
            </p>
            <template v-if="answer">
              <p>
                <strong>{{ answer.verdictLabel }}.</strong>
                Typical cost is
                <strong
                  >{{ formatMoney(answer.owningMonthlyCents) }} a month</strong
                >
                against your
                <strong
                  >{{ formatMoney(answer.monthlyBudgetCents) }} budget</strong
                >.
                <template v-if="answer.cashGapCents > 0">
                  Cash needed is
                  <strong>{{ formatMoney(answer.minimumCashCents) }}</strong>,
                  which is
                  <strong>{{ formatMoney(answer.cashGapCents) }} more</strong>
                  than your cash.
                </template>
                <template v-else>
                  Your cash covers the
                  <strong>{{ formatMoney(answer.minimumCashCents) }}</strong>
                  needed before you move in.
                </template>
              </p>
              <p>
                <a class="method-link" href="/#verdict">
                  See the full breakdown
                  <PhArrowRight :size="20" aria-hidden="true" />
                </a>
              </p>
            </template>
            <p v-else-if="answerError" class="place-answer-error">
              {{ answerError }}
            </p>
            <p v-else class="place-answer-empty">
              Your answer will appear here. Then see the full breakdown or
              change either number.
            </p>
          </div>
          <p class="content-cta place-share">
            <button type="button" class="ghost-button" @click="copyShareText">
              <PhCopy :size="24" aria-hidden="true" />
              Copy share text
            </button>
          </p>
          <p class="share-status" aria-live="polite">{{ shareStatus }}</p>
        </form>

        <p class="share-note place-outbound">
          Culdei does not list homes.
          <a href="https://www.homes.com/" target="_blank" rel="noopener"
            >See current listings on Homes.com</a
          >. Culdei earns nothing from this link.
        </p>
      </template>
    </div>
  </PageShell>
</template>
