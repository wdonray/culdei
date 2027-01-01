import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      "~": fileURLToPath(new URL("./app", import.meta.url)),
      "#shared": fileURLToPath(new URL("./shared", import.meta.url)),
    },
  },
  test: {
    environment: "happy-dom",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text"],
      // Backend/shared only: Nitro route handlers and Vue are
      // covered by Playwright e2e, not unit coverage (#131).
      include: ["server/utils/**", "shared/**"],
      // Floors sit just under current coverage (92/85/96/93) so a
      // regression fails CI without inviting filler tests.
      thresholds: { statements: 90, branches: 82, functions: 94, lines: 90 },
    },
  },
});
