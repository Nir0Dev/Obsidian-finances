import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "Obsidian Finances", short_name: "Obsidian", lang: "es-AR",
    description: "Tus finanzas personales en un solo lugar.",
    start_url: "/dashboard", scope: "/", display: "standalone",
    background_color: "#151515", theme_color: "#151515",
    icons: [
      { src: "/obsidian-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/obsidian-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/obsidian-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
