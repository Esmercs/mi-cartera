// Cada prueba de pantalla empieza con su base recién hecha. La app ya está corriendo
// (playwright.config.ts) y siempre lee la misma: nq_pantallas.
import { test as base } from "@playwright/test";
import { crearBase, type Base } from "../base/arnes";
import { acciones } from "../base/ayudas";

export const BASE = "nq_pantallas";

interface Extras {
  b: Base;
  hacer: ReturnType<typeof acciones>;
  entrarComo(quien: "lalo" | "ale"): Promise<void>;
}

export const test = base.extend<Extras>({
  b: async ({}, usar) => {
    const b = await crearBase({ nombre: BASE });
    await usar(b);
    await b.cerrar();
  },
  hacer: async ({ b }, usar) => usar(acciones(() => b)),
  entrarComo: async ({ context, baseURL }, usar) =>
    usar((quien) => context.addCookies([{ name: "nq_persona", value: quien, url: baseURL! }])),
});
export { expect } from "@playwright/test";
