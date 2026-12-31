<script setup lang="ts">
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
</script>

<template>
  <PageShell>
    <p class="place-line">Guides</p>
    <h1 class="content-title">Understand the cost before you tour</h1>
    <p class="lede">
      Short guides that teach the method in plain language and link back to the
      tool.
    </p>
    <ul class="guide-list">
      <li v-for="guide in GUIDES" :key="guide.slug" class="card guide-card">
        <h2>
          <a :href="guide.path">{{ guide.title }}</a>
        </h2>
        <p class="card-sub">{{ guide.description }}</p>
        <p class="source-note">{{ guide.updated }}</p>
      </li>
    </ul>
  </PageShell>
</template>
