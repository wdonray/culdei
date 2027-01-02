import { isNewerVersion } from "#shared/version";

/**
 * Refresh-prompt logic (#234). The page carries its baked version;
 * /api/version reports the deployed one, never cached. A prompt
 * shows only for a strictly newer deployed version that the user
 * has not already dismissed this session. Same, older, malformed,
 * or unreachable: silence. Nothing here reloads anything.
 */

export const DISMISSED_KEY = "culdei-update-dismissed";

export function shouldPromptUpdate(input: {
  bakedVersion: unknown;
  deployedVersion: unknown;
  dismissedVersion?: string | null;
}): boolean {
  if (!isNewerVersion(input.bakedVersion, input.deployedVersion)) {
    return false;
  }
  return input.dismissedVersion !== input.deployedVersion;
}

export async function fetchDeployedVersion(
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const response = await fetchFn("/api/version", {
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { version?: unknown };
    return typeof data.version === "string" ? data.version : null;
  } catch {
    return null;
  }
}
