import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Kai English",
    short_name: "Kai",
    description: "Platica en inglés con Kai: te escucha, te corrige y te acompaña.",
    lang: "es",
    start_url: "/",
    display: "standalone",
    background_color: "#12203a",
    theme_color: "#12203a",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
