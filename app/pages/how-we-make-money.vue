<script setup lang="ts">
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo, findTrustPage } from "~/data/site";

const page = findTrustPage("how-we-make-money");
usePageSeo(
  buildSeo({
    path: page.path,
    title: `${page.title} | Culdei`,
    description: page.description,
    indexable: true,
  }),
);
</script>

<template>
  <PageShell>
    <ContentPageView :page="page" />
  </PageShell>
</template>
