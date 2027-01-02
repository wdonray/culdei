/**
 * Version comparison, split from shared/releases.ts so the
 * refresh prompt in the main bundle does not pull the release
 * notes text with it (perf budget #139).
 */

/** Parse "v1.2.3" / "1.2.3" into [major, minor, patch], else null. */
export function parseVersion(
  input: unknown,
): readonly [number, number, number] | null {
  if (typeof input !== "string") return null;
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(input.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** True only when `candidate` is a valid version newer than `current`. */
export function isNewerVersion(current: unknown, candidate: unknown): boolean {
  const a = parseVersion(current);
  const b = parseVersion(candidate);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if ((b[i] as number) !== a[i]) return (b[i] as number) > (a[i] as number);
  }
  return false;
}
