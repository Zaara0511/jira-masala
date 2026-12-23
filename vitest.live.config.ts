import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Real-model checks (not part of `npm test`): `npx vitest run -c vitest.live.config.ts`.
 * They use the provider and key from .env.local and skip when there is none.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "tests/support/empty-module.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/live/**/*.test.ts"],
    setupFiles: ["tests/support/setup-env.ts"],
    testTimeout: 60_000,
  },
});
