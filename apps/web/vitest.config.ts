import { defineConfig } from "vitest/config";

// Unit tests for the web app's pure modules. They run in Node: no DOM, no fake
// timers (the round host takes its clock and scheduler as parameters).
export default defineConfig({
  test: { include: ["test/**/*.test.ts"] },
});
