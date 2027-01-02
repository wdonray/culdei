<script setup lang="ts">
import {
  PhArrowRight,
  PhBookmarkSimple,
  PhBuildings,
  PhCar,
  PhCopy,
  PhReceipt,
  PhShieldCheck,
} from "~/components/icons";
import type { CalculateResponse, PriceTierId } from "#shared/contracts";
import { freshnessLabel } from "#shared/freshness";
import NearbyCard from "~/components/NearbyCard.vue";
import { formatMoney } from "~/composables/format";
import { track } from "~/composables/useAnalytics";
import {
  RESULT_SECTIONS,
  nextSection,
  sectionFromHash,
  type ResultSectionId,
} from "~/composables/resultTabs";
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
    comparePlaceIds?: string[];
  }>(),
  { updated: false, submitted: false, dirty: false, comparePlaceIds: () => [] },
);
const emit = defineEmits<{
  save: [];
  clear: [];
  tierChange: [tier: PriceTierId];
  addToCompare: [
    place: { id: string; name: string; state: string; zip: string },
  ];
}>();

function compareState(placeId: string): "available" | "in-compare" | "full" {
  if (props.comparePlaceIds.includes(placeId)) return "in-compare";
  return props.comparePlaceIds.length >= 3 ? "full" : "available";
}

const includeUtilities = ref(false);
const breakdownView = ref<"chart" | "table">("chart");
const cashView = ref<"chart" | "table">("chart");
const shareStatus = ref("");
const showAllNearby = ref(false);
const showFarther = ref(false);
const nearbyMoreButton = ref<HTMLButtonElement | null>(null);
const nearbyLessButton = ref<HTMLButtonElement | null>(null);
const verdictHeading = ref<HTMLElement | null>(null);

// Summary plus in-page tabs: both verdict axes stay visible above the tab
// bar, and one detail panel shows at a time so the reader always knows
// where to look. Panels stay in the DOM (hidden, never unmounted) for
// print, find-in-page, and crawling.
const activeTab = ref<ResultSectionId>("breakdown");
const tablist = ref<HTMLElement | null>(null);
const tabSentinel = ref<HTMLElement | null>(null);
const tabsStuck = ref(false);
let stuckObserver: IntersectionObserver | null = null;
const tabRefs = ref<(HTMLElement | null)[]>([]);

async function selectTab(
  id: ResultSectionId,
  options: {
    push?: boolean;
    focusTab?: boolean;
    scrollToTabs?: boolean;
    revealPanel?: boolean;
  } = {},
): Promise<void> {
  // Clicking the already-selected tab is a no-op, not a hidden
  // scroll gesture.
  if (options.revealPanel && id === activeTab.value) return;
  if (id !== activeTab.value) track("result_tab", { tab: id });
  const focusWasInPanel =
    document.activeElement instanceof HTMLElement &&
    document.activeElement.closest('[role="tabpanel"]') !== null;
  activeTab.value = id;
  if (options.focusTab || focusWasInPanel) {
    const index = RESULT_SECTIONS.findIndex((section) => section.id === id);
    // preventScroll: the explicit scroll below owns positioning, so
    // native focus-scroll never races or cancels it.
    requestAnimationFrame(() =>
      tabRefs.value[index]?.focus({ preventScroll: true }),
    );
  }
  if (!options.push && !options.scrollToTabs && !options.revealPanel) return;
  // Measure after the panel swap renders; the old panel height would
  // give a wrong target. Last click wins on rapid switching.
  await nextTick();
  if (activeTab.value !== id) return;
  if (options.push && window.location.hash !== `#${id}`) {
    // Writing a hash that matches a panel section id can make the
    // browser fragment-scroll to it once the panel unhides;
    // positioning is ours to own, so restore before deciding.
    const y = window.scrollY;
    window.history.pushState(null, "", `#${id}`);
    if (window.scrollY !== y) {
      window.scrollTo({ top: y, behavior: "instant" });
    }
  }
  if (!options.scrollToTabs && !options.revealPanel) return;
  const panel = document.getElementById(`panel-${id}`);
  const bar = tablist.value;
  if (!panel || !bar) return;
  const panelTop = panel.getBoundingClientRect().top;
  // Pointer tab clicks scroll only when the revealed panel top is out
  // of meaningful view: hidden above the sticky bar when deep in a
  // long panel, or barely showing when tabs sit near the viewport
  // bottom. At the result top the panel is already visible, so the
  // page stays put and summary context is preserved. Tiles and Next
  // buttons navigate from elsewhere, so they always scroll.
  if (
    options.revealPanel &&
    panelTop >= bar.offsetHeight &&
    panelTop <= window.innerHeight - 160
  ) {
    return;
  }
  // Computed target, not scrollIntoView on the sticky bar: a stuck
  // bar is already rendered at the viewport top, so scrollIntoView
  // can no-op and leave the reader mid-panel. The panel is not
  // sticky, so its rect is reliable stuck or not. Landing puts the
  // bar in its stuck position with the panel directly below.
  const target = panelTop + window.scrollY - bar.offsetHeight;
  if (Math.abs(window.scrollY - target) < 2) return;
  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  window.scrollTo({ top: target, behavior: reduceMotion ? "auto" : "smooth" });
}

