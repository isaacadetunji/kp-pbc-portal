import type { MetadataRoute } from "next";
import { getBrand } from "@/lib/settings";

/** Lets people add the portal to their phone's home screen, where it opens full screen. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const brand = await getBrand();
  return {
    id: "/", start_url: "/", scope: "/", display: "standalone",
    name: brand.portal_name, short_name: brand.product_short || "Bridge",
    description: `${brand.firm_name} secure client information request portal`,
    background_color: "#eef2f7", theme_color: brand.primary,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
