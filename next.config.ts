import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false, // The badge covers the message box in `npm run dev`.
  // PGlite ships a WASM build of Postgres, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // Read from disk at runtime when an empty local database is prepared.
  outputFileTracingIncludes: { "/**": ["./data/*.json", "./drizzle/**/*"] },
};

export default config;
