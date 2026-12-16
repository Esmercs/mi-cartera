import { defineConfig, devices } from "@playwright/test";

// Todas las pruebas comparten una app y una base, así que van de una en una.
const PUERTO = 3111;

export default defineConfig({
  testDir: "pruebas/pantallas",
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 6_000 },
  reporter: "list",
  use: {
    ...devices["Pixel 7"],
    channel: "chrome", // el que ya está instalado, con un perfil vacío
    viewport: { width: 390, height: 844 },
    baseURL: `http://localhost:${PUERTO}`,
    locale: "es-MX",
    actionTimeout: 6_000,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx next dev --hostname localhost --port ${PUERTO}`,
    url: `http://localhost:${PUERTO}/manifest.webmanifest`,
    env: { NQ_PRUEBA_DB: "postgres://localhost:5432/nq_pantallas" },
  },
});
