<script setup lang="ts">
import { PhMapPin, PhReceipt, PhWallet } from "@phosphor-icons/vue";
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo, GUIDES } from "~/data/site";

usePageSeo(
  buildSeo({
    path: "/guides",
    title: "Guides | Culdei",
    description:
      "Understand the cost before you tour: monthly budget versus cash, what owning cost includes, and how to read a place page.",
    indexable: true,
  }),
);

const GUIDE_ICONS: Record<string, typeof PhWallet> = {
  "monthly-budget-versus-cash-to-close": PhWallet,
  "what-owning-cost-includes": PhReceipt,
  "reading-a-place-page": PhMapPin,
};
</script>

<template>
  <PageShell>
    <div class="doc-wrap">
      <p class="doc-eyebrow">Guides</p>
      <h1 class="content-title">Understand the cost before you tour</h1>
      <p class="lede">
        Short guides that teach the method in plain language and link back to
        the tool.
      </p>
      <ul class="guide-list">
        <li v-for="guide in GUIDES" :key="guide.slug">
          <a class="guide-card" :href="guide.path">
            <span class="guide-icon" aria-hidden="true">
              <component
                :is="GUIDE_ICONS[guide.slug] ?? PhReceipt"
                :size="24"
              />
            </span>
            <span class="guide-card-copy">
              <span class="guide-card-title">{{ guide.title }}</span>
              <span class="guide-card-desc">{{ guide.description }}</span>
              <span class="guide-card-meta">
                Guide / {{ guide.readMinutes }} min read
              </span>
            </span>
          </a>
        </li>
      </ul>
      <p class="content-cta">
        <a class="primary-link" href="/">Check a place</a>
      </p>
    </div>
  </PageShell>
</template>
