import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "OlivePace",
    short_name: "OlivePace",
    description: "Grow at your own pace.",
    start_url: "/today",
    scope: "/",
    display: "standalone",
    background_color: "#f6f8f2",
    theme_color: "#48652b",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
