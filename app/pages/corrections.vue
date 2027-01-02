<script setup lang="ts">
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo, findTrustPage } from "~/data/site";

const page = findTrustPage("corrections");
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
    <ContentPageView :page="page">
      <template #section-extra="{ section }">
        <CorrectionForm v-if="section.heading === 'Report an error'" />
      </template>
    </ContentPageView>
  </PageShell>
</template>