async function onTabKeydown(
  event: KeyboardEvent,
  index: number,
): Promise<void> {
  let nextIndex: number | null = null;
  if (event.key === "ArrowRight") {
    nextIndex = (index + 1) % RESULT_SECTIONS.length;
  } else if (event.key === "ArrowLeft") {
    nextIndex = (index - 1 + RESULT_SECTIONS.length) % RESULT_SECTIONS.length;
  } else if (event.key === "Home") {
    nextIndex = 0;
  } else if (event.key === "End") {
    nextIndex = RESULT_SECTIONS.length - 1;
  }
  if (nextIndex === null) return;
  event.preventDefault();
  const section = RESULT_SECTIONS[nextIndex];
  if (!section) return;
  // Automatic activation: panels are local and cheap. Replace, not push,
  // so arrow browsing does not flood history; Back still restores tabs
  // chosen by click.
  const y = window.scrollY;
  await selectTab(section.id, { focusTab: true });
  window.history.replaceState(null, "", `#${section.id}`);
  if (window.scrollY !== y) {
    window.scrollTo({ top: y, behavior: "instant" });
  }
}

function onHashChange(): void {
  // Back to no hash restores the default Monthly panel.
  selectTab(sectionFromHash(window.location.hash) ?? "breakdown");
}

onMounted(() => {
  const id = sectionFromHash(window.location.hash);
  if (id) {
    activeTab.value = id;
    // Deep link lands instantly; a shared link must not animate down
    // the page on load, and focus is not stolen.
    void nextTick(() => {
      const panel = document.getElementById(`panel-${id}`);
      const bar = tablist.value;
      if (!panel || !bar) return;
      window.scrollTo({
        top:
          panel.getBoundingClientRect().top + window.scrollY - bar.offsetHeight,
        behavior: "instant",
      });
    });
  }
  // Stuck-state shadow only: no border under the tabs at rest, shadow
  // separation only while the bar floats over panel content.
  if (tabSentinel.value && tablist.value) {
    stuckObserver = new IntersectionObserver(
      ([entry]) => {
        tabsStuck.value = entry
          ? !entry.isIntersecting && entry.boundingClientRect.top < 0
          : false;
      },
      { threshold: 0 },
    );
    stuckObserver.observe(tabSentinel.value);
  }
  window.addEventListener("hashchange", onHashChange);
});

onBeforeUnmount(() => {
  window.removeEventListener("hashchange", onHashChange);
  stuckObserver?.disconnect();
});

const monthly = computed<MonthlyBand>(() =>
  monthlyBand(props.result.owningMonthlyCents, props.result.monthlyBudgetCents),
);
const cash = computed<CashBand>(() =>
  cashBand(props.result.cashCents, props.result.minimumCashCents),
);
const headline = computed(() => verdictHeadline(monthly.value, cash.value));
const freshness = computed(() =>
  freshnessLabel(props.result.freshness, props.result.dataMode, {
    sourceLabel: props.result.assumptions.sourceLabel,
    sourceDate: props.result.assumptions.sourceDate,
  }),
);
const placeLine = computed(() => {
  const place = props.result.place;
  const zip = place.zip ? ` · ${place.zip}` : "";
  const source = freshness.value ?? "Modeled estimate";
  const geography =
    place.geography === "county"
      ? " (county estimate)"
      : place.geography === "state"
        ? " (state estimate)"
        : "";
  return `${place.name}, ${place.state}${geography}${zip} · ${source}`;
});

