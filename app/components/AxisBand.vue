<script setup lang="ts">
export interface AxisBandData {
  title: string;
  value: string;
  bands: { id: string; label: string; tone: string }[];
  activeIndex: number;
  marker: string;
}

defineProps<{ axis: AxisBandData }>();
</script>

<template>
  <div class="axis">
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
</template>
