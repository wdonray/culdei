<script setup lang="ts">
import {
  PhBookmarkSimple,
  PhBuildings,
  PhCar,
  PhCopy,
  PhReceipt,
  PhShieldCheck,
} from "@phosphor-icons/vue";
import type { CalculateResponse } from "#shared/contracts";
import { formatMoney } from "~/composables/format";
import {
  CASH_LABELS,
  MONTHLY_LABELS,
  cashBand,
  cashComposition,
  monthlyBand,
  verdictHeadline,
  type CashBand,
  type MonthlyBand,
} from "~/composables/verdict";

const props = withDefaults(
  defineProps<{
    result: CalculateResponse;
    updated?: boolean;
    submitted?: boolean;
    dirty?: boolean;
  }>(),
  { updated: false, submitted: false, dirty: false },
);
const emit = defineEmits<{ save: []; clear: [] }>();

const includeUtilities = ref(false);
const breakdownView = ref<"chart" | "table">("chart");
const cashView = ref<"chart" | "table">("chart");
const shareStatus = ref("");
const showAllNearby = ref(false);
const verdictHeading = ref<HTMLElement | null>(null);
const stickyVisible = ref(false);

function updateStickyVisibility(): void {
  if (!verdictHeading.value) return;
  stickyVisible.value = verdictHeading.value.getBoundingClientRect().top < 0;
}

let stickyFrame = 0;
function scheduleStickyUpdate(): void {
  if (stickyFrame) return;
  stickyFrame = window.requestAnimationFrame(() => {
    stickyFrame = 0;
    updateStickyVisibility();
  });
}

onMounted(() => {
  // The mobile summary appears only once the verdict heading has been
  // reached, and hides again when the reader scrolls back above it, so it
  // never covers the form on load. A scroll check (not only an
  // IntersectionObserver) keeps it correct on anchor jumps that skip
  // straight past the heading without intersecting it.
  updateStickyVisibility();
  window.addEventListener("scroll", scheduleStickyUpdate, {
    passive: true,
  });
  window.addEventListener("resize", scheduleStickyUpdate);
});

onBeforeUnmount(() => {
  window.removeEventListener("scroll", scheduleStickyUpdate);
  window.removeEventListener("resize", scheduleStickyUpdate);
  if (stickyFrame) window.cancelAnimationFrame(stickyFrame);
});

const monthly = computed<MonthlyBand>(() =>
  monthlyBand(props.result.owningMonthlyCents, props.result.monthlyBudgetCents),
);
const cash = computed<CashBand>(() =>
  cashBand(props.result.cashCents, props.result.minimumCashCents),
);
const headline = computed(() => verdictHeadline(monthly.value, cash.value));

const percentOver = computed(() => {
  const ratio =
    props.result.owningMonthlyCents / props.result.monthlyBudgetCents - 1;
  return `${Math.abs(ratio * 100).toFixed(1)}% ${ratio >= 0 ? "over" : "under"}`;
});

interface Axis {
  id: string;
  title: string;
  value: string;
  bands: { id: string; label: string; tone: string }[];
  activeIndex: number;
  marker: string;
}

const axes = computed<Axis[]>(() => [
  {
    id: "monthly",
    title: "Monthly fit",
    value: `${formatMoney(props.result.owningMonthlyCents)} / ${formatMoney(props.result.monthlyBudgetCents)} budget · ${percentOver.value}`,
    bands: [
      { id: "comfortable", label: MONTHLY_LABELS.comfortable, tone: "teal" },
      { id: "stretch", label: MONTHLY_LABELS.stretch, tone: "clay" },
      {
        id: "out-of-reach",
        label: MONTHLY_LABELS["out-of-reach"],
        tone: "sand",
      },
    ],
    activeIndex: ["comfortable", "stretch", "out-of-reach"].indexOf(
      monthly.value,
    ),
    marker: formatMoney(props.result.owningMonthlyCents),
  },
  {
    id: "cash",
    title: "Cash readiness",
    value: `${formatMoney(props.result.cashCents)} / ${formatMoney(props.result.minimumCashCents)} needed`,
    bands: [
      { id: "ready", label: CASH_LABELS.ready, tone: "teal" },
      { id: "close", label: CASH_LABELS.close, tone: "clay" },
      { id: "a-ways-off", label: CASH_LABELS["a-ways-off"], tone: "sand" },
    ],
    activeIndex: ["ready", "close", "a-ways-off"].indexOf(cash.value),
    marker:
      props.result.cashGapCents > 0
        ? `${formatMoney(props.result.cashGapCents)} gap`
        : "Cash covers it",
  },
]);

