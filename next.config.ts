import type { NextConfig } from "next";

const config: NextConfig = {
  headers: async () => [{
    source: "/:path*",
    headers: [
      // No other site may show the Allow or the Place order button inside its own page and trick people into pressing it.
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      // The address of a group order lets people in, so it is not passed on to other sites.
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ],
  }],
  devIndicators: false, // The badge covers the message box in `npm run dev`.
  // PGlite ships a WASM build of Postgres, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // Read from disk at runtime when an empty local database is prepared.
  outputFileTracingIncludes: { "/**": ["./data/*.json", "./drizzle/**/*"] },
};

export default config;
