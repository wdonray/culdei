<script setup lang="ts">
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo, findGuide } from "~/data/site";

const route = useRoute();
const slug = typeof route.params.slug === "string" ? route.params.slug : "";
const foundGuide = findGuide(slug);

if (!foundGuide) {
  throw createError({
    statusCode: 404,
    statusMessage: "We do not recognize that guide",
    fatal: true,
  });
}

const guide = foundGuide;
usePageSeo(
  buildSeo({
    path: guide.path,
    title: `${guide.title} | Culdei`,
    description: guide.description,
    // Held noindex until Donray launch decision (#142).
    indexable: false,
  }),
);
</script>

<template>
  <PageShell>
    <div class="doc-wrap guides-wrap">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <ol>
          <li><a href="/guides">Guides</a></li>
          <li aria-current="page">{{ guide.title }}</li>
        </ol>
      </nav>
      <ContentPageView :page="guide" kind="guide" />
    </div>
  </PageShell>
</template>
