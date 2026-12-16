import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["lib/**/*.test.ts", "pruebas/base/**/*.test.ts"],
    // Cada archivo de pruebas/base crea su propia base de datos.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
