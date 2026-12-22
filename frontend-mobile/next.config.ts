import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* API dùng cùng host với giao diện; Next proxy sang backend bên trong Docker. */
  allowedDevOrigins: ["192.168.50.119", "192.168.50.231", "192.168.93.1", "192.168.244.1", "*.local"],
  devIndicators: false,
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