const priceLine = computed(() => {
  const r = props.result;
  const range =
    r.place.priceRangeLowCents !== null && r.place.priceRangeHighCents !== null
      ? ` Survey range for the median estimate: ${formatMoney(r.place.priceRangeLowCents)} to ${formatMoney(r.place.priceRangeHighCents)}, not a range of sale prices.`
      : "";
  if (r.priceSource === "yours") {
    return `Your price: ${formatMoney(r.priceCents)}. For comparison, modeled median value of owner-occupied homes, all sizes and types: ${formatMoney(r.place.modeledPriceCents)}. Not a listing or median sale price.${range}`;
  }
  if (r.dataMode === "real" && (r.priceTier ?? "typical") !== "typical") {
    const name = r.priceTier === "lower" ? "Lower-priced" : "Higher-priced";
    const quartile =
      r.priceTier === "lower" ? "lower quartile" : "upper quartile";
    return `${name} homes: modeled ${quartile} value of owner-occupied homes, all sizes and types: ${formatMoney(r.priceCents)}. Typical (median-priced) homes: ${formatMoney(r.place.modeledPriceCents)}. Not a listing or median sale price.${range}`;
  }
  if (r.dataMode === "real") {
    return `Modeled median value of owner-occupied homes, all sizes and types: ${formatMoney(r.priceCents)}. Not a listing or median sale price. Homes that sell can cost more than this median.${range} Enter a price in Assumptions to check a specific home.`;
  }
  return `Sample modeled price: ${formatMoney(r.priceCents)}, not a listing.${range}`;
});
const activeTier = computed(() => props.result.priceTier ?? "typical");
const tiers = computed(() =>
  props.result.dataMode === "real"
    ? (props.result.place.priceTiers ?? null)
    : null,
);
const tierOptions = computed(() => {
  const t = tiers.value;
  if (!t) return [];
  const rows = [
    ["lower", "Lower", t.lowerCents],
    ["typical", "Typical", props.result.place.modeledPriceCents],
    ["higher", "Higher", t.higherCents],
  ] as const;
  return rows.map(([id, label, cents]) => ({
    id,
    label,
    full:
      id === "typical"
        ? "Typical (median-priced) homes"
        : `${label}-priced homes`,
    cents,
  }));
});
const tierHelper = computed(
  () =>
    ({
      lower: "A quarter of owner homes here are valued below this. ",
      higher: "A quarter of owner homes here are valued above this. ",
      typical: "Typical is the median-priced home here. ",
    })[activeTier.value] + "Price level is not size or bedrooms.",
);
function onTierKeydown(event: KeyboardEvent, index: number): void {
  const delta =
    event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!delta) return;
  event.preventDefault();
  const option =
    tierOptions.value[(index + delta + 3) % tierOptions.value.length]!;
  emit("tierChange", option.id);
  requestAnimationFrame(() =>
    document
      .getElementById(`price-tier-${option.id}`)
      ?.focus({ preventScroll: true }),
  );
}
const equityLine = computed(() => {
  const r = props.result;
  const share =
    r.priceCents > 0
      ? Math.round((r.downPaymentCents / r.priceCents) * 100)
      : 0;
  return `At purchase you would borrow ${formatMoney(r.loanCents)} and own ${share}% (down payment ${formatMoney(r.downPaymentCents)}).`;
});
const percentOver = computed(() => {
  const ratio =
    props.result.owningMonthlyCents / props.result.monthlyBudgetCents - 1;
  return `${Math.abs(ratio * 100).toFixed(1)}% ${ratio >= 0 ? "over" : "under"}`;
});

const monthlyScale = computed(() =>
  Math.max(props.result.owningMonthlyCents, props.result.monthlyBudgetCents, 1),
);
const cashScale = computed(() =>
  Math.max(props.result.cashCents, props.result.minimumCashCents, 1),
);
const pct = (v: number, scale: number) =>
  `${Math.min(100, Math.max(0, (v / scale) * 100))}%`;
