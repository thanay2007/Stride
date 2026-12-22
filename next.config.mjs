export default {
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: [
    "gltf-validator",
    "pg",
    "@neondatabase/serverless",
    "@gltf-transform/core",
  ],
  agentRules: false,

  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};
