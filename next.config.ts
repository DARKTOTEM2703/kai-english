import type { NextConfig } from "next";

export default {
  output: "standalone",
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" }],
      },
    ];
  },
} satisfies NextConfig;
