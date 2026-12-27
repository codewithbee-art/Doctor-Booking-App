import type { MetadataRoute } from "next";

/**
 * Next.js App Router robots.txt.
 * Served at /robots.txt.
 * Disallows crawlers from admin, cart, and receipt pages.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin/", "/cart", "/receipt"],
      },
    ],
    sitemap: "https://www.drbishnuacharya.com/sitemap.xml",
  };
}
