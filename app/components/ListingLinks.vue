<script setup lang="ts">
import {
  NEW_TAB_WARNING,
  OUTBOUND_LINK_REL,
  renderableListingLinks,
} from "#shared/trust-contracts";

// Zero-link fallback: renders nothing if no listing link is allowed.
// Every renderable rule shows as plain text with its attribution.
const listingLinks = renderableListingLinks();
</script>

<template>
  <p v-if="listingLinks.length > 0" class="share-note listing-links">
    Culdei does not list homes.
    <span v-for="link in listingLinks" :key="link.id" class="listing-link">
      <template v-if="link.prefix">{{ link.prefix + " " }}</template><a
        :href="link.url"
        target="_blank"
        :rel="OUTBOUND_LINK_REL"
        >{{ link.label }}<span class="sr-only"> {{ NEW_TAB_WARNING }}</span></a
      >{{ (link.attribution.startsWith(":") ? "" : ". ") + link.attribution }}
    </span>
  </p>
</template>
