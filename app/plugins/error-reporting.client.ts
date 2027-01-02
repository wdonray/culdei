import { buildClientErrorReport, createReportCap } from "#shared/observability";

/**
 * Client error reporting (#129, enabled Jan 2, 2027 with Donray
 * approval). No Sentry account exists, so reports go same-origin
 * to `/api/errors` and land in the server log only. Each report is
 * error type, scrubbed message, and route class: no stack, URL
 * slug or query, user agent, or identifier.
 *
 * DNT/GPC opt-outs disable reporting entirely, matching analytics.
 * At most 5 reports per session, and the same error object is
 * never reported twice (a Vue error can surface through both the
 * Vue handler and the window handler). Reporting never throws and
 * never changes what the visitor sees: the previous Vue error
 * handler still runs, and after Nuxt suspense resolves (when Nuxt
 * would clear its default handler) the wrapper falls back to the
 * browser console behavior it replaced.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.doNotTrack === "1" || nav.globalPrivacyControl === true) return;

  const admit = createReportCap(5);
  const seen = new WeakSet<object>();

  function report(error: unknown): void {
    try {
      if (typeof error === "object" && error !== null) {
        if (seen.has(error)) return;
        seen.add(error);
      }
      if (!admit()) return;
      const body = JSON.stringify(
        buildClientErrorReport(error, window.location.pathname),
      );
      if (typeof nav.sendBeacon === "function") {
        nav.sendBeacon(
          "/api/errors",
          new Blob([body], { type: "application/json" }),
        );
      } else {
        void fetch("/api/errors", {
          method: "POST",
          body,
          keepalive: true,
          headers: { "content-type": "application/json" },
        }).catch(() => undefined);
      }
    } catch {
      // Reporting must never break the page it reports on.
    }
  }

  const previous = nuxtApp.vueApp.config.errorHandler;
  type VueErrorHandler = NonNullable<typeof previous>;
  const handler: VueErrorHandler = (error, target, info) => {
    report(error);
    if (previous) {
      previous(error, target, info);
    } else {
      console.error(error);
    }
  };
  nuxtApp.vueApp.config.errorHandler = handler;
  // Nuxt clears its default handler once suspense resolves; keep
  // reporting after that point without keeping Nuxt's pre-resolve
  // error-page behavior for every later component error.
  nuxtApp.hook("app:suspense:resolve", () => {
    if (nuxtApp.vueApp.config.errorHandler === handler) {
      nuxtApp.vueApp.config.errorHandler = (error) => {
        report(error);
        console.error(error);
      };
    }
  });

  window.addEventListener("error", (event) => {
    report(event.error ?? event.message);
  });
  window.addEventListener("unhandledrejection", (event) => {
    report(event.reason);
  });
});
