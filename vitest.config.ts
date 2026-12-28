import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against the package sources, so a stale dist/ can never hide a failure.
const alias = ["format", "spec", "sql", "codegen", "cli"].map((name) => ({
  find: new RegExp(`^@srv/${name}$`),
  replacement: fileURLToPath(new URL(`./packages/srv-${name}/src/index.ts`, import.meta.url)),
}));

export default defineConfig({
  resolve: { alias },
  test: {
    include: ["packages/*/test/**/*.test.ts", "examples/*/test/**/*.test.ts"],
    environment: "node",
    testTimeout: 15000,
  },
});
