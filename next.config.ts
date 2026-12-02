import type { NextConfig } from "next";

// This calculator moved into the Prospect Analyzer (Sam, 2026-12-02). Every page on the old
// link forwards to the Analyzer's ROI page so there is only one ROI tool.
const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/:path*",
        destination: "https://cogent-prospect-analyzer.vercel.app/roi",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
