import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  /* API dùng cùng host với giao diện; Next proxy sang backend bên trong Docker. */
  experimental: {
    proxyClientMaxBodySize: "500mb",
    proxyTimeout: 120_000,
  },
  async rewrites() {
    const apiTarget = process.env.API_INTERNAL_URL || "http://localhost:3001/api";
    return [{ source: "/api/:path*", destination: `${apiTarget}/:path*` }];
  },
  cacheComponents: false,
  partialPrefetching: false,
  devIndicators: false,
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
