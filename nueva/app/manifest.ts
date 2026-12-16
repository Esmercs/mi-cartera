import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nuestra Quincena",
    short_name: "Quincena",
    description: "Lo que falta por pagar, lo que queda libre y lo que se deben.",
    lang: "es-MX",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f9f6",
    theme_color: "#f6f9f6",
    icons: [
      { src: "/icono-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icono-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icono-mascara-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
