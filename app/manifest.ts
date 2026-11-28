import type { MetadataRoute } from "next";

// Permite instalar o sistema na tela inicial como aplicativo (e, no iPhone,
// e o que libera os avisos no celular).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Studio Realçar",
    short_name: "Realçar",
    description: "Gestão do Studio Realçar",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#7c3aed",
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon.png", sizes: "192x192", type: "image/png", purpose: "any" },
    ],
  };
}
