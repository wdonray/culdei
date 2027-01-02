<script setup lang="ts">
import {
  DISMISSED_KEY,
  fetchDeployedVersion,
  shouldPromptUpdate,
} from "~/composables/updateCheck";

/**
 * "A new version is available" (#234). Fixed overlay, so showing
 * it shifts nothing. It never reloads on its own and never steals
 * focus; Refresh is the user's choice, Later dismisses this
 * version for the session. Saved inputs live in localStorage and
 * restore after a refresh.
 */
const config = useRuntimeConfig();
const deployed = ref<string | null>(null);
const visible = computed(() =>
  shouldPromptUpdate({
    bakedVersion: config.public.version,
    deployedVersion: deployed.value,
    dismissedVersion: dismissed.value,
  }),
);
const dismissed = ref<string | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;

async function check(): Promise<void> {
  const version = await fetchDeployedVersion();
  if (version) deployed.value = version;
}

function later(): void {
  dismissed.value = deployed.value;
  try {
    if (deployed.value) sessionStorage.setItem(DISMISSED_KEY, deployed.value);
  } catch {
    // Blocked storage: dismissal still holds for this page.
  }
}

function refresh(): void {
  window.location.reload();
}

onMounted(() => {
  try {
    dismissed.value = sessionStorage.getItem(DISMISSED_KEY);
  } catch {
    dismissed.value = null;
  }
  void check();
  timer = setInterval(() => void check(), 15 * 60 * 1000);
  window.addEventListener("focus", check);
});

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
  window.removeEventListener("focus", check);
});
</script>

<template>
  <div v-if="visible" class="update-prompt" role="status">
    <p class="update-prompt-text">
      <strong>A new version of Culdei is available.</strong>
      Your saved numbers stay saved after refreshing.
    </p>
    <div class="update-prompt-actions">
      <button type="button" class="update-refresh" @click="refresh">
        Refresh
      </button>
      <button type="button" class="update-later" @click="later">Later</button>
    </div>
  </div>
</template>
