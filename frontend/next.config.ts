import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  async redirects() {
    // Addresses follow the breadcrumbs. The old ones keep working for bookmarks and shared links.
    // "cards" is the all-cards page, not a lecture id.
    const lectureId = ":lectureId((?!cards$)[^/]+)";
    const moved: [string, string][] = [
      ["/professor", "/lectures"],
      ["/p/:lectureId", "/lectures/:lectureId/live"],
      ["/p/:lectureId/present", "/lectures/:lectureId/present"],
      ["/summary/:lectureId", "/lectures/:lectureId/results"],
      ["/brief/:lectureId", "/lectures/:lectureId/recommendations"],
      ["/cohort/:courseId", "/courses/:courseId/memory"],
      ["/replay/:lectureId", "/materials/:lectureId/review"],
      [`/materials/${lectureId}`, "/materials/:lectureId/cards"],
      ["/gapcards", "/materials"],
      [`/gapcards/${lectureId}`, "/materials/:lectureId/cards"],
    ];
    return moved.map(([source, destination]) => ({ source, destination, permanent: false }));
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), geolocation=(), microphone=(), payment=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
