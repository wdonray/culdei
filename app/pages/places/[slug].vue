<script setup lang="ts">
import {
  PhArrowRight,
  PhCalendarBlank,
  PhCopy,
  PhReceipt,
  PhWarningCircle,
} from "@phosphor-icons/vue";
import { DEFAULT_REQUEST, type CalculateResponse } from "#shared/contracts";
import {
  OUTBOUND_LINK_REL,
  renderableListingLinks,
} from "#shared/trust-contracts";
import { formatMoney, parseMoneyInput } from "~/composables/format";
import { usePageSeo } from "~/composables/usePageSeo";
import {
  findGatedPlace,
  isIndexable,
  isStaleData,
  placeSeo,
  placeShareText,
} from "~/data/site";

// Zero-link fallback: renders nothing if no listing link is allowed.
const listingLink = renderableListingLinks()[0];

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
 * Embedded check: two numbers, answered on this page. Place is page
 * context; budget and cash start empty with placeholder examples
 * only (#187 empty start).
 */
const budgetInput = ref("");
const cashInput = ref("");
const budgetError = ref("");
const cashError = ref("");
const checking = ref(false);
const answer = ref<CalculateResponse | null>(null);
const answerError = ref("");
const lastChecked = ref("");
const currentCheck = computed(
  () =>
    `${parseMoneyInput(budgetInput.value) ?? ""}|${parseMoneyInput(cashInput.value) ?? ""}`,
);
const answerDirty = computed(() =>
  Boolean(
    answer.value &&
    lastChecked.value &&
    currentCheck.value !== lastChecked.value,
  ),
);
watch([budgetInput, cashInput], () => {
  const budget = parseMoneyInput(budgetInput.value);
  if (budget !== null && budget >= 10_000) budgetError.value = "";
  if (parseMoneyInput(cashInput.value) !== null) cashError.value = "";
});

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
        :title="`Checking ${place.name}`"
        message="Loading the estimate."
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
          Typical cost:
          <strong>{{ formatMoney(result.owningMonthlyCents) }} a month</strong>
          before utilities.
          <strong>{{ formatMoney(result.minimumCashCents) }}</strong>
          cash needed.
        </p>
        <p class="content-cta">
          <a class="primary-link" href="#place-check">Check your fit</a>
        </p>

        <Callout v-if="!isIndexable(place)" variant="info" role="note">
          <p><strong>Not in search results.</strong> {{ place.gateReason }}</p>
        </Callout>
        <Callout v-if="stale" variant="warning" role="note">
          <p>
            <strong>Update pending.</strong> Using data from
            {{ result.assumptions.sourceDate }}.
          </p>
        </Callout>

        <div class="stat-grid">
          <section class="stat-card" aria-labelledby="stat-price">
            <h2 id="stat-price" class="stat-label">Typical price</h2>
            <p class="stat-value">
              {{ formatMoney(result.place.modeledPriceCents) }}
            </p>
            <p class="stat-desc">
              {{ result.place.qualityLabel }}
              <template
                v-if="
                  result.place.priceRangeLowCents !== null &&
                  result.place.priceRangeHighCents !== null
                "
              >
                Range {{ formatMoney(result.place.priceRangeLowCents) }} to
                {{ formatMoney(result.place.priceRangeHighCents) }}.
              </template>
            </p>
          </section>
          <section class="stat-card" aria-labelledby="stat-monthly">
            <h2 id="stat-monthly" class="stat-label">Monthly owning cost</h2>
            <p class="stat-value">
              {{ formatMoney(result.owningMonthlyCents) }}
            </p>
            <p class="stat-desc">Before utilities.</p>
          </section>
          <section class="stat-card" aria-labelledby="stat-cash">
            <h2 id="stat-cash" class="stat-label">Cash needed</h2>
            <p class="stat-value">
              {{ formatMoney(result.minimumCashCents) }}
            </p>
            <p class="stat-desc">All cash before move-in.</p>
          </section>
        </div>

        <ul class="source-chips" aria-label="Sources">
          <li class="chip-sand" :title="result.assumptions.sourceLabel">
            <PhReceipt :size="16" aria-hidden="true" />
            <span>
              {{
                result.dataMode === "real"
                  ? "Source: ACS + FHFA"
                  : "Source: sample data"
              }}
            </span>
          </li>
          <li class="chip-sand">
            <PhCalendarBlank :size="16" aria-hidden="true" />
            <span>
              {{
                result.dataMode === "real"
                  ? "ACS 2020-2024, FHFA through 2025"
                  : `Sample data, ${result.assumptions.sourceDate}`
              }}
            </span>
          </li>
          <li v-if="!isIndexable(place)" class="chip-clay">
            <PhWarningCircle :size="16" aria-hidden="true" />
            <span>Income margin of error: high</span>
          </li>
        </ul>

        <section class="content-section" aria-labelledby="place-notes">
          <h2 id="place-notes">About this estimate</h2>
          <p v-for="note in place.notes" :key="note">{{ note }}</p>
          <p>Property tax is {{ taxShare }}% of monthly cost.</p>
          <p v-for="line in result.attribution" :key="line">{{ line }}</p>
          <p>
            <a class="method-link" href="/methodology">
              How Culdei calculates
              <PhArrowRight :size="20" aria-hidden="true" />
            </a>
          </p>
        </section>

        <section class="content-section" aria-labelledby="nearby-table">
          <h2 id="nearby-table">
            {{
              result.nearbyRadiusMiles >= 75
                ? "Places by monthly cost"
                : "Nearby places by monthly cost"
            }}
          </h2>
          <p>
            At least {{ formatMoney(result.nearbyMinSavingCents) }} less a
            month, within {{ result.nearbyRadiusMiles }} straight-line miles of
            {{ place.name }}, lowest monthly cost first.
          </p>
          <div class="nearby-table-card">
            <table class="data-table nearby-table">
              <caption class="sr-only">
                Monthly owning cost for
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
          <p class="tool-sub">Your numbers for {{ place.name }}.</p>
          <div class="money-row">
            <MoneyField
              id="place-budget"
              v-model="budgetInput"
              label="Monthly budget"
              description="Total housing cost"
              placeholder="3,500"
              prefix="$"
              :error="budgetError"
            />
            <MoneyField
              id="place-cash"
              v-model="cashInput"
              label="Cash available"
              description="For down payment and closing"
              placeholder="50,000"
              prefix="$"
              :error="cashError"
            />
          </div>
          <p class="privacy-note">
            Not stored or logged. Saved only in this browser.
            <a href="/privacy">Privacy</a>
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
          <div class="place-answer">
            <h3 id="place-answer-heading" tabindex="-1">
              {{ answerDirty ? "Previous answer" : "Your answer" }}
            </h3>
            <Callout v-if="answerError" variant="warning" role="alert">
              <p>{{ answerError }}</p>
            </Callout>
            <Callout v-if="answerDirty" variant="warning" role="status">
              <p><strong>Your numbers changed.</strong> Previous answer.</p>
            </Callout>
            <template v-if="answer">
              <p>
                <strong>{{ answer.verdictLabel }}.</strong>
                Cost is
                <strong
                  >{{ formatMoney(answer.owningMonthlyCents) }} a month</strong
                >
                against your
                <strong
                  >{{ formatMoney(answer.monthlyBudgetCents) }} budget</strong
                >.
                <template v-if="answer.cashGapCents > 0">
                  Cash needed:
                  <strong>{{ formatMoney(answer.minimumCashCents) }}</strong>,
                  which is
                  <strong>{{ formatMoney(answer.cashGapCents) }} more</strong>
                  than your cash.
                </template>
                <template v-else>
                  Cash covers
                  <strong>{{ formatMoney(answer.minimumCashCents) }}</strong>
                  needed.
                </template>
              </p>
              <p>
                <a class="method-link" href="/#verdict">
                  See the full breakdown
                  <PhArrowRight :size="20" aria-hidden="true" />
                </a>
              </p>
            </template>
            <p v-else class="place-answer-empty">
              {{
                budgetError || cashError
                  ? "Enter both numbers. Your answer will appear here."
                  : "Your answer will appear here."
              }}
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

        <p v-if="listingLink" class="share-note place-outbound">
          Culdei does not list homes.
          <a :href="listingLink.url" target="_blank" :rel="OUTBOUND_LINK_REL"
            >See current listings on Homes.com<span class="sr-only">
              (opens in new tab)</span
            ></a
          >. Culdei earns nothing from this link.
        </p>
      </template>
    </div>
  </PageShell>
</template>
