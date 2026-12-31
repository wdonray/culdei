<script setup lang="ts">
import type { ContentPage } from "~/data/site";

defineProps<{ page: ContentPage }>();
</script>

<template>
  <article class="content-page">
    <p class="place-line">{{ page.eyebrow }}</p>
    <h1 class="content-title">{{ page.title }}</h1>
    <p class="lede">{{ page.description }}</p>
    <p class="source-note">{{ page.updated }}</p>

    <section
      v-for="section in page.sections"
      :key="section.heading"
      class="content-section"
    >
      <h2>{{ section.heading }}</h2>
      <p v-for="paragraph in section.paragraphs" :key="paragraph">
        {{ paragraph }}
      </p>
      <ul v-if="section.bullets">
        <li v-for="bullet in section.bullets" :key="bullet">{{ bullet }}</li>
      </ul>
    </section>

    <p class="content-cta">
      <a class="primary-link" href="/">Check a place</a>
      <a href="/guides">Read the guides</a>
    </p>
  </article>
</template>