const cashSpare = computed(() =>
  Math.max(0, props.result.cashCents - props.result.minimumCashCents),
);
const axes = computed(() => [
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
        : `Your ${formatMoney(props.result.cashCents)} covers ${formatMoney(props.result.minimumCashCents)} needed`,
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
      note:
        props.result.priceSource === "yours"
          ? `Your price ${formatMoney(props.result.priceCents)}. Rate in Adjust estimate.`
          : activeTier.value !== "typical"
            ? `${activeTier.value === "lower" ? "Lower-priced" : "Higher-priced"} homes modeled price ${formatMoney(props.result.priceCents)}. Rate in Adjust estimate.`
            : props.result.place.priceRangeLowCents !== null &&
                props.result.place.priceRangeHighCents !== null
              ? `Modeled price ${formatMoney(props.result.priceCents)} (survey range ${formatMoney(props.result.place.priceRangeLowCents)} to ${formatMoney(props.result.place.priceRangeHighCents)}). Rate in Adjust estimate.`
              : `Sample modeled price ${formatMoney(props.result.priceCents)}, not a listing. Rate in Adjust estimate.`,
      tone: "teal",
    },
    {
      name: "Property taxes",
      cents: b.taxCents,
      note: "Check the actual tax bill.",
      tone: "teal",
    },
    {
      name: "Homeowners insurance",
      cents: b.insuranceCents,
      note: "Estimate, not a quote.",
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
      note: "1.5% of home value per year.",
      tone: "clay",
    },
  ];
  if (props.result.breakdown.hoaCents !== null) {
    rows.push({
      name: "Homeowners association (HOA) fees",
      cents: props.result.breakdown.hoaCents,
      note: "Amount you entered.",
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

const nearbyRows = computed(() => props.result.nearby);
const fartherRows = computed(() => props.result.farther ?? []);
const sameRadiusMoreCount = computed(() =>
  Math.max(0, nearbyRows.value.length - 3),
);
const minSavingLabel = computed(() =>
  formatMoney(props.result.nearbyMinSavingCents ?? 5_000),
);
const nearbyHeading = computed(() =>
  props.result.nearbyRadiusMiles >= 75
    ? "Places that cost less"
    : "Nearby places that cost less",
);

/**
 * One expansion button at a time (#128): same-radius reserves
 * first, then the append-only farther tier. Original rows never
 * move; each stage only appends below them.
 */
const expansion = computed(() => {
  if (!showAllNearby.value && sameRadiusMoreCount.value > 0) {
    const count = sameRadiusMoreCount.value;
    return {
      kind: "nearby" as const,
      controls: "nearby-list",
      label: `Show ${count} more ${count === 1 ? "place" : "places"} within ${props.result.nearbyRadiusMiles} straight-line miles`,
    };
  }
  if (
    !showFarther.value &&
    fartherRows.value.length > 0 &&
    props.result.fartherRadiusMiles !== null
  ) {
    const count = fartherRows.value.length;
    return {
      kind: "farther" as const,
      controls: "farther-list",
      label: `Show ${count} farther ${count === 1 ? "place" : "places"} within ${props.result.fartherRadiusMiles} straight-line miles`,
    };
  }
  return null;
});

async function expandNearby(): Promise<void> {
  if (expansion.value?.kind === "nearby") showAllNearby.value = true;
  else if (expansion.value?.kind === "farther") showFarther.value = true;
  else return;
  // The pressed button is replaced by its successor in the same
  // slot; focus follows it instead of dropping to the page body.
  await nextTick();
  (nearbyMoreButton.value ?? nearbyLessButton.value)?.focus();
}

async function collapseNearby(): Promise<void> {
  showAllNearby.value = false;
  showFarther.value = false;
  await nextTick();
  nearbyMoreButton.value?.focus();
}

// A new result starts from the first three again; a stale expanded
// list must never pose as the new answer. The share status also
// clears: it described the previous numbers, not this answer.
watch(
  () => props.result,
  () => {
    showAllNearby.value = false;
    showFarther.value = false;
    shareStatus.value = "";
  },
);

const taxShare = computed(() =>
  Math.round(
    (props.result.breakdown.taxCents / props.result.owningMonthlyCents) * 100,
  ),
);

async function copySummary(): Promise<void> {
  const r = props.result;
  // Share text excludes entered amounts: your price never rides
  // along, and a dirty copy names itself as the previous result.
  const sharePriceLine =
    r.dataMode === "real" &&
    r.priceSource !== "yours" &&
    (r.priceTier ?? "typical") !== "typical"
      ? `${r.priceTier === "lower" ? "Lower-priced" : "Higher-priced"} homes modeled price: ${formatMoney(r.priceCents)} (typical median-priced homes: ${formatMoney(r.place.modeledPriceCents)}). Not a listing or median sale price. Homes that sell can cost more.`
      : r.dataMode === "real"
        ? `Modeled median value of owner-occupied homes, all sizes and types: ${formatMoney(r.place.modeledPriceCents)}. Not a listing or median sale price. Homes that sell can cost more.`
        : `Sample modeled price: ${formatMoney(r.place.modeledPriceCents)}, not a listing.`;
  const text = [
    `${props.dirty ? "Previous result, numbers changed since. " : ""}${r.place.name}, ${r.place.state}: ${MONTHLY_LABELS[monthly.value]} monthly, ${CASH_LABELS[cash.value]} on cash.`,
    `Total cost: ${formatMoney(r.owningMonthlyCents)} a month before utilities. ${sharePriceLine}`,
    r.dataMode === "real"
      ? `Modeled estimate. ${freshness.value ?? ""} ${r.attribution.join(" ")}`.trim()
      : `Sample data. Modeled estimate, ${r.assumptions.sourceDate}. ${r.assumptions.sourceLabel}.`,
    "Education only, not financial advice or loan approval.",
  ].join("\n");
  try {
    await navigator.clipboard.writeText(text);
    track("share_action", { action: "copy_summary", outcome: "success" });
    shareStatus.value = "Summary copied.";
  } catch {
    track("share_action", { action: "copy_summary", outcome: "failure" });
    shareStatus.value = "Copy did not work in this browser.";
  }
}

function focusTarget(id: string): void {
  requestAnimationFrame(() => {
    document.getElementById(id)?.focus({ preventScroll: true });
  });
}
const directive = computed(() => {
  if (props.result.cashGapCents > 0) {
    return "Cash needed first.";
  }
  if (props.result.monthlyDeltaCents > 0) {
    return "Monthly cost first.";
  }
  return "Monthly cost first, then Cash needed.";
});
function save(): void {
  track("share_action", { action: "save_device", outcome: "success" });
  emit("save");
  shareStatus.value = "Saved on this device.";
}
function clearSaved(): void {
  track("share_action", { action: "clear_saved", outcome: "success" });
  emit("clear");
  shareStatus.value = "Saved numbers cleared.";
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
              : result.dataMode === "real"
                ? "2 · Your result"
                : "2 · Sample result"
        }}
      </span>
      <span class="result-ready-dot" aria-hidden="true"></span>
    </p>
    <p class="place-line">{{ placeLine }}</p>
    <p class="price-line" :class="{ 'has-tiers': tiers }">{{ priceLine }}</p>
    <div v-if="tiers && result.priceSource !== 'yours'" class="price-tier">
      <span id="price-tier-label" class="price-tier-label">
        Home price level
      </span>
      <div
        class="segmented price-tier-control"
        role="radiogroup"
        aria-labelledby="price-tier-label"
      >
        <button
          v-for="(option, index) in tierOptions"
          :id="`price-tier-${option.id}`"
          :key="option.id"
          type="button"
          role="radio"
          :aria-checked="activeTier === option.id"
          :aria-label="`${option.full}, modeled ${formatMoney(option.cents)}`"
          :tabindex="activeTier === option.id ? 0 : -1"
          :class="{ 'is-active': activeTier === option.id }"
          @click="emit('tierChange', option.id)"
          @keydown="onTierKeydown($event, index)"
        >
          {{ option.label }}
        </button>
      </div>
      <p class="price-tier-helper">{{ tierHelper }}</p>
    </div>
    <p v-else-if="tiers" class="price-tier-status">
      Using your price. Clear it in Adjust estimate to compare price levels.
    </p>
    <h2
      id="verdict-heading"
      ref="verdictHeading"
      class="verdict-headline"
      tabindex="-1"
    >
      <template v-for="(segment, index) in headline" :key="index">
        <span v-if="segment.tone" :class="`tone-${segment.tone}`">{{
          segment.text
        }}</span>
        <template v-else>{{ segment.text }}</template>
      </template>
    </h2>
    <p class="say">
      <strong>{{ formatMoney(result.owningMonthlyCents) }} per month</strong>
      before utilities.
      <strong v-if="result.monthlyDeltaCents > 0">
        {{ formatMoney(result.monthlyDeltaCents) }} over your
        {{ formatMoney(result.monthlyBudgetCents) }} budget.
      </strong>
      <strong v-else-if="result.monthlyDeltaCents < 0">
        {{ formatMoney(-result.monthlyDeltaCents) }} under your
        {{ formatMoney(result.monthlyBudgetCents) }} budget.
      </strong>
      <strong v-else>Right at budget.</strong>
      <template v-if="result.cashGapCents > 0">
        <strong>{{ formatMoney(result.cashGapCents) }} cash gap.</strong>
      </template>
      <template v-else>
        Your {{ formatMoney(result.cashCents) }} cash covers the
        <strong>{{ formatMoney(result.minimumCashCents) }} needed</strong>,
        {{ formatMoney(cashSpare) }} to spare.
      </template>
    </p>

    <div class="recap-strip">
      <p>
        <strong>Your numbers:</strong> {{ result.place.name }},
        {{ result.place.state }} · Budget
        {{ formatMoney(result.monthlyBudgetCents) }}/mo · Cash
        {{ formatMoney(result.cashCents) }}
      </p>
      <span class="recap-actions"
        ><a href="#check-place" @click="focusTarget('place')">Edit numbers</a
        ><slot name="assumptions"
      /></span>
    </div>
    <Callout v-if="dirty" variant="warning">
      <p>
        <strong>Your numbers changed.</strong> Previous result.
        <a href="#check-place" @click="focusTarget('place')">Update it</a>.
      </p>
    </Callout>
    <p
      v-if="result.cashGapCents > 0 || result.monthlyDeltaCents > 0"
      class="next-step"
    >
      <strong>Next:</strong> {{ directive }}
      <a href="#check-place" @click="focusTarget('place')">Change numbers</a>.
    </p>

    <p class="why-label">Why this result</p>
    <div class="summary-tiles">
      <button
        type="button"
        class="summary-tile"
        @click="selectTab('breakdown', { push: true, scrollToTabs: true })"
      >
        <span class="summary-tile-label"
          >Monthly fit <PhArrowRight :size="16" aria-hidden="true"
        /></span>
        <strong>{{ formatMoney(result.owningMonthlyCents) }}/mo</strong>
        <span>
          <span
            :class="`tile-verdict tone-${monthly === 'comfortable' ? 'teal' : 'clay'}`"
            >{{ MONTHLY_LABELS[monthly] }}</span
          >
          <template v-if="result.monthlyDeltaCents > 0"
            >· {{ formatMoney(result.monthlyDeltaCents) }} over your
            {{ formatMoney(result.monthlyBudgetCents) }} budget</template
          >
          <template v-else-if="result.monthlyDeltaCents < 0"
            >· {{ formatMoney(-result.monthlyDeltaCents) }} under your
            {{ formatMoney(result.monthlyBudgetCents) }} budget</template
          >
          <template v-else
            >· right at your
            {{ formatMoney(result.monthlyBudgetCents) }} budget</template
          >
        </span>
        <span
          class="relation"
          role="meter"
          aria-label="Monthly cost against your budget"
          :aria-valuemin="0"
          :aria-valuemax="monthlyScale"
          :aria-valuenow="result.owningMonthlyCents"
          :aria-valuetext="`${formatMoney(result.owningMonthlyCents)} a month against your ${formatMoney(result.monthlyBudgetCents)} budget`"
        >
          <span
            class="relation-fill"
            :style="{
              width: pct(
                Math.min(result.owningMonthlyCents, result.monthlyBudgetCents),
                monthlyScale,
              ),
            }"
          />
          <span
            v-if="result.monthlyDeltaCents > 0"
            class="relation-over"
            :style="{
              left: pct(result.monthlyBudgetCents, monthlyScale),
              width: pct(result.monthlyDeltaCents, monthlyScale),
            }"
          />
          <span
            class="relation-tick"
            :style="{ left: pct(result.monthlyBudgetCents, monthlyScale) }"
          />
          <span
            class="relation-label"
            :style="{ left: pct(result.monthlyBudgetCents, monthlyScale) }"
            >Your budget {{ formatMoney(result.monthlyBudgetCents) }}</span
          >
        </span>
      </button>
      <button
        type="button"
        class="summary-tile"
        @click="selectTab('cash-needed', { push: true, scrollToTabs: true })"
      >
        <span class="summary-tile-label"
          >Cash readiness <PhArrowRight :size="16" aria-hidden="true"
        /></span>
        <strong v-if="result.cashGapCents > 0">
          {{ formatMoney(result.cashGapCents) }} gap
        </strong>
        <strong v-else>{{ formatMoney(cashSpare) }} above needed</strong>
        <span>
          <span
            :class="`tile-verdict tone-${cash === 'ready' ? 'teal' : 'clay'}`"
            >{{ CASH_LABELS[cash] }}</span
          >
          <template v-if="result.cashGapCents > 0"
            >· you have {{ formatMoney(result.cashCents) }},
            {{ formatMoney(result.minimumCashCents) }} needed</template
          >
          <template v-else
            >· you have {{ formatMoney(result.cashCents) }},
            {{ formatMoney(result.minimumCashCents) }} needed</template
          >
        </span>
        <span
          class="relation"
          role="meter"
          aria-label="Your cash against cash needed"
          :aria-valuemin="0"
          :aria-valuemax="cashScale"
          :aria-valuenow="result.cashCents"
          :aria-valuetext="`You have ${formatMoney(result.cashCents)}, ${formatMoney(result.minimumCashCents)} needed`"
        >
          <span
            class="relation-fill"
            :style="{
              width: pct(
                Math.min(result.cashCents, result.minimumCashCents),
                cashScale,
              ),
            }"
          />
          <span
            v-if="result.cashGapCents > 0"
            class="relation-gap"
            :style="{
              left: pct(result.cashCents, cashScale),
              width: pct(result.cashGapCents, cashScale),
            }"
          />
          <span
            class="relation-tick"
            :style="{ left: pct(result.minimumCashCents, cashScale) }"
          />
          <span
            class="relation-label"
            :style="{ left: pct(result.minimumCashCents, cashScale) }"
            >Needed {{ formatMoney(result.minimumCashCents) }}</span
          >
        </span>
      </button>
    </div>

    <div ref="tabSentinel" class="tab-sentinel" aria-hidden="true"></div>
    <div
      ref="tablist"
      class="result-tabs"
      :class="{ 'is-stuck': tabsStuck }"
      role="tablist"
      aria-label="Result details"
    >
      <button
        v-for="(section, index) in RESULT_SECTIONS"
        :id="`tab-${section.id}`"
        :key="section.id"
        :ref="(el) => (tabRefs[index] = el as HTMLElement | null)"
        type="button"
        role="tab"
        :aria-selected="activeTab === section.id"
        :aria-controls="`panel-${section.id}`"
        :aria-label="
          section.id === 'cash-needed' && result.cashGapCents > 0
            ? `Cash needed, ${formatMoney(result.cashGapCents)} gap`
            : section.label
        "
        :tabindex="activeTab === section.id ? 0 : -1"
        :class="{ 'is-selected': activeTab === section.id }"
        @click="selectTab(section.id, { push: true, revealPanel: true })"
        @keydown="onTabKeydown($event, index)"
      >
        {{ section.shortLabel }}
        <span
          v-if="section.id === 'cash-needed' && result.cashGapCents > 0"
          class="tab-dot"
          aria-hidden="true"
        ></span>
      </button>
    </div>

    <div
      id="panel-breakdown"
      class="result-panel"
      role="tabpanel"
      aria-labelledby="tab-breakdown"
      tabindex="0"
      :hidden="activeTab !== 'breakdown'"
      @beforematch="selectTab('breakdown')"
    >
      <section id="breakdown" class="card" aria-labelledby="breakdown-heading">
        <h3 id="breakdown-heading" class="card-title" tabindex="-1">
          Monthly cost breakdown
        </h3>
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
              <tr v-for="row in lenderRows" :key="row.name">
                <th scope="row">{{ row.name }}</th>
                <td>{{ formatMoney(row.cents) }}</td>
              </tr>
              <tr>
                <th scope="row">Paid through the lender</th>
                <td>{{ formatMoney(result.lenderMonthlyCents) }}</td>
              </tr>
              <tr v-for="row in otherRows" :key="row.name">
                <th scope="row">{{ row.name }}</th>
                <td>{{ formatMoney(row.cents) }}</td>
              </tr>
              <tr>
                <th scope="row">Other costs of owning</th>
                <td>{{ formatMoney(otherTotal) }}</td>
              </tr>
              <tr v-if="includeUtilities">
                <th scope="row">Utilities (estimate)</th>
                <td>{{ formatMoney(result.utilitiesCents) }}</td>
              </tr>
              <tr>
                <th scope="row">Total monthly cost</th>
                <td>{{ formatMoney(totalCents) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="breakdownView === 'chart'" class="breakdown-group">
          <div class="group-head">
            <h4>Paid through the lender</h4>
            <span>{{ formatMoney(result.lenderMonthlyCents) }}</span>
          </div>
          <div v-for="row in lenderRows" :key="row.name" class="breakdown-row">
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

        <p v-if="result.breakdown.hoaCents === null" class="row-note hoa-note">
          HOA excluded. Add in Adjust estimate.
        </p>

        <div class="total-bar" aria-live="polite" aria-atomic="true">
          <span>Total monthly cost (rounded)</span>
          <span>{{ formatMoney(totalCents) }}/month</span>
        </div>

        <div class="utilities-row">
          <div class="row-line">
            <span class="row-name">Utilities · estimate</span>
            <span class="row-amount">
              {{ formatMoney(result.utilitiesCents) }}
            </span>
          </div>
          <p class="row-note">Excluded unless included.</p>
          <label class="utilities-toggle">
            <input v-model="includeUtilities" type="checkbox" />
            Include utilities in the total
          </label>
        </div>
      </section>
    </div>

    <div
      id="panel-cash-needed"
      class="result-panel"
      role="tabpanel"
      aria-labelledby="tab-cash-needed"
      tabindex="0"
      :hidden="activeTab !== 'cash-needed'"
      @beforematch="selectTab('cash-needed')"
    >
      <section id="cash-needed" class="card" aria-labelledby="cash-heading">
        <h3 id="cash-heading" class="card-title" tabindex="-1">
          Cash needed to buy
        </h3>
        <p class="card-sub">
          Minimum to buy: 3% down + closing costs + moving and setup + reserve
          to keep. Cash above the minimum goes to the down payment.
        </p>
        <p class="card-sub">{{ equityLine }}</p>
        <div class="segmented view-toggle" role="group" aria-label="Cash view">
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
                <th scope="col">Share of cash needed</th>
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
                <td><span class="sr-only">Not part of the total</span></td>
                <td>{{ formatMoney(result.cashCents) }}</td>
              </tr>
              <tr v-if="result.cashGapCents > 0">
                <th scope="row">Gap</th>
                <td><span class="sr-only">Not part of the total</span></td>
                <td>{{ formatMoney(result.cashGapCents) }}</td>
              </tr>
              <tr v-else>
                <th scope="row">Above minimum</th>
                <td><span class="sr-only">Not part of the total</span></td>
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
              You have {{ formatMoney(cashChart.spareCents) }} above the
              minimum, applied to the down payment.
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
            <li class="cash-legend-head" aria-hidden="true">
              <span />
              <span class="cash-legend-label" />
              <span class="cash-legend-percent">% of cash needed</span>
              <span />
            </li>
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
                {{ result.cashGapCents > 0 ? "Gap" : "Above minimum" }}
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
        </figure>
        <Callout :variant="result.cashGapCents > 0 ? 'warning' : 'success'">
          <p v-if="result.cashGapCents > 0">
            <strong>{{ formatMoney(result.cashGapCents) }} more needed.</strong>
          </p>
          <p v-else>
            <strong
              >{{ formatMoney(cashChart.spareCents) }} above the minimum,
              applied to your down payment.</strong
            >
          </p>
        </Callout>
        <ul class="source-chips" aria-label="Cash sources">
          <li>Closing costs · estimate</li>
        </ul>
      </section>
    </div>

    <div
      id="panel-places"
      class="result-panel"
      role="tabpanel"
      aria-labelledby="tab-places"
      tabindex="0"
      :hidden="activeTab !== 'places'"
      @beforematch="selectTab('places')"
    >
      <section id="places" class="card" aria-labelledby="nearby-heading">
        <h3 id="nearby-heading" class="card-title" tabindex="-1">
          {{ nearbyHeading }}
        </h3>
        <p
          v-if="
            result.place.geography === 'county' ||
            result.place.geography === 'state'
          "
          class="card-sub"
        >
          Nearby places are not listed for a
          {{ result.place.geography }} estimate. Search a city or ZIP for
          place-level nearby places.
        </p>
        <p v-else class="card-sub">
          Same budget and cash. At least {{ minSavingLabel }} less a month,
          within {{ result.nearbyRadiusMiles }} straight-line miles of
          {{ result.place.name }}, lowest monthly cost first.
          <template v-if="result.priceSource === 'yours'">
            Nearby places use modeled prices, not your price.
          </template>
          <template v-else-if="activeTier !== 'typical'">
            Nearby places use typical modeled prices, not the
            {{ activeTier }}-priced level above.
          </template>
        </p>
        <ul v-if="nearbyRows.length" id="nearby-list" class="nearby-list">
          <NearbyCard
            v-for="(nearby, index) in nearbyRows"
            :key="nearby.place.id"
            :nearby="nearby"
            :origin-name="result.place.name"
            :monthly-budget-cents="result.monthlyBudgetCents"
            :compare-state="compareState(nearby.place.id)"
            :class="{ 'is-collapsed': index >= 3 && !showAllNearby }"
            @add-to-compare="emit('addToCompare', $event)"
          />
        </ul>
        <p
          v-else-if="
            result.place.geography !== 'county' &&
            result.place.geography !== 'state'
          "
          class="card-sub"
        >
          No place within {{ result.nearbyRadiusMiles }} straight-line miles
          costs at least {{ minSavingLabel }} less a month.
        </p>
        <section
          v-if="fartherRows.length && result.fartherRadiusMiles !== null"
          class="farther-section"
          :class="{ 'is-collapsed': !showFarther }"
          aria-labelledby="farther-heading"
        >
          <h4 id="farther-heading" class="farther-title">
            Farther places that cost less
          </h4>
          <p class="card-sub">
            At least {{ minSavingLabel }} less a month, more than
            {{ result.nearbyRadiusMiles }} and within
            {{ result.fartherRadiusMiles }} straight-line miles of
            {{ result.place.name }}, lowest monthly cost first.
          </p>
          <ul id="farther-list" class="nearby-list">
            <NearbyCard
              v-for="nearby in fartherRows"
              :key="nearby.place.id"
              :nearby="nearby"
              :origin-name="result.place.name"
              :monthly-budget-cents="result.monthlyBudgetCents"
              :compare-state="compareState(nearby.place.id)"
              @add-to-compare="emit('addToCompare', $event)"
            />
          </ul>
        </section>
        <button
          v-if="expansion"
          ref="nearbyMoreButton"
          type="button"
          class="ghost-button nearby-more"
          aria-expanded="false"
          :aria-controls="expansion.controls"
          @click="expandNearby"
        >
          {{ expansion.label }}
        </button>
        <button
          v-if="showAllNearby || showFarther"
          ref="nearbyLessButton"
          type="button"
          class="ghost-button nearby-less"
          aria-expanded="true"
          :aria-controls="
            showFarther && showAllNearby
              ? 'nearby-list farther-list'
              : showFarther
                ? 'farther-list'
                : 'nearby-list'
          "
          @click="collapseNearby"
        >
          Show fewer places
        </button>
        <ListingLinks />
      </section>
    </div>

    <div
      id="panel-sources"
      class="result-panel"
      role="tabpanel"
      aria-labelledby="tab-sources"
      tabindex="0"
      :hidden="activeTab !== 'sources'"
      @beforematch="selectTab('sources')"
    >
      <section id="sources" class="card" aria-labelledby="move-heading">
        <h3 id="move-heading" class="card-title" tabindex="-1">
          Official context sources
        </h3>
        <p class="card-sub">
          Sourced facts. Context never changes the verdict or nearby order.
        </p>
        <ul class="move-list">
          <li>
            <PhReceipt :size="24" aria-hidden="true" />
            <div>
              <h4>Property taxes</h4>
              <p>
                Property tax is {{ taxShare }}% of monthly cost.
                <a
                  v-if="result.place.state === 'NJ'"
                  href="https://www.nj.gov/treasury/taxation/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Official New Jersey tax information<span class="sr-only">
                    (opens in new tab)</span
                  >
                </a>
                <a
                  v-else
                  href="https://cms.usa.gov/state-taxes"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Official state and local tax information<span class="sr-only">
                    (opens in new tab)</span
                  >
                </a>
              </p>
            </div>
          </li>
          <li>
            <PhCar :size="24" aria-hidden="true" />
            <div>
              <h4>Commute</h4>
              <p v-if="result.place.state === 'NJ'">
                Driving and transit schedules.
                <a
                  href="https://www.njtransit.com"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  NJ Transit schedules<span class="sr-only">
                    (opens in new tab)</span
                  >
                </a>
              </p>
              <p v-else>Check local transit schedules for this place.</p>
            </div>
          </li>
          <li>
            <PhShieldCheck :size="24" aria-hidden="true" />
            <div>
              <h4>Reported crime data</h4>
              <p>
                Official data. No safety score.
                <a
                  href="https://cde.ucr.cjis.gov"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  FBI Crime Data Explorer<span class="sr-only">
                    (opens in new tab)</span
                  >
                </a>
              </p>
            </div>
          </li>
          <li>
            <PhBuildings :size="24" aria-hidden="true" />
            <div>
              <h4>Housing stock</h4>
              <p>
                Typical home age and size.
                <a
                  href="https://www.census.gov/programs-surveys/acs"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  American Community Survey<span class="sr-only">
                    (opens in new tab)</span
                  >
                </a>
              </p>
            </div>
          </li>
        </ul>
        <p class="share-note">
          Rate {{ (result.assumptions.rateBps / 100).toFixed(2) }}% over
          {{ result.assumptions.termMonths / 12 }} years. Editable estimate.
        </p>
      </section>
    </div>

    <div class="result-below">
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
          Copy excludes your amounts. On a shared device, clear saved numbers
          when done.
          <button type="button" class="text-button" @click="clearSaved">
            Clear saved numbers
          </button>
        </p>
        <p class="share-status" aria-live="polite">{{ shareStatus }}</p>
      </div>
      <p v-if="freshness" class="source-line">
        {{ freshness
        }}<template v-if="result.place.qualityLabel.startsWith('Wider')">
          · {{ result.place.qualityLabel }}</template
        >
      </p>
      <p v-for="line in result.attribution" :key="line" class="source-line">
        {{ line }}
      </p>
      <p class="source-line">
        Estimates are education only, not financial advice, a quote, or loan
        approval. <a href="/methodology">How Culdei calculates</a>
      </p>
    </div>
  </section>
</template>
