<script setup lang="ts">
import {
  PhArrowRight,
  PhMapPin,
  PhReceipt,
  PhWallet,
} from "~/components/icons";
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo, GUIDES } from "~/data/site";

usePageSeo(
  buildSeo({
    path: "/guides",
    title: "Home buying cost guides | Culdei",
    description:
      "Plain-language guides to monthly home costs, cash needed to buy, and how Culdei estimates the cost of a place.",
    // Held noindex until Donray launch decision (#142); flip with header.
    indexable: false,
  }),
);

const GUIDE_ICONS: Record<string, typeof PhWallet> = {
  "monthly-budget-versus-cash-needed": PhWallet,
  "what-owning-cost-includes": PhReceipt,
  "reading-a-place-page": PhMapPin,
};
</script>

<template>
  <PageShell>
    <div class="doc-wrap guides-wrap">
      <p class="doc-eyebrow">Guides</p>
      <h1 class="content-title">Understand the monthly cost and cash needed</h1>
      <p class="lede">
        Start with monthly budget versus cash, then what owning cost includes,
        then reading a place page.
      </p>
      <ol class="guide-list">
        <li v-for="(guide, index) in GUIDES" :key="guide.slug">
          <a class="guide-card" :href="guide.path">
            <span class="guide-icon" aria-hidden="true">
              <component
                :is="GUIDE_ICONS[guide.slug] ?? PhReceipt"
                :size="24"
              />
            </span>
            <span class="guide-card-copy">
              <span class="guide-card-meta">
                {{ index + 1 }} of {{ GUIDES.length }}
                <template v-if="index === 0"> · Start here</template>
                · {{ guide.readMinutes }} min read
              </span>
              <h2 class="guide-card-title">{{ guide.title }}</h2>
              <span class="guide-card-desc">{{ guide.description }}</span>
            </span>
            <PhArrowRight
              class="guide-card-arrow"
              :size="20"
              aria-hidden="true"
            />
          </a>
        </li>
      </ol>
      <p class="content-cta">
        <span>Already know this?</span>
        <a href="/">Check a place</a>
      </p>
    </div>
  </PageShell>
</template>
