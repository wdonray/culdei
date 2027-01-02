<script setup lang="ts">
import {
  PhArrowRight,
  PhCalendarBlank,
  PhInfo,
  PhLockSimple,
  PhReceipt,
  PhScales,
  PhClockCounterClockwise,
} from "~/components/icons";
import { GUIDES, TRUST_PAGES, type ContentPage } from "~/data/site";

const props = withDefaults(
  defineProps<{ page: ContentPage; kind?: "trust" | "guide" }>(),
  { kind: "trust" },
);

const TAB_ICONS: Record<string, typeof PhReceipt> = {
  methodology: PhReceipt,
  corrections: PhClockCounterClockwise,
  privacy: PhLockSimple,
  terms: PhScales,
  disclaimer: PhInfo,
};

const TAB_LABELS: Record<string, string> = {
  methodology: "Methodology",
  corrections: "Corrections",
  privacy: "Privacy",
  terms: "Terms",
  disclaimer: "Disclaimer",
};

const tabIcon = (slug: string) => TAB_ICONS[slug] ?? PhInfo;
const tabLabel = (entry: ContentPage) =>
  TAB_LABELS[entry.slug] ?? entry.eyebrow;
const isTrust = computed(() => props.kind === "trust");
const guideIndex = computed(() =>
  GUIDES.findIndex((entry) => entry.slug === props.page.slug),
);
const nextGuide = computed(() =>
  guideIndex.value >= 0 ? GUIDES[guideIndex.value + 1] : undefined,
);
const guideAction = computed(() =>
  props.page.slug === "reading-a-place-page"
    ? { href: "/places", label: "Open a place page" }
    : { href: "/", label: "Check a place" },
);
</script>

<template>
  <div class="doc-wrap">
    <nav v-if="isTrust" class="trust-tabs" aria-label="Trust and legal pages">
      <a
        v-for="entry in TRUST_PAGES"
        :key="entry.slug"
        class="trust-tab"
        :class="{ 'is-active': entry.slug === page.slug }"
        :href="entry.path"
        :aria-current="entry.slug === page.slug ? 'page' : undefined"
      >
        <component :is="tabIcon(entry.slug)" :size="16" aria-hidden="true" />
        {{ tabLabel(entry) }}
      </a>
    </nav>

    <article class="doc-card">
      <p v-if="isTrust" class="doc-eyebrow">{{ page.eyebrow }}</p>
      <h1 class="doc-title">{{ page.title }}</h1>
      <p class="doc-lede">{{ page.description }}</p>
      <p v-if="!isTrust" class="doc-byline">
        {{ page.readMinutes }} min read · Updated {{ page.updated }}
      </p>

      <section
        v-for="section in page.sections"
        :key="section.heading"
        class="doc-section"
      >
        <h2>{{ section.heading }}</h2>
        <p v-for="paragraph in section.paragraphs" :key="paragraph">
          {{ paragraph }}
        </p>
        <ul v-if="section.bullets">
          <li v-for="bullet in section.bullets" :key="bullet">{{ bullet }}</li>
        </ul>
        <slot name="section-extra" :section="section" />
      </section>

      <Callout v-if="!isTrust" variant="action">
        <p>
          <strong>Try it with your numbers.</strong> Enter a city and state or
          ZIP, your monthly budget, and your cash. Fields start empty unless
          saved numbers restore; grey numbers are examples only. Your budget and
          cash are not stored or logged.
        </p>
        <template #action>
          <a class="primary-link" :href="guideAction.href">
            {{ guideAction.label }}
          </a>
        </template>
      </Callout>
      <p v-if="!isTrust" class="content-cta guide-escape">
        <a v-if="nextGuide" :href="nextGuide.path">
          Next guide: {{ nextGuide.title }}
        </a>
        <a href="/guides">All guides</a>
        <a href="/methodology">How Culdei estimates cost</a>
      </p>

      <ul
        v-if="isTrust"
        class="source-chips doc-meta"
        aria-label="About this page"
      >
        <li class="chip-sand">
          <PhCalendarBlank :size="16" aria-hidden="true" />
          <span>{{ page.updated }}</span>
        </li>
        <li v-for="fact in page.meta" :key="fact">
          <PhArrowRight :size="16" aria-hidden="true" />
          <span>{{ fact }}</span>
        </li>
      </ul>

      <p v-if="isTrust" class="content-cta">
        <a class="primary-link" href="/">Check a place</a>
        <a href="/guides">Read the guides</a>
      </p>
    </article>
  </div>
</template>
