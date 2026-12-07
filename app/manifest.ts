import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Accountable",
    short_name: "Accountable",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0b0f12",
    theme_color: "#0b0f12",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
