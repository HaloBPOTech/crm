import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@yourcmr/db"],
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
