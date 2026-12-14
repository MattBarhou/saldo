/** @type {import('next').NextConfig} */
const nextConfig = {
  // Development request URLs can contain merchant searches and account IDs.
  logging: { incomingRequests: false },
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
