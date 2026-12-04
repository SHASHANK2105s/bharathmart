import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // The database-backed suites are opt-in (npm run test:integration); they also
    // skip themselves unless RUN_INTEGRATION=1, this just keeps them out of `npm test`.
    exclude: ["tests/integration/**", "node_modules/**"],
  },
});


