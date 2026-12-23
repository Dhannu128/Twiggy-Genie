import type { NextConfig } from "next";

const config: NextConfig = {
  // No other site may show the Allow button inside its own page and trick people into pressing it.
  headers: async () => [{ source: "/oauth/authorize", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" }] }],
  devIndicators: false, // The badge covers the message box in `npm run dev`.
  // PGlite ships a WASM build of Postgres, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // Read from disk at runtime when an empty local database is prepared.
  outputFileTracingIncludes: { "/**": ["./data/*.json", "./drizzle/**/*"] },
};

export default config;
