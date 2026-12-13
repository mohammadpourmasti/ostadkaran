import type { NextConfig } from "next";

// One address per page: "www." is sent to the main host with a permanent redirect, so search engines never see two
// copies of the site. Only active when NEXT_PUBLIC_SITE_URL is a real (non-localhost, non-www) host.
function wwwRedirects(): { source: string; has: { type: "host"; value: string }[]; destination: string; permanent: true }[] {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  if (!raw) return [];
  try {
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname.endsWith(".localhost");
    if (local || url.hostname.startsWith("www.")) return [];
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: `www.${url.hostname}` }],
        destination: `${url.origin}/:path*`,
        permanent: true,
      },
    ];
  } catch {
    return [];
  }
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Pages generated at runtime are kept in memory, not written to disk (see the handler for why).
  cacheHandler: require.resolve("./page-cache-handler.js"),
  async redirects() {
    return wwwRedirects();
  },
  images: {
    // Serve modern formats; the large PNG/JPG originals in /public are converted on demand.
    formats: ["image/avif", "image/webp"],
  },
  // No Content-Security-Policy yet: it must be written against the real third-party dependencies (fonts are
  // self-hosted by next/font, but inline JSON-LD and Next's own inline scripts need nonces or hashes). Add it
  // once measured in report-only mode. HSTS is left to the hosting layer (set it at Vercel/nginx/Cloudflare).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // The site uses none of these browser features; deny them so an injected script cannot either.
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
