<script setup lang="ts">
import type { NearbyPlace } from "#shared/contracts";
import { formatMoney } from "~/composables/format";

const props = defineProps<{
  nearby: NearbyPlace;
  originName: string;
  monthlyBudgetCents: number;
}>();

const DRIVER_LABELS: [keyof NearbyPlace["drivers"], string][] = [
  ["taxCents", "property tax"],
  ["priceCents", "home price"],
  ["insuranceCents", "insurance"],
  ["maintenanceCents", "maintenance"],
  ["pmiCents", "mortgage insurance"],
];

const driverLine = computed(() => {
  const drivers = DRIVER_LABELS.map(([key, label]) => ({
    label,
    cents: props.nearby.drivers[key],
  }))
    .filter((driver) => driver.cents < 0)
    .sort((a, b) => a.cents - b.cents)
    .slice(0, 2)
    .map((driver) => driver.label);
  if (drivers.length === 0) return "Lower monthly cost overall.";
  return `Mostly lower ${drivers.join(" and ")}.`;
});

const distanceLabel = computed(() => {
  const rounded = Math.round(props.nearby.distanceMiles * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} straight-line mi from ${props.originName}`;
});
</script>

<template>
  <li class="nearby-card">
    <div class="row-line">
      <span class="town">
        {{ nearby.place.name }}, {{ nearby.place.state }}
        <span class="nearby-distance">{{ distanceLabel }}</span>
      </span>
      <span class="nearby-cost">
        {{ formatMoney(nearby.monthlyOwningCents) }}/month
      </span>
    </div>
    <p class="nearby-delta">
      {{ formatMoney(-nearby.monthlyDeltaCents) }} less/month
    </p>
    <p class="nearby-meta">
      {{ driverLine }}
      <template v-if="nearby.monthlyOwningCents <= monthlyBudgetCents">
        Within budget
      </template>
      <template v-else>Still over budget</template>
    </p>
    <p v-if="nearby.crossStateNote" class="nearby-meta">
      {{ nearby.crossStateNote }}
    </p>
  </li>
</template>