interface BreakdownRow {
  name: string;
  cents: number;
  note: string;
  tone: "teal" | "clay";
}

const lenderRows = computed<BreakdownRow[]>(() => {
  const b = props.result.breakdown;
  const rows: BreakdownRow[] = [
    {
      name: "Principal and interest",
      cents: b.principalAndInterestCents,
      note: `Based on a modeled home price of about ${formatMoney(props.result.place.modeledPriceCents)} and the rate in assumptions`,
      tone: "teal",
    },
    {
      name: "Property taxes",
      cents: b.taxCents,
      note: "Property taxes can be a major part of the monthly cost in New Jersey. Check the actual tax bill before you decide.",
      tone: "teal",
    },
    {
      name: "Homeowners insurance",
      cents: b.insuranceCents,
      note: "Estimate for the area. This is not an insurance quote",
      tone: "teal",
    },
  ];
  if (b.pmiCents > 0) {
    rows.push({
      name: "Mortgage insurance (PMI)",
      cents: b.pmiCents,
      note: "Applies while the down payment is under 20%",
      tone: "teal",
    });
  }
  return rows;
});

const otherRows = computed<BreakdownRow[]>(() => {
  const rows: BreakdownRow[] = [
    {
      name: "Maintenance and repairs reserve",
      cents: props.result.breakdown.maintenanceCents,
      note: "About 1.5% of the home value each year, shown monthly",
      tone: "clay",
    },
  ];
  if (props.result.breakdown.hoaCents !== null) {
    rows.push({
      name: "Homeowners association (HOA) fees",
      cents: props.result.breakdown.hoaCents,
      note: "Amount you entered in assumptions.",
      tone: "clay",
    });
  }
  return rows;
});

const otherTotal = computed(() =>
  otherRows.value.reduce((sum, row) => sum + row.cents, 0),
);
const barMax = computed(() =>
  Math.max(
    ...lenderRows.value.map((r) => r.cents),
    ...otherRows.value.map((r) => r.cents),
    1,
  ),
);
function barWidth(cents: number): string {
  return `${Math.max(2, Math.round((cents / barMax.value) * 100))}%`;
}

const totalCents = computed(() =>
  includeUtilities.value
    ? props.result.owningWithUtilitiesCents
    : props.result.owningMonthlyCents,
);

const cashChart = computed(() => cashComposition(props.result));
function cashPercent(percent: number): string {
  return `${Math.round(percent)}%`;
}

const cheaperNearby = computed(() =>
  props.result.nearby.filter((n) => n.monthlyDeltaCents < 0),
);

const taxShare = computed(() =>
  Math.round(
    (props.result.breakdown.taxCents / props.result.owningMonthlyCents) * 100,
  ),
);

async function copySummary(): Promise<void> {
  const r = props.result;
  const text = [
    `${r.place.name}, ${r.place.state}: ${MONTHLY_LABELS[monthly.value]} monthly, ${CASH_LABELS[cash.value]} on cash.`,
    `Typical total cost: ${formatMoney(r.owningMonthlyCents)} a month before utilities.`,
    `Sample data. Modeled estimate, ${r.assumptions.sourceDate}. ${r.assumptions.sourceLabel}.`,
    "Education only, not financial advice or loan approval.",
  ].join("\n");
  try {
    await navigator.clipboard.writeText(text);
    shareStatus.value = "Summary copied. It has no budget or cash amounts.";
  } catch {
    shareStatus.value = "Copy did not work in this browser.";
  }
}

function openDetail(id: string): void {
  const detail = document.getElementById(id);
  if (detail instanceof HTMLDetailsElement) detail.open = true;
}
function focusTarget(id: string): void {
  requestAnimationFrame(() => {
    document.getElementById(id)?.focus({ preventScroll: true });
  });
}
function goToDetail(id: string, headingId: string): void {
  openDetail(id);
  focusTarget(headingId);
}
function save(): void {
  emit("save");
  shareStatus.value = "Saved on this device.";
}
function clearSaved(): void {
  emit("clear");
  shareStatus.value = "Saved numbers cleared from this device.";
}
</script>

