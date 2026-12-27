import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // exceljs is server-only and large; keep it out of the bundle graph
  serverExternalPackages: ["exceljs"],
  experimental: {
    /* A page you just left opens again at once. Saving anything clears this. */
    staleTimes: { dynamic: 20, static: 30 },
    // CSV/XLSX checklist imports go through a server action
    serverActions: { bodySizeLimit: "10mb" },
  },
  /* The portal's two modules are /dashboard and /bridge; Bridge pages keep
     their existing addresses so links already sent to people still work. */
  async redirects() {
    return [
      { source: "/bridge", destination: "/engagements", permanent: false },
      { source: "/bridge/:id", destination: "/engagements/:id", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
