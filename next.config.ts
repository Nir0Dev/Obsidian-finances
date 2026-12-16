import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  serverExternalPackages: ["xlsx"],
  outputFileTracingIncludes: {
    "/*": ["./src/features/data-portability/finance-file-parser.mjs", "./node_modules/xlsx/**/*"],
  },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