<template>
  <section
    id="verdict"
    class="verdict"
    :class="{ 'is-updated': updated }"
    aria-labelledby="verdict-heading"
  >
    <p class="step-eyebrow result-eyebrow">
      <span>
        {{
          dirty
            ? "2 · Previous result"
            : submitted
              ? "2 · Your result"
              : "2 · Sample result"
        }}
      </span>
      <span class="result-ready-dot" aria-hidden="true"></span>
    </p>
    <p class="place-line">
      {{ result.place.name }}, {{ result.place.state }} ·
      {{ result.place.zip }} ·
      <span class="nowrap">
        Sample data · {{ result.assumptions.sourceDate }}
      </span>
    </p>
    <h2
      id="verdict-heading"
      ref="verdictHeading"
      class="verdict-headline"
      tabindex="-1"
    >
      {{ headline.before
      }}<span :class="`tone-${headline.tone}`">{{ headline.accent }}</span
      >{{ headline.after }}
    </h2>
    <p class="say">
      Owning a typical home here costs about
      <strong>{{ formatMoney(result.owningMonthlyCents) }} per month</strong>
      in total before utilities. That is
      <strong v-if="result.monthlyDeltaCents > 0">
        {{ formatMoney(result.monthlyDeltaCents) }} over
      </strong>
      <strong v-else-if="result.monthlyDeltaCents < 0">
        {{ formatMoney(-result.monthlyDeltaCents) }} under
      </strong>
      <strong v-else>right at</strong>
      your <strong>{{ formatMoney(result.monthlyBudgetCents) }}</strong>
      budget.
      <template v-if="result.cashGapCents > 0">
        Cash needed before you move in is
        <strong>{{ formatMoney(result.minimumCashCents) }}</strong>, so the gap
        is <strong>{{ formatMoney(result.cashGapCents) }}</strong>.
      </template>
      <template v-else>
        Your cash covers the
        <strong>{{ formatMoney(result.minimumCashCents) }}</strong>
        needed before you move in.
      </template>
    </p>

    <p v-if="dirty" class="stale-banner" role="status">
      <strong>Your numbers changed.</strong> This is your previous result.
      <a href="#check-place" @click="focusTarget('place')">Update it above</a>
      to see the new answer.
    </p>
    <p class="next-step">
      <strong>Next:</strong> read the monthly cost, then cash needed. Change
      your numbers any time to update this answer.
    </p>
    <nav class="result-nav" aria-label="Result details">
      <a
        class="is-primary"
        href="#breakdown"
        @click="focusTarget('breakdown-heading')"
        >Monthly cost</a
      >
      <a href="#cash-needed" @click="focusTarget('cash-heading')"
        >Cash needed</a
      >
      <a href="#places" @click="goToDetail('places', 'nearby-heading')"
        >Nearby places</a
      >
      <a href="#sources" @click="goToDetail('sources', 'move-heading')"
        >Move context</a
      >
      <a class="is-escape" href="#check-place" @click="focusTarget('place')"
        >Change numbers</a
      >
    </nav>

    <div v-for="axis in axes" :key="axis.id" class="axis">
      <div class="axis-head">
        <h3>{{ axis.title }}</h3>
        <span class="axis-value">{{ axis.value }}</span>
      </div>
      <div
        class="bands"
        role="img"
        :aria-label="`${axis.title}: ${axis.bands[axis.activeIndex]?.label}. ${axis.value}`"
      >
        <span
          v-for="(band, index) in axis.bands"
          :key="band.id"
          class="band"
          :class="[
            `band-${band.tone}`,
            { 'is-active': index === axis.activeIndex },
          ]"
        >
          {{ band.label }}
        </span>
      </div>
      <div class="band-marker" aria-hidden="true">
        <span
          v-for="(band, index) in axis.bands"
          :key="band.id"
          class="marker-cell"
        >
          <span v-if="index === axis.activeIndex" class="marker">
            <span class="marker-tick" />
            {{ axis.marker }}
          </span>
        </span>
      </div>
    </div>

    <p class="source-line">
      Sources: ACS, FHFA · Sample data, {{ result.assumptions.sourceDate }} ·
      {{ result.place.qualityLabel }}
    </p>

    <div class="verdict-grid">
      <div class="verdict-main">
        <section
          id="breakdown"
          class="card"
          aria-labelledby="breakdown-heading"
        >
          <h3 id="breakdown-heading" class="card-title" tabindex="-1">
            Monthly cost breakdown
          </h3>
          <p class="card-sub">
            A lender payment is only part of the cost of owning a home. Culdei
            labels each part.
          </p>
          <div
            class="segmented view-toggle"
            role="group"
            aria-label="Breakdown view"
          >
            <button
              type="button"
              :aria-pressed="breakdownView === 'chart'"
              :class="{ 'is-active': breakdownView === 'chart' }"
              @click="breakdownView = 'chart'"
            >
              Chart
            </button>
            <button
              type="button"
              :aria-pressed="breakdownView === 'table'"
              :class="{ 'is-active': breakdownView === 'table' }"
              @click="breakdownView = 'table'"
            >
              Table
            </button>
          </div>
          <div v-if="breakdownView === 'table'" class="table-wrap">
            <table class="data-table">
              <caption class="sr-only">
                Monthly cost breakdown amounts
              </caption>
              <thead>
                <tr>
                  <th scope="col">Part</th>
                  <th scope="col">Per month</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in [...lenderRows, ...otherRows]"
                  :key="row.name"
                >
                  <th scope="row">{{ row.name }}</th>
                  <td>{{ formatMoney(row.cents) }}</td>
                </tr>
                <tr>
                  <th scope="row">Total monthly cost</th>
                  <td>{{ formatMoney(result.owningMonthlyCents) }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="breakdownView === 'chart'" class="breakdown-group">
            <div class="group-head">
              <h4>Paid through the lender</h4>
              <span>{{ formatMoney(result.lenderMonthlyCents) }}</span>
            </div>
            <div
              v-for="row in lenderRows"
              :key="row.name"
              class="breakdown-row"
            >
              <div class="row-line">
                <span class="row-name">{{ row.name }}</span>
                <span class="row-amount">{{ formatMoney(row.cents) }}</span>
              </div>
              <p class="row-note">{{ row.note }}</p>
              <div class="bar" aria-hidden="true">
                <span
                  class="bar-fill"
                  :class="`fill-${row.tone}`"
                  :style="{ width: barWidth(row.cents) }"
                />
              </div>
            </div>
          </div>

          <div v-if="breakdownView === 'chart'" class="breakdown-group">
            <div class="group-head">
              <h4>Other costs of owning</h4>
              <span>{{ formatMoney(otherTotal) }}</span>
            </div>
            <div v-for="row in otherRows" :key="row.name" class="breakdown-row">
              <div class="row-line">
                <span class="row-name">{{ row.name }}</span>
                <span class="row-amount">{{ formatMoney(row.cents) }}</span>
              </div>
              <p class="row-note">{{ row.note }}</p>
              <div class="bar" aria-hidden="true">
                <span
                  class="bar-fill"
                  :class="`fill-${row.tone}`"
                  :style="{ width: barWidth(row.cents) }"
                />
              </div>
            </div>
          </div>

          <p
            v-if="result.breakdown.hoaCents === null"
            class="row-note hoa-note"
          >
            Add HOA fees if this home has them. They are not in the total below.
          </p>

          <div class="total-bar">
            <span>Total monthly cost</span>
            <span>{{ formatMoney(totalCents) }} a month</span>
          </div>

          <div class="utilities-row">
            <div class="row-line">
              <span class="row-name">Utilities · estimate</span>
              <span class="row-amount">
                {{ formatMoney(result.utilitiesCents) }}
              </span>
            </div>
            <p class="row-note">
              Heating, water, and other household utilities. Not counted in the
              total above unless you include it. Change it in Change
              assumptions.
            </p>
            <label class="utilities-toggle">
              <input v-model="includeUtilities" type="checkbox" />
              Include utilities in the total
            </label>
          </div>
        </section>

        <slot name="assumptions" />

        <div class="share-save">
          <div class="share-buttons">
            <button type="button" class="ghost-button" @click="copySummary">
              <PhCopy :size="24" aria-hidden="true" />
              Copy summary
            </button>
            <button type="button" class="ghost-button" @click="save">
              <PhBookmarkSimple :size="24" aria-hidden="true" />
              Save on this device
            </button>
          </div>
          <p class="share-note">
            Copy creates text only, with no budget or cash amounts. Saving keeps
            your numbers on this device. On a shared device, clear them when you
            are done.
            <button type="button" class="text-button" @click="clearSaved">
              Clear saved numbers
            </button>
          </p>
          <p class="share-status" aria-live="polite">{{ shareStatus }}</p>
        </div>
      </div>

      <div class="verdict-side">
        <section id="cash-needed" class="card" aria-labelledby="cash-heading">
          <h3 id="cash-heading" class="card-title" tabindex="-1">
            Cash needed before you move in
          </h3>
          <p class="card-sub">
            See the parts of the total, what you have, and what is left or
            missing.
          </p>
          <div
            class="segmented view-toggle"
            role="group"
            aria-label="Cash view"
          >
            <button
              type="button"
              :aria-pressed="cashView === 'chart'"
              :class="{ 'is-active': cashView === 'chart' }"
              @click="cashView = 'chart'"
            >
              Chart
            </button>
            <button
              type="button"
              :aria-pressed="cashView === 'table'"
              :class="{ 'is-active': cashView === 'table' }"
              @click="cashView = 'table'"
            >
              Table
            </button>
          </div>
          <div v-if="cashView === 'table'" class="table-wrap">
            <table class="data-table">
              <caption class="sr-only">
                Cash needed amounts and shares of the total
              </caption>
              <thead>
                <tr>
                  <th scope="col">Part</th>
                  <th scope="col">Share</th>
                  <th scope="col">Amount</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in cashChart.parts" :key="row.label">
                  <th scope="row">{{ row.label }}</th>
                  <td>{{ cashPercent(row.percentOfTotal) }}</td>
                  <td>{{ formatMoney(row.cents) }}</td>
                </tr>
                <tr>
                  <th scope="row">Total needed</th>
                  <td>100%</td>
                  <td>{{ formatMoney(result.minimumCashCents) }}</td>
                </tr>
                <tr>
                  <th scope="row">You have</th>
                  <td aria-label="Not part of the total" />
                  <td>{{ formatMoney(result.cashCents) }}</td>
                </tr>
                <tr v-if="result.cashGapCents > 0">
                  <th scope="row">Gap</th>
                  <td aria-label="Not part of the total" />
                  <td>{{ formatMoney(result.cashGapCents) }}</td>
                </tr>
                <tr v-else>
                  <th scope="row">To spare</th>
                  <td aria-label="Not part of the total" />
                  <td>{{ formatMoney(cashChart.spareCents) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <figure v-if="cashView === 'chart'" class="cash-chart">
            <figcaption class="sr-only">
              One stacked bar shows the parts of the
              {{ formatMoney(result.minimumCashCents) }} total needed. A second
              bar on the same scale shows the
              {{ formatMoney(result.cashCents) }} you have.
              <template v-if="result.cashGapCents > 0">
                The gap is {{ formatMoney(result.cashGapCents) }}.
              </template>
              <template v-else>
                You have {{ formatMoney(cashChart.spareCents) }} to spare.
              </template>
            </figcaption>
            <div class="cash-bar-head">
              <span>Total needed</span>
              <strong>{{ formatMoney(result.minimumCashCents) }}</strong>
            </div>
            <div class="cash-stacked-track" aria-hidden="true">
              <div class="cash-stacked-bar" data-cash-stacked>
                <span
                  v-for="row in cashChart.parts"
                  :key="row.label"
                  class="cash-segment"
                  :class="`segment-${row.tone}`"
                  :data-cash-segment="row.label"
                  :style="{ width: `${row.widthPercent}%` }"
                />
                <span
                  v-if="cashChart.spareCents > 0"
                  class="cash-segment cash-spare-segment"
                  data-cash-spare
                  :style="{ width: `${cashChart.spareWidthPercent}%` }"
                />
                <span
                  v-if="result.cashGapCents > 0"
                  class="cash-gap-overlay"
                  data-cash-gap
                  :style="{
                    left: `${cashChart.cashWidthPercent}%`,
                    width: `${cashChart.gapWidthPercent}%`,
                  }"
                />
              </div>
              <span
                class="cash-needed-marker"
                data-cash-marker
                :style="{ left: `${cashChart.markerPercent}%` }"
              />
              <span
                class="cash-marker-label"
                :style="{ left: `${cashChart.markerPercent}%` }"
              >
                {{ result.cashGapCents > 0 ? "You have" : "Needed" }}
              </span>
            </div>
            <p class="cash-scale-note" aria-hidden="true">
              <span>$0</span>
              <span v-if="result.cashGapCents > 0">
                {{ formatMoney(result.minimumCashCents) }} needed
              </span>
              <span v-else> {{ formatMoney(result.cashCents) }} you have </span>
            </p>
            <ul class="cash-legend">
              <li v-for="row in cashChart.parts" :key="row.label">
                <span
                  class="cash-swatch"
                  :class="`segment-${row.tone}`"
                  aria-hidden="true"
                />
                <span class="cash-legend-label">{{ row.label }}</span>
                <span class="cash-legend-percent">
                  {{ cashPercent(row.percentOfTotal) }}
                </span>
                <strong>{{ formatMoney(row.cents) }}</strong>
              </li>
              <li class="cash-legend-total">
                <span aria-hidden="true" />
                <span class="cash-legend-label">Total needed</span>
                <span class="cash-legend-percent">100%</span>
                <strong>{{ formatMoney(result.minimumCashCents) }}</strong>
              </li>
              <li>
                <span aria-hidden="true" />
                <span class="cash-legend-label">You have</span>
                <span class="cash-legend-percent" aria-hidden="true" />
                <strong>{{ formatMoney(result.cashCents) }}</strong>
              </li>
              <li class="cash-legend-result">
                <span
                  class="cash-swatch"
                  :class="
                    result.cashGapCents > 0
                      ? 'cash-gap-swatch'
                      : 'cash-spare-segment'
                  "
                  aria-hidden="true"
                />
                <span class="cash-legend-label">
                  {{ result.cashGapCents > 0 ? "Gap" : "To spare" }}
                </span>
                <span class="cash-legend-percent" aria-hidden="true" />
                <strong>
                  {{
                    formatMoney(
                      result.cashGapCents > 0
                        ? result.cashGapCents
                        : cashChart.spareCents,
                    )
                  }}
                </strong>
              </li>
            </ul>
            <p class="cash-compare-note">Percents are shares of cash needed.</p>
          </figure>
          <p
            class="cash-callout"
            :class="{ 'is-covered': result.cashGapCents === 0 }"
          >
            <template v-if="result.cashGapCents > 0">
              You need
              <strong>{{ formatMoney(result.cashGapCents) }} more</strong>
              to reach the estimated
              {{ formatMoney(result.minimumCashCents) }} total.
            </template>
            <template v-else>
              Your cash covers the estimated
              <strong>{{ formatMoney(result.minimumCashCents) }}</strong>
              total, with
              <strong>
                {{ formatMoney(cashChart.spareCents) }}
              </strong>
              to spare.
            </template>
          </p>
          <ul class="source-chips" aria-label="Cash sources">
            <li>Closing costs · sample</li>
            <li>Reserve: 3 months</li>
          </ul>
        </section>

        <details id="places" class="detail-disclosure">
          <summary>
            <span>Nearby places that cost less</span>
            <small>{{ cheaperNearby.length }} sample places</small>
          </summary>
          <section class="card" aria-labelledby="nearby-heading">
            <h3 id="nearby-heading" class="card-title" tabindex="-1">
              Sample nearby totals
            </h3>
            <p class="card-sub">
              These nearby places cost less with the same budget. Ordered by
              estimated monthly cost, lowest first. You decide which tradeoffs
              matter.
            </p>
            <ul v-if="cheaperNearby.length" class="nearby-list">
              <li
                v-for="nearby in showAllNearby
                  ? cheaperNearby
                  : cheaperNearby.slice(0, 3)"
                :key="nearby.place.id"
                class="nearby-card"
              >
                <div class="row-line">
                  <span class="town">
                    {{ nearby.place.name }}, {{ nearby.place.state }}
                  </span>
                  <span class="nearby-cost">
                    {{ formatMoney(nearby.monthlyOwningCents) }}
                    <small>Sample total</small>
                  </span>
                </div>
                <p class="nearby-delta">
                  {{ formatMoney(-nearby.monthlyDeltaCents) }} less a month
                </p>
                <p class="nearby-meta">
                  {{ nearby.distanceMiles }} miles away.
                  <template
                    v-if="
                      nearby.monthlyOwningCents <= result.monthlyBudgetCents
                    "
                  >
                    Within your budget in this sample.
                  </template>
                  <template v-else>
                    Still over your budget in this sample.
                  </template>
                </p>
              </li>
            </ul>
            <button
              v-if="cheaperNearby.length > 3"
              type="button"
              class="ghost-button nearby-more"
              :aria-expanded="showAllNearby"
              @click="showAllNearby = !showAllNearby"
            >
              {{
                showAllNearby
                  ? "Show fewer places"
                  : `Show ${cheaperNearby.length - 3} more places`
              }}
            </button>
            <p v-else-if="!cheaperNearby.length" class="card-sub">
              No nearby sample place costs less with these numbers.
            </p>
            <p class="share-note">
              Culdei does not list homes.
              <a href="https://www.homes.com/" target="_blank" rel="noopener"
                >See current listings on Homes.com</a
              >. Culdei earns nothing from this link.
            </p>
          </section>
        </details>

        <details id="sources" class="detail-disclosure">
          <summary>
            <span>Move context</span>
            <small>Official sources</small>
          </summary>
          <section class="card" aria-labelledby="move-heading">
            <h3 id="move-heading" class="card-title" tabindex="-1">
              Official context sources
            </h3>
            <p class="card-sub">
              Facts about living there, with sources. Culdei does not grade
              places, and context never changes the verdict or the order above.
            </p>
            <ul class="move-list">
              <li>
                <PhReceipt :size="24" aria-hidden="true" />
                <div>
                  <h4>Property taxes</h4>
                  <p>
                    Property tax is about {{ taxShare }}% of the monthly cost in
                    this sample.
                    <a
                      href="https://www.nj.gov/treasury/taxation/"
                      target="_blank"
                      rel="noopener"
                    >
                      Official New Jersey tax information
                    </a>
                  </p>
                </div>
              </li>
              <li>
                <PhCar :size="24" aria-hidden="true" />
                <div>
                  <h4>Commute</h4>
                  <p>
                    Check driving and transit times from official schedules.
                    <a
                      href="https://www.njtransit.com"
                      target="_blank"
                      rel="noopener"
                    >
                      NJ Transit schedules
                    </a>
                  </p>
                </div>
              </li>
              <li>
                <PhShieldCheck :size="24" aria-hidden="true" />
                <div>
                  <h4>Reported crime data</h4>
                  <p>
                    Culdei links to official reported-crime data. It does not
                    score or rank places by safety.
                    <a
                      href="https://cde.ucr.cjis.gov"
                      target="_blank"
                      rel="noopener"
                    >
                      FBI Crime Data Explorer
                    </a>
                  </p>
                </div>
              </li>
              <li>
                <PhBuildings :size="24" aria-hidden="true" />
                <div>
                  <h4>Housing stock</h4>
                  <p>
                    Census data describes the typical home age and size, so the
                    estimate has a clear basis.
                    <a
                      href="https://www.census.gov/programs-surveys/acs"
                      target="_blank"
                      rel="noopener"
                    >
                      American Community Survey
                    </a>
                  </p>
                </div>
              </li>
            </ul>
            <p class="share-note">
              Rate {{ (result.assumptions.rateBps / 100).toFixed(2) }}% over
              {{ result.assumptions.termMonths / 12 }} years is an editable
              estimate, not a quote. This is education, not financial advice or
              loan approval.
            </p>
          </section>
        </details>
      </div>
    </div>

    <div
      class="sticky-summary"
      :class="{ 'is-visible': stickyVisible }"
      data-testid="sticky-summary"
    >
      <span class="sticky-copy">
        <strong>{{ formatMoney(result.owningMonthlyCents) }} per month</strong>
        <small>Total cost · sample data</small>
      </span>
      <a href="#breakdown">See breakdown</a>
    </div>
  </section>
</template>
