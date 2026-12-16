// Cada prueba de pantalla empieza con su base recién hecha. La app ya está corriendo
// (playwright.config.ts) y siempre lee la misma: nq_pantallas.
import { test as base } from "@playwright/test";
import { crearBase, ids, type Base } from "../base/arnes";
import { acciones } from "../base/ayudas";
import { registro } from "../base/casos";

export const BASE = "nq_pantallas";

interface Extras {
  b: Base;
  hacer: ReturnType<typeof acciones>;
  entrarComo(quien: "lalo" | "ale"): Promise<void>;
  /** El escenario de cuentas del plan: sin Luz y con un súper de $850 en efectivo, entre los dos. */
  cuentas(): Promise<void>;
}

export const test = base.extend<Extras>({
  b: async ({}, usar) => {
    const b = await crearBase({ nombre: BASE });
    await usar(b);
    await b.cerrar();
  },
  hacer: async ({ b }, usar) => usar(acciones(() => b)),
  cuentas: async ({ b, hacer }, usar) =>
    usar(async () => {
      await b.admin("update recurring_expenses set is_active = false where id = $1", [ids.luz]);
      await hacer.registrar(registro());
    }),
  entrarComo: async ({ context, baseURL, b }, usar) =>
    // Pide la base aunque la prueba no la use: sin ella, la app no tiene de dónde leer.
    usar(async (quien) => {
      if (b) await context.addCookies([{ name: "nq_persona", value: quien, url: baseURL! }]);
    }),
});
export { expect } from "@playwright/test";
