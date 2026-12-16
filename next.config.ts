import type { NextConfig } from "next";

const localSupabase =
  (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:55021")
    .trim()
    .replace(/\/$/, "") || "http://127.0.0.1:55021";

const nextConfig: NextConfig = {
  // Production Docker / VPS images use the traced standalone server.
  output: "standalone",
  // Unset in normal dev and production. A second local server can set it to avoid sharing .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Local acceptance uses http://127.0.0.1:PORT while `next dev` binds as localhost.
  // LAN IP lets teammates open the stand without Next blocking cross-origin assets.
  allowedDevOrigins: ["127.0.0.1", "localhost", "10.39.138.181"],
  // Same-origin Auth/REST proxy: browser → :3078/supabase-api → local Kong.
  // Needed because runtimePublicConfig adapts loopback Supabase URL to /supabase-api.
  async rewrites() {
    return [
      {
        source: "/supabase-api/:path*",
        destination: `${localSupabase}/:path*`,
      },
      {
        // Host-mounted design pack assets (outside the universal image).
        source: "/_dc_design/:path*",
        destination: "/api/design/file/:path*",
      },
    ];
  },
};

export default nextConfig;
