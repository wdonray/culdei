<script setup lang="ts">
// Sentry trigger (#236), ?confirm=1 only. Remove after verification.
const armed = useRoute().query.confirm === "1";
const go = () =>
  setTimeout(() => {
    throw new Error("CuldeiSentryTestError");
  });
</script>
<template>
  <button v-if="armed" type="button" @click="go">Throw test error</button>
</template>
