<script setup lang="ts">
import { PhCopy } from "@phosphor-icons/vue";
import { DEFAULT_REQUEST, type CalculateResponse } from "#shared/contracts";
import { formatMoney } from "~/composables/format";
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
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <ol>
        <li><a href="/">Places</a></li>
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
      <p class="lede">
        A typical home here costs about
        <strong>{{ formatMoney(result.owningMonthlyCents) }} a month</strong>
        to own before utilities, with about
        <strong>{{ formatMoney(result.minimumCashCents) }}</strong>
        cash needed before you move in. Enter your budget and cash on the tool
        to see your own answer.
      </p>

      <p v-if="!isIndexable(place)" class="sample-banner" role="note">
        {{ place.gateReason }}
      </p>
      <p v-if="stale" class="sample-banner" role="note">
        This answer uses the last good data release from
        {{ result.assumptions.sourceDate }}. A newer release is being checked,
        so treat the figures as a guide until the date updates.
      </p>

      <div class="stat-grid">
        <section class="card stat-card" aria-labelledby="stat-price">
          <h2 id="stat-price" class="stat-label">Typical price</h2>
          <p class="stat-value">
            {{ formatMoney(result.place.modeledPriceCents) }}
          </p>
          <p class="card-sub">{{ result.place.qualityLabel }}</p>
        </section>
        <section class="card stat-card" aria-labelledby="stat-monthly">
          <h2 id="stat-monthly" class="stat-label">Monthly owning cost</h2>
          <p class="stat-value">
            {{ formatMoney(result.owningMonthlyCents) }}
          </p>
          <p class="card-sub">Loan, tax, insurance, and upkeep.</p>
        </section>
        <section class="card stat-card" aria-labelledby="stat-cash">
          <h2 id="stat-cash" class="stat-label">Cash needed</h2>
          <p class="stat-value">
            {{ formatMoney(result.minimumCashCents) }}
          </p>
          <p class="card-sub">
            Down payment, closing costs, moving, and reserve.
          </p>
        </section>
      </div>

      <ul class="source-chips" aria-label="Sources">
        <li>Source: {{ result.assumptions.sourceLabel }}</li>
        <li>Sample data, {{ result.assumptions.sourceDate }}</li>
        <li>ZIP {{ place.zip }}</li>
      </ul>

      <section class="content-section" aria-labelledby="place-notes">
        <h2 id="place-notes">About this estimate</h2>
        <p v-for="note in place.notes" :key="note">{{ note }}</p>
        <p>
          Property tax is about {{ taxShare }}% of the monthly cost in this
          sample. <a href="/methodology">How these numbers are made</a>
        </p>
      </section>

      <section class="content-section" aria-labelledby="nearby-table">
        <h2 id="nearby-table">Nearby places by monthly cost</h2>
        <p>
          Ordered by estimated monthly cost, lowest first. Nearby means lower
          cost in this sample. It never labels a place better or worse.
        </p>
        <div class="table-wrap">
          <table class="data-table">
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
                <th scope="col">Monthly cost</th>
                <th scope="col">Versus {{ place.name }}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{{ place.name }}, {{ place.state }}</th>
                <td>{{ formatMoney(result.owningMonthlyCents) }}</td>
                <td>This place</td>
              </tr>
              <tr v-for="nearby in nearbyRows" :key="nearby.place.id">
                <th scope="row">
                  {{ nearby.place.name }}, {{ nearby.place.state }}
                </th>
                <td>{{ formatMoney(nearby.monthlyOwningCents) }}</td>
                <td>
                  <template v-if="nearby.monthlyDeltaCents < 0">
                    {{ formatMoney(-nearby.monthlyDeltaCents) }} less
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

      <section class="content-section" aria-labelledby="place-next">
        <h2 id="place-next">Check your fit</h2>
        <p>
          Two numbers. Your budget and cash are sent to calculate and are not
          stored or logged on the server. They never appear in share text.
        </p>
        <p class="content-cta">
          <a class="primary-link" href="/">Check my budget</a>
          <button type="button" class="ghost-button" @click="copyShareText">
            <PhCopy :size="24" aria-hidden="true" />
            Copy share text
          </button>
        </p>
        <p class="share-status" aria-live="polite">{{ shareStatus }}</p>
        <p class="share-note">
          Culdei does not list homes.
          <a href="https://www.homes.com/" target="_blank" rel="noopener">
            See current listings on Homes.com
          </a>
          Culdei earns nothing from this link.
        </p>
      </section>
    </template>
  </PageShell>
</template>
