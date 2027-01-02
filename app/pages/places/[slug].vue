<script setup lang="ts">
import { PhArrowRight, PhCopy } from "~/components/icons";
import { DEFAULT_REQUEST, type CalculateResponse } from "#shared/contracts";
import { freshnessLabel } from "#shared/freshness";
import {
  OUTBOUND_LINK_REL,
  renderableListingLinks,
} from "#shared/trust-contracts";
import { formatMoney, parseMoneyInput } from "~/composables/format";
import {
  budgetError as validateBudget,
  cashError as validateCash,
} from "~/composables/homepageTool";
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
const freshness = computed(() =>
  result.value
    ? freshnessLabel(result.value.freshness, result.value.dataMode, {
        sourceLabel: result.value.assumptions.sourceLabel,
        sourceDate: result.value.assumptions.sourceDate,
      })
    : null,
);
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
// Server order is the settled order: same-radius lowest first,
// farther tier append-only under its own heading, never re-sorted.
const nearbyRows = computed(() => result.value?.nearby ?? []);
const fartherRows = computed(() => result.value?.farther ?? []);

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
watch([budgetInput, cashInput], () => {
  if (!validateBudget(budgetInput.value)) budgetError.value = "";
  if (!validateCash(cashInput.value)) cashError.value = "";
});

async function checkFit(): Promise<void> {
  const monthlyBudgetCents = parseMoneyInput(budgetInput.value);
  const cashCents = parseMoneyInput(cashInput.value);
  budgetError.value = validateBudget(budgetInput.value);
  cashError.value = validateCash(cashInput.value);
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
    const heading = document.getElementById("place-answer-heading");
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    heading?.scrollIntoView({
      behavior: reduced ? "instant" : "smooth",
      block: "nearest",
    });
    heading?.focus({ preventScroll: true });
  } catch {
    answerError.value = "We could not check that. Try again.";
  } finally {
    checking.value = false;
  }
}

const saveStatus = ref("");
function saveForBreakdown(): void {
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
    saveStatus.value =
      "Saving did not work in this browser. Enter the numbers again on the home page.";
  }
}

