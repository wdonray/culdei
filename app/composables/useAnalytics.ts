import {
  createAnalyticsTransport,
  type AnalyticsEventName,
} from "#shared/observability";

/**
 * Client analytics (#129). Disabled by default: no endpoint is
 * configured in the repo, and DNT/GPC opt-outs are honored even
 * when one is. Enabling requires the privacy-copy update and
 * Donray approval in docs/backend/observability.md. Events carry
 * enum props only; see shared/observability.ts for the taxonomy.
 */
let transport: ((input: unknown) => boolean) | null = null;

function getTransport(): (input: unknown) => boolean {
  if (transport) return transport;
  const config = useRuntimeConfig();
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  transport = createAnalyticsTransport(
    {
      enabled: config.public.analyticsEnabled,
      endpoint: config.public.analyticsEndpoint || undefined,
      doNotTrack: nav?.doNotTrack === "1",
      globalPrivacyControl:
        (nav as { globalPrivacyControl?: boolean } | undefined)
          ?.globalPrivacyControl === true,
    },
    (endpoint, body) => {
      if (nav && typeof nav.sendBeacon === "function") {
        nav.sendBeacon(
          endpoint,
          new Blob([body], { type: "application/json" }),
        );
      } else {
        void fetch(endpoint, {
          method: "POST",
          body,
          keepalive: true,
          headers: { "content-type": "application/json" },
        }).catch(() => undefined);
      }
    },
  );
  return transport;
}

export function track(
  event: AnalyticsEventName,
  props: Record<string, string>,
): void {
  if (typeof window === "undefined") return;
  getTransport()({ event, props });
}
