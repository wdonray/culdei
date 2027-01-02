import { createSentryReporter } from "#shared/sentry";

/**
 * Browser error reporting (#236). Env-gated: without
 * NUXT_PUBLIC_SENTRY_DSN nothing is captured or sent, and the
 * same-origin reporter (#129) is the only one running. Reports are
 * scrubbed (shared/observability.ts), capped per page load,
 * deduped, sampled, and honor Do Not Track / Global Privacy
 * Control. No tracing, no replay, no user, no finance data.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const config = useRuntimeConfig();
  if (!config.public.sentryDsn) return;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  const report = createSentryReporter(
    {
      dsn: config.public.sentryDsn || undefined,
      release: config.public.version,
      environment: import.meta.dev ? "development" : "production",
      sampleRate: config.public.sentrySampleRate,
      maxEvents: 5,
      optedOut: nav.doNotTrack === "1" || nav.globalPrivacyControl === true,
    },
    (url, headers, body) => {
      void fetch(url, {
        method: "POST",
        headers,
        body,
        keepalive: true,
      }).catch(() => undefined);
    },
  );
  const send = (error: unknown) => report({ error, url: window.location.href });

  window.addEventListener("error", (event) =>
    send(event.error ?? event.message),
  );
  window.addEventListener("unhandledrejection", (event) => send(event.reason));
  const previous = nuxtApp.vueApp.config.errorHandler;
  nuxtApp.vueApp.config.errorHandler = (error, instance, info) => {
    send(error);
    previous?.(error, instance, info);
  };
});
