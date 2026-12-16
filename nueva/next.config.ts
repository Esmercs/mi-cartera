import type { NextConfig } from "next";
import { modoDePrueba } from "./lib/datos/modo";

// Si alguien deja puesta la base de prueba donde no debe, la app no arranca.
modoDePrueba();

// La carpeta de arriba es otra app, con su propio package-lock y su propio PostCSS.
// Sin fijar la raíz aquí, Next toma la de ella.
const raiz = import.meta.dirname;

const nextConfig: NextConfig = {
  outputFileTracingRoot: raiz,
  devIndicators: false,
  turbopack: {
    root: raiz,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
