import {
  createAnalyticsTransport,
  type AnalyticsEventName,
} from "#shared/observability";

/**
 * Client analytics (#129). Enabled Jan 2, 2027 with Donray
 * approval: same-origin `/api/analytics`, no third-party tracker,
 * DNT/GPC opt-outs honored client-side and again on the server.
 * Events carry enum props only; see shared/observability.ts for
 * the taxonomy and docs/backend/observability.md for the design.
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
