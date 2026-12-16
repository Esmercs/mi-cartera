import type { NextConfig } from "next";

// La carpeta de arriba es otra app, con su propio package-lock y su propio PostCSS.
// Sin fijar la raíz aquí, Next toma la de ella.
const raiz = import.meta.dirname;

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  outputFileTracingRoot: raiz,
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
