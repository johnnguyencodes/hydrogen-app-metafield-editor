import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // There are no tests yet; drop this once the first one lands
    passWithNoTests: true,
  },
});
