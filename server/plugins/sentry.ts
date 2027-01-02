import { createSentryReporter } from "#shared/sentry";

/**
 * Server error reporting (#236). Env-gated: without
 * NUXT_SENTRY_DSN nothing is sent. Scrubbed, capped per server
 * boot, deduped; the request URL reduces to a route class inside
 * buildErrorReport, so slugs, queries, and finance data in a URL
 * never reach Sentry.
 */
export default defineNitroPlugin((nitroApp) => {
  const config = useRuntimeConfig();
  if (!config.sentryDsn) return;
  const report = createSentryReporter(
    {
      dsn: config.sentryDsn || undefined,
      release: config.release || config.public.version,
      environment: import.meta.dev ? "development" : "production",
      maxEvents: 20,
    },
    (url, headers, body) => {
      void fetch(url, { method: "POST", headers, body }).catch(() => undefined);
    },
  );
  nitroApp.hooks.hook("error", (error, context) => {
    const event = (context as { event?: { path?: string } } | undefined)?.event;
    report({ error, url: event?.path });
  });
});
