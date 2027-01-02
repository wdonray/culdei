<script setup lang="ts">
import type { CalculateResponse } from "#shared/contracts";
import { comparePlaceMeta, comparePriceBasis } from "~/composables/compare";
import { formatMoney } from "~/composables/format";
import { placeLabel } from "~/composables/homepageTool";
import {
  CASH_LABELS,
  MONTHLY_LABELS,
  cashBand,
  monthlyBand,
} from "~/composables/verdict";

/** One compare column (#143): identical rows, equal weight. */
const props = defineProps<{ result: CalculateResponse; tag: string }>();

const rows = computed<[string, string, boolean][]>(() => {
  const r = props.result;
  return [
    ["Monthly owning cost", `${formatMoney(r.owningMonthlyCents)}/mo`, true],
    ["Lender monthly cost", `${formatMoney(r.lenderMonthlyCents)}/mo`, false],
    ["Utilities, not in total", `${formatMoney(r.utilitiesCents)}/mo`, false],
    ["Cash needed to buy", formatMoney(r.minimumCashCents), true],
    ["Price basis", comparePriceBasis(r), false],
    ["Property tax", `${formatMoney(r.breakdown.taxCents)}/mo`, false],
    ["Insurance", `${formatMoney(r.breakdown.insuranceCents)}/mo`, false],
    ["Maintenance", `${formatMoney(r.breakdown.maintenanceCents)}/mo`, false],
  ];
});
const verdictLine = computed(() => {
  const r = props.result;
  const monthly =
    MONTHLY_LABELS[monthlyBand(r.owningMonthlyCents, r.monthlyBudgetCents)];
  const cash = CASH_LABELS[cashBand(r.cashCents, r.minimumCashCents)];
  return `Monthly ${monthly.toLowerCase()}. Cash ${cash.toLowerCase()}.`;
});
</script>

<template>
  <p class="compare-tag">{{ tag }}</p>
  <h3 :id="`compare-${result.place.id}`">{{ placeLabel(result.place) }}</h3>
  <p class="compare-meta">{{ comparePlaceMeta(result) }}</p>
  <p class="compare-verdict">{{ verdictLine }}</p>
  <dl class="compare-rows">
    <div v-for="[label, value, strong] in rows" :key="label">
      <dt>{{ label }}</dt>
      <dd>
        <strong v-if="strong">{{ value }}</strong>
        <template v-else>{{ value }}</template>
      </dd>
    </div>
  </dl>
  <slot />
</template>