async function copyShareText(): Promise<void> {
  if (!result.value) return;
  const text = placeShareText({
    name: place.name,
    state: place.state,
    slug: place.slug,
    monthlyLabel: formatMoney(result.value.owningMonthlyCents),
    minimumCashLabel: formatMoney(result.value.minimumCashCents),
    dataMode: result.value.dataMode,
    sourceDate: result.value.assumptions.sourceDate,
    freshness: freshness.value,
  });
  try {
    await navigator.clipboard.writeText(text);
    shareStatus.value =
      "Place summary copied. It has no budget or cash amounts.";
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
          <li><a href="/">Check a place</a></li>
          <li><a href="/places">Places</a></li>
          <li aria-current="page">{{ place.name }}, {{ place.state }}</li>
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
          Example cost:
          <strong>{{ formatMoney(result.owningMonthlyCents) }} a month</strong>
          before utilities. Minimum cash to buy:
          <strong>{{ formatMoney(result.minimumCashCents) }}</strong>.
        </p>
        <p class="place-scenario">
          Example uses {{ formatMoney(result.cashCents) }} cash and a
          {{ formatMoney(result.downPaymentCents) }} down payment on the modeled
          median home value of {{ formatMoney(result.priceCents) }}, at
          {{ (result.assumptions.rateBps / 100).toFixed(2) }}% for
          {{ result.assumptions.termMonths / 12 }} years, with no HOA. Cash
          above the minimum goes to the down payment.
        </p>
        <p v-if="freshness" class="place-source">
          {{ freshness }}. Modeled estimate, not a listing.
        </p>
        <p class="content-cta">
          <a class="primary-link" href="#place-check">
            Check your fit in {{ place.name }}
          </a>
        </p>

        <Callout v-if="stale" variant="warning" role="note">
          <p>
            <strong>Update pending.</strong> Using data from
            {{ result.assumptions.sourceDate }}.
          </p>
        </Callout>

        <div class="stat-grid">
          <section class="stat-card" aria-labelledby="stat-price">
            <h2 id="stat-price" class="stat-label">
              {{
                result.dataMode === "real"
                  ? "Modeled median home value"
                  : "Sample modeled price"
              }}
            </h2>
            <p class="stat-value">
              {{ formatMoney(result.place.modeledPriceCents) }}
            </p>
            <p class="stat-desc">
              Median value of owner-occupied homes, all sizes and types. Not a
              listing or median sale price. Homes that sell can cost more.
              <template v-if="result.place.qualityLabel.startsWith('Wider')">
                {{ result.place.qualityLabel }}
              </template>
              <template
                v-if="
                  result.place.priceRangeLowCents !== null &&
                  result.place.priceRangeHighCents !== null
                "
              >
                Survey range for the median estimate
                {{ formatMoney(result.place.priceRangeLowCents) }} to
                {{ formatMoney(result.place.priceRangeHighCents) }}, not a range
                of sale prices.
              </template>
            </p>
          </section>
          <section class="stat-card" aria-labelledby="stat-monthly">
            <h2 id="stat-monthly" class="stat-label">Example monthly cost</h2>
            <p class="stat-value">
              {{ formatMoney(result.owningMonthlyCents) }}
            </p>
            <p class="stat-desc">
              With {{ formatMoney(result.cashCents) }} cash. Before utilities
              and HOA.
            </p>
          </section>
          <section class="stat-card" aria-labelledby="stat-cash">
            <h2 id="stat-cash" class="stat-label">Minimum cash to buy</h2>
            <p class="stat-value">
              {{ formatMoney(result.minimumCashCents) }}
            </p>
            <p class="stat-desc">
              Down payment + closing costs + moving and setup + reserve to keep.
            </p>
          </section>
        </div>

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
              placeholder="Example: 3,500"
              prefix="$"
              :error="budgetError"
              :hint="budgetHint"
            />
            <MoneyField
              id="place-cash"
              v-model="cashInput"
              label="Cash available"
              description="For down payment and closing"
              placeholder="Example: 50,000"
              prefix="$"
              :error="cashError"
              :hint="cashHint"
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
              <p class="place-scenario">
                Modeled median price {{ formatMoney(answer.priceCents) }} ·
                {{ (answer.assumptions.rateBps / 100).toFixed(2) }}% · before
                utilities and HOA.
              </p>
              <p>
                <a
                  class="method-link"
                  href="/#verdict"
                  @click="saveForBreakdown"
                >
                  See the full breakdown for {{ place.name }}
                  <PhArrowRight :size="20" aria-hidden="true" />
                </a>
                <span class="place-scenario"> Uses the numbers above.</span>
              </p>
              <p v-if="saveStatus" role="status">{{ saveStatus }}</p>
            </template>
            <p v-else class="place-answer-empty">
              {{
                budgetError || cashError
                  ? "Enter both numbers. Your answer will appear here."
                  : "Your answer will appear here."
              }}
            </p>
          </div>
        </form>

        <div class="place-share-block">
          <p class="place-scenario">
            Example cost only. No budget or cash amounts.
          </p>
          <p class="content-cta place-share">
            <button type="button" class="ghost-button" @click="copyShareText">
              <PhCopy :size="24" aria-hidden="true" />
              Copy place summary
            </button>
          </p>
          <p class="share-status" aria-live="polite">{{ shareStatus }}</p>
        </div>

        <section class="content-section" aria-labelledby="place-notes">
          <h2 id="place-notes">About this estimate</h2>
          <p v-if="place.intro">{{ place.intro }}</p>
          <p v-for="note in place.notes" :key="note">{{ note }}</p>
          <p>
            In this example, property tax is {{ taxShare }}% of monthly cost.
          </p>
          <p v-if="!isIndexable(place)" class="place-gate-note">
            <strong>Not in search results.</strong> {{ place.gateReason }}
          </p>
          <p
            v-for="line in result.attribution"
            :key="line"
            class="place-attribution"
          >
            {{ line }}
          </p>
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
            Same example. {{ place.name }} first for comparison. Other places
            cost at least {{ formatMoney(result.nearbyMinSavingCents) }} less a
            month, within {{ result.nearbyRadiusMiles }} straight-line miles,
            lowest monthly cost first.
          </p>
          <p v-if="nearbyRows.length === 0">
            No place within {{ result.nearbyRadiusMiles }} straight-line miles
            costs at least {{ formatMoney(result.nearbyMinSavingCents) }} less a
            month in this example.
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
                    <span class="nearby-distance">
                      {{ nearby.distanceMiles }} straight-line mi from
                      {{ place.name }}
                    </span>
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
                      Save {{ formatMoney(-nearby.monthlyDeltaCents) }}/month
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
          <template v-if="fartherRows.length > 0">
            <h3>Farther places that cost less</h3>
            <p>
              Beyond {{ result.nearbyRadiusMiles }} and within
              {{ result.fartherRadiusMiles }} straight-line miles, at least
              {{ formatMoney(result.nearbyMinSavingCents) }} less a month,
              lowest monthly cost first.
            </p>
            <ul class="farther-list">
              <li v-for="farther in fartherRows" :key="farther.place.id">
                <span>
                  {{ farther.place.name }}, {{ farther.place.state }}
                  <span class="nearby-distance">
                    {{ farther.distanceMiles }} straight-line mi from
                    {{ place.name }}
                  </span>
                </span>
                <span>
                  {{ formatMoney(farther.monthlyOwningCents) }} a month, save
                  {{ formatMoney(-farther.monthlyDeltaCents) }}
                </span>
              </li>
            </ul>
          </template>
        </section>

        <p v-if="listingLink" class="share-note place-outbound">
          Culdei does not list homes.
          <a :href="listingLink.url" target="_blank" :rel="OUTBOUND_LINK_REL"
            >Browse homes on Homes.com<span class="sr-only">
              (opens in new tab)</span
            ></a
          >. Culdei earns nothing from this link and has no partnership with
          Homes.com.
        </p>
      </template>
    </div>
  </PageShell>
</template>
