import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@yourcmr/db"],
  experimental: {
    serverActions: {
      // Multipart uploads include the file plus a little form overhead.
      bodySizeLimit: "52mb",
    },
  },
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
