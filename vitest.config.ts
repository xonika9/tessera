import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/test/**/*.test.ts", "scripts/**/*.test.ts"],
    environment: "node",
  },
});
