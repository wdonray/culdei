<script setup lang="ts">
import type {
  AnalyticsRange,
  AnalyticsSummary,
} from "#shared/analytics-summary";
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo } from "~/data/seo";

usePageSeo(
  buildSeo({
    path: "/analytics",
    title: "Analytics, in the open | Culdei",
    description:
      "Aggregate counts only: what Culdei counts, what it never counts, and the current totals.",
    indexable: false,
  }),
);

// Aggregate summary from the API; not-collecting renders the honest
// empty state. Type-only import keeps the builder server-side.
const { data: summary } = await useFetch<AnalyticsSummary>(
  "/api/analytics-summary",
);
const range = ref<AnalyticsRange>("30d");
const counts = computed(() =>
  summary.value?.status === "collecting"
    ? summary.value.ranges[range.value]
    : null,
);
const ranges = [
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "all", label: "All time" },
] as const;
const format = (value: number) => value.toLocaleString("en-US");
</script>

<template>
  <PageShell>
    <div class="doc-wrap">
      <article class="doc-card">
        <p class="doc-eyebrow">Analytics</p>
        <h1 class="doc-title">What Culdei counts, in the open</h1>
        <p class="doc-lede">
          Aggregate counts only. Nothing here identifies a person, and your
          budget, cash, and the place you type are never counted.
        </p>

        <div class="analytics-ranges" role="group" aria-label="Date range">
          <button
            v-for="entry in ranges"
            :key="entry.id"
            type="button"
            class="analytics-range"
            :class="{ 'is-active': range === entry.id }"
            :aria-pressed="range === entry.id ? 'true' : 'false'"
            @click="range = entry.id"
          >
            {{ entry.label }}
          </button>
        </div>

        <div class="analytics-body" aria-live="polite">
          <template v-if="counts">
            <ul class="analytics-tiles">
              <li>
                <span class="analytics-tile-value">{{
                  format(counts.pageViews)
                }}</span>
                <span class="analytics-tile-label">Page views</span>
              </li>
              <li>
                <span class="analytics-tile-value">Not counted</span>
                <span class="analytics-tile-label">
                  Unique visitors, by design
                </span>
              </li>
              <li>
                <span class="analytics-tile-value">{{
                  format(counts.resultsSeen)
                }}</span>
                <span class="analytics-tile-label">Results seen</span>
              </li>
            </ul>
            <ul class="analytics-funnel">
              <li>
                <span>Page views</span>
                <strong>{{ format(counts.pageViews) }}</strong>
              </li>
              <li>
                <span>Results seen</span>
                <strong>{{ format(counts.resultsSeen) }}</strong>
              </li>
              <li>
                <span>Result tabs opened</span>
                <strong>{{ format(counts.resultTabs) }}</strong>
              </li>
              <li>
                <span>Share actions</span>
                <strong>{{ format(counts.shareActions) }}</strong>
              </li>
            </ul>
          </template>
          <div v-else class="analytics-empty">
            <p class="analytics-empty-title">No counts to show yet</p>
            <p>
              Counting is not switched on, so there is nothing honest to chart.
              When it is, this page shows the aggregate totals for the range
              above, and the Privacy page says so first.
            </p>
          </div>
        </div>

        <section class="doc-section">
          <h2>How counting works</h2>
          <ul>
            <li>
              Counts are aggregate only: page views by kind of page, results
              seen by broad band, and tab or share actions. Nothing identifies a
              person.
            </li>
            <li>
              No cookies, no visitor ID, and no fingerprinting. Unique visitors
              are not counted, because counting them would need an identifier.
            </li>
            <li>
              Budget, cash, and the place you type are never counted or sent.
              Events carry a calendar date only, never a time of day.
            </li>
            <li>
              Do Not Track and Global Privacy Control are honored: with either
              on, nothing is sent.
            </li>
          </ul>
          <p>
            Read the <a href="/privacy">Privacy page</a> for the same facts in
            one place.
          </p>
        </section>

        <p class="content-cta">
          <a class="primary-link" href="/">Check a place</a>
          <a href="/version">Version history</a>
        </p>
      </article>
    </div>
  </PageShell>
</template>
