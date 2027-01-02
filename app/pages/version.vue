<script setup lang="ts">
import { CURRENT_RELEASE, RELEASES, formatReleaseDate } from "#shared/releases";
import { usePageSeo } from "~/composables/usePageSeo";
import { buildSeo } from "~/data/seo";

usePageSeo(
  buildSeo({
    path: "/version",
    title: "Version and release history | Culdei",
    description:
      "The current Culdei version and what changed in each release, in plain English.",
    indexable: false,
  }),
);
</script>

<template>
  <PageShell>
    <div class="doc-wrap">
      <article class="doc-card">
        <p class="doc-eyebrow">Version</p>
        <h1 class="doc-title">Culdei v{{ CURRENT_RELEASE.version }}</h1>
        <p class="doc-lede">
          Released {{ formatReleaseDate(CURRENT_RELEASE.date) }}. A new version
          means the site changed; this page says what changed, in plain English.
          If a newer version is deployed while you are here, Culdei offers a
          refresh and never reloads on its own.
        </p>

        <section class="doc-section">
          <h2>Release history</h2>
          <div
            v-for="release in RELEASES"
            :key="release.version"
            class="release-entry"
          >
            <h3>
              v{{ release.version }} · {{ formatReleaseDate(release.date) }}
              <span
                v-if="release.version === CURRENT_RELEASE.version"
                class="release-current"
                >Current</span
              >
            </h3>
            <p class="release-title">{{ release.title }}</p>
            <ul>
              <li v-for="note in release.notes" :key="note">{{ note }}</li>
            </ul>
          </div>
        </section>

        <p class="content-cta">
          <a class="primary-link" href="/">Check a place</a>
          <a href="/analytics">What Culdei counts</a>
        </p>
      </article>
    </div>
  </PageShell>
</template>
