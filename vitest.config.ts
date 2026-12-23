import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "", PGLITE_DIR: "memory://" }, testTimeout: 30_000, hookTimeout: 60_000 },
});
