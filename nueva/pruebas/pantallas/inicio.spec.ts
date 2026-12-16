import type { Page } from "@playwright/test";
import type { Registro } from "../../lib/datos/tipos";
import { ids } from "../base/arnes";
import { BBVA, registro } from "../base/casos";
import { expect, test } from "./servidor";

const compra = (cambios: Partial<Registro>) => registro({ medio: BBVA, de: "mio", fecha_pago: "2026-12-16", ...cambios });
const pagar = (page: Page, que: string) => page.getByRole("button", { name: `Pagar ${que}` });
const falta = (page: Page) => page.getByRole("region", { name: "Toca pagar" });
const aviso = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });
const pagosDe = (b: { admin: <T>(sql: string, args?: unknown[]) => Promise<T[]> }, concepto: string) =>
  b.admin("select amount from period_payments where concept = $1", [concepto]);

test.describe("con el escenario de cuentas", () => {
  test.beforeEach(async ({ cuentas, entrarComo }) => {
    await cuentas();
    await entrarComo("lalo");
  });

  test("muestra lo libre, lo que falta y el neto", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("15 – 30 de diciembre");
    await expect(page.getByText("Te queda libre", { exact: true })).toBeVisible();
    await expect(page.getByText("$31,770", { exact: true })).toBeVisible();
    await expect(falta(page)).toContainText("$6,700");
    await expect(falta(page)).toContainText("incluye $1,440 de Ale");
    await expect(page.getByRole("link", { name: "Ale te debe $1,320" })).toHaveAttribute("href", "/nosotros");
  });

  test("desde un pago se llega a donde se puede ver o cambiar", async ({ page, hacer }) => {
    await hacer.registrar(compra({ concepto: "Libro", monto: 300 }));
    await page.goto("/");
    await page.getByRole("button", { name: "BBVA", exact: true }).click();
    await page.getByRole("link", { name: "Ver todo lo de BBVA" }).click();
    await expect(page).toHaveURL(`/tarjetas/${ids.bbva}`);
    // Ya ahí, el enlace sobra.
    await page.getByRole("button", { name: "BBVA", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver todo lo de BBVA" })).toHaveCount(0);
    await page.goto("/");
    await page.getByRole("button", { name: "Renta", exact: true }).click();
    await page.getByRole("link", { name: "Ver en Gastos fijos" }).click();
    await expect(page).toHaveURL("/fijos");
  });

  test("un toque paga y Deshacer lo regresa", async ({ page, b }) => {
    await page.goto("/");
    await pagar(page, "Renta").click();
    await expect(aviso(page)).toContainText("Pagado: Renta");
    await expect(falta(page)).toContainText("$700");
    await expect(pagar(page, "Renta")).toHaveCount(0);
    await expect(page.getByText("$31,770", { exact: true })).toBeVisible();
    expect(await pagosDe(b, "Renta")).toEqual([{ amount: 4560 }]);

    await aviso(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(falta(page)).toContainText("$6,700");
    await expect(aviso(page)).toContainText("Listo, quedó como estaba.");
    expect(await pagosDe(b, "Renta")).toEqual([]);
  });

  test("después de 8 segundos se deshace desde Pagado", async ({ page }) => {
    await page.goto("/");
    await pagar(page, "Renta").click();
    await expect(aviso(page)).toContainText("Pagado: Renta");
    await expect(aviso(page)).toHaveCount(0, { timeout: 12_000 });
    await page.getByText("Pagado", { exact: true }).click();
    await page.getByRole("button", { name: "Deshacer Renta" }).click();
    await expect(falta(page)).toContainText("$6,700");
  });

  test("doble toque rápido: un solo pago", async ({ page, b }) => {
    await page.goto("/");
    await pagar(page, "Renta").dblclick();
    await expect(aviso(page)).toContainText("Pagado: Renta");
    expect(await pagosDe(b, "Renta")).toHaveLength(1);
    expect(await b.admin("select 1 from app_operations where kind = 'pagar'")).toHaveLength(1);
  });

  test("si el servidor falla, el círculo regresa y avisa; al reintentar hay un solo pago", async ({ page, b }) => {
    await page.goto("/");
    const fallar = (r: import("@playwright/test").Route) =>
      r.request().method() === "POST" ? r.fulfill({ status: 500, body: "x" }) : r.continue();
    await page.route("**/*", fallar);
    await pagar(page, "Renta").click();
    await expect(page.getByRole("alert").filter({ hasText: "No se guardó. Vuelve a intentar en unos minutos." })).toBeVisible();
    await expect(pagar(page, "Renta")).toHaveAttribute("aria-pressed", "false");
    expect(await pagosDe(b, "Renta")).toEqual([]);

    await page.unroute("**/*", fallar);
    await pagar(page, "Renta").click();
    await expect(aviso(page)).toContainText("Pagado: Renta");
    expect(await pagosDe(b, "Renta")).toHaveLength(1);
  });

  test("sin conexión lo dice", async ({ page, context }) => {
    await page.goto("/");
    await context.setOffline(true);
    await pagar(page, "Renta").click();
    await expect(page.getByRole("alert").filter({ hasText: "No hay conexión." })).toBeVisible();
    await expect(pagar(page, "Renta")).toHaveAttribute("aria-pressed", "false");
  });

  test("si ya se pagó en otro teléfono, avisa y actualiza la lista", async ({ page, hacer }) => {
    await page.goto("/");
    await expect(falta(page)).toContainText("$6,700");
    await hacer.pagarEsto("Renta");
    await pagar(page, "Renta").click();
    await expect(page.getByRole("alert").filter({ hasText: "Eso ya estaba pagado. Actualicé la lista." })).toBeVisible();
    await expect(pagar(page, "Renta")).toHaveCount(0);
  });

  test("sin pendientes lo dice", async ({ page, hacer }) => {
    await hacer.pagarEsto("Renta");
    await hacer.pagarEsto("Internet");
    await page.goto("/");
    await expect(page.getByText("No queda nada por pagar en esta quincena.")).toBeVisible();
  });

  test("cambiar de quincena conserva la elegida al recargar", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Quincena siguiente" }).click();
    await expect(page).toHaveURL("/?q=2027-01-14");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("31 de diciembre – 14 de enero");
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("31 de diciembre – 14 de enero");
    await page.getByRole("link", { name: "Ir a la de hoy" }).click();
    await expect(page).toHaveURL("/");
    await page.getByRole("link", { name: "Quincena anterior" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("30 de noviembre – 14 de diciembre");
  });

  test("una quincena mal escrita en la dirección abre la de hoy", async ({ page }) => {
    for (const q of ["hola", "2026-13-45", "2026-02-30"]) {
      await page.goto(`/?q=${q}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("15 – 30 de diciembre");
    }
  });

  test("lo registrado antes sale sin deshacer", async ({ page, b }) => {
    await b.como(
      "lalo",
      `insert into period_payments (period_id, concept, amount, paid_at)
         select id, 'Tortas', 120, '2026-12-16' from periods where owner_id = $1 and period_date = '2026-12-30'`,
      [ids.lalo],
    );
    await page.goto("/");
    await page.getByText("Pagado", { exact: true }).click();
    const tortas = page.getByRole("listitem").filter({ hasText: "Tortas" });
    await expect(tortas).toContainText("Es de antes y no se puede deshacer");
    await expect(tortas.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Deshacer Súper" })).toBeVisible();
  });
});

test("pagar otra cantidad en Luz: «Este fue el total»", async ({ page, entrarComo, hacer }) => {
  await entrarComo("lalo");
  await page.goto("/");
  await page.getByRole("button", { name: "Luz", exact: true }).click();
  const hoja = page.getByRole("dialog", { name: "Luz" });
  const monto = hoja.getByLabel("¿Cuánto pagaste?");
  await expect(monto).toHaveValue("500");
  await expect(hoja.getByText("Este fue el total")).toHaveCount(0);

  await monto.fill("12,5");
  await hoja.getByRole("button", { name: /^Pagar/ }).click();
  await expect(hoja.getByText("Escribe el monto así: 1,250.50")).toBeVisible();

  await monto.fill("620");
  await expect(hoja.getByText("Este fue el total")).toBeVisible();
  await hoja.getByRole("button", { name: "Pagar $620" }).click();
  await expect(hoja).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Luz", exact: true })).toHaveCount(0);
  expect((await hacer.ver()).cuentas).toContainEqual(expect.objectContaining({ concepto: "Luz", monto: 148.8 }));
});

test("pagar una parte de la Luz deja pendiente el resto", async ({ page, entrarComo }) => {
  await entrarComo("lalo");
  await page.goto("/");
  await page.getByRole("button", { name: "Luz", exact: true }).click();
  const hoja = page.getByRole("dialog", { name: "Luz" });
  await hoja.getByLabel("¿Cuánto pagaste?").fill("200");
  await expect(hoja.getByRole("radio", { name: "Este fue el total" })).toBeChecked();
  await hoja.getByRole("radio", { name: "Falta una parte" }).check();
  await hoja.getByRole("button", { name: "Pagar $200" }).click();
  await expect(falta(page).getByRole("listitem").filter({ hasText: "Luz" })).toContainText("$300");
});

test("la fila BBVA se abre y deja pagar una sola compra", async ({ page, hacer, entrarComo }) => {
  await hacer.registrar(compra({ concepto: "Tenis", monto: 900 }));
  await hacer.registrar(compra({ concepto: "Libro", monto: 250 }));
  await entrarComo("lalo");
  await page.goto("/");
  await expect(pagar(page, "BBVA")).toHaveAccessibleName("Pagar BBVA, $1,150");
  await page.getByRole("button", { name: "BBVA", exact: true }).click();
  const hoja = page.getByRole("dialog", { name: "BBVA" });
  await expect(hoja).toContainText("Tenis");
  await hoja.getByRole("button", { name: "Pagar Libro" }).click();
  await expect(aviso(page)).toContainText("Pagado: Libro");
  await expect(pagar(page, "BBVA")).toHaveAccessibleName("Pagar BBVA, $900");
});

test("pagar de más a la tarjeta abona el resto", async ({ page, hacer, entrarComo, b }) => {
  await hacer.registrar(compra({ concepto: "Tenis", monto: 900 }));
  await entrarComo("lalo");
  await page.goto("/");
  await page.getByRole("button", { name: "BBVA", exact: true }).click();
  const hoja = page.getByRole("dialog", { name: "BBVA" });
  await hoja.getByLabel("¿Cuánto pagaste?").fill("1,000");
  await expect(hoja.getByText("Los $100 de más se abonan a BBVA.")).toBeVisible();
  await hoja.getByRole("button", { name: "Pagar $1,000" }).click();
  await expect(aviso(page)).toContainText("Pagado: BBVA");
  expect(await pagosDe(b, "Abono extra BBVA")).toEqual([{ amount: 100 }]);
});

test("la primera vez pregunta por los vencidos y no vuelve a preguntar", async ({ page, b, hacer, entrarComo }) => {
  await b.hoy("2026-12-01");
  await hacer.registrar(compra({ concepto: "Tenis", monto: 900, fecha_pago: "2026-12-05" }));
  await hacer.registrar(compra({ concepto: "Libro", monto: 250, fecha_pago: "2026-12-05" }));
  await b.hoy("2026-12-16");
  await entrarComo("lalo");
  await page.goto("/");

  const hoja = page.getByRole("dialog", { name: "¿Esto ya lo habías pagado?" });
  await hoja.getByRole("button", { name: "Tenis: ya lo había pagado" }).click();
  await expect(hoja.getByText("Tenis")).toHaveCount(0);
  await hoja.getByRole("button", { name: "Libro: sigue pendiente" }).click();
  await expect(hoja).toHaveCount(0);

  const bbva = falta(page).getByRole("listitem").filter({ hasText: "BBVA" });
  await expect(bbva).toContainText("$250");
  await expect(bbva).toContainText("Vencido");
  expect(await pagosDe(b, "Tenis")).toEqual([]);

  await page.reload();
  await expect(bbva).toContainText("Vencido");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test.describe("los vencidos, con el servidor lento o sin conexión", () => {
  const YA = { name: /ya lo había pagado$/ };
  test.beforeEach(async ({ b, hacer, entrarComo }) => {
    await b.hoy("2026-12-01");
    for (const concepto of ["Tenis", "Libro", "Lentes"]) {
      await hacer.registrar(compra({ concepto, monto: 100, fecha_pago: "2026-12-05" }));
    }
    await b.hoy("2026-12-16");
    await entrarComo("lalo");
  });
  const cerrados = (b: { admin: <T>(sql: string) => Promise<T[]> }) =>
    b.admin<{ n: number }>("select count(*)::int as n from app_operations where kind = 'cerrar_vencido'").then(([r]) => r.n);

  test("el toque se nota al instante y se puede seguir con los demás", async ({ page, b }) => {
    await page.goto("/");
    await page.route("**/*", async (r) => {
      if (r.request().method() === "POST") await new Promise((listo) => setTimeout(listo, 1_500));
      await r.continue();
    });
    const hoja = page.getByRole("dialog", { name: "¿Esto ya lo habías pagado?" });
    for (const quedan of [2, 1]) {
      await hoja.getByRole("button", YA).first().click();
      await expect(hoja.getByRole("button", YA)).toHaveCount(quedan, { timeout: 500 });
    }
    await hoja.getByRole("button", YA).click();
    await expect(hoja).toHaveCount(0, { timeout: 500 });
    expect(await cerrados(b)).toBeLessThan(3);

    await expect.poll(() => cerrados(b), { timeout: 15_000 }).toBe(3);
    await expect(falta(page)).not.toContainText("BBVA");
    await page.reload();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("si no se pudo guardar, vuelve con el aviso y se puede repetir", async ({ page, b }) => {
    await page.goto("/");
    let fallar = true;
    await page.route("**/*", (r) => (fallar && r.request().method() === "POST" ? r.abort() : r.continue()));
    const hoja = page.getByRole("dialog", { name: "¿Esto ya lo habías pagado?" });
    const tenis = hoja.getByRole("listitem").filter({ hasText: "Tenis" });
    await tenis.getByRole("button", YA).click();
    await expect(tenis.getByRole("alert")).toContainText("conexión");
    expect(await cerrados(b)).toBe(0);

    fallar = false;
    await tenis.getByRole("button", YA).click();
    await expect(tenis).toHaveCount(0);
    await expect.poll(() => cerrados(b)).toBe(1);
    await expect(hoja.getByRole("button", YA)).toHaveCount(2);
  });
});

test("algo vencido se puede cerrar después desde su detalle", async ({ page, b, hacer, entrarComo, context }) => {
  await context.addInitScript(() => localStorage.setItem("nq-vencidos-lalo", "si"));
  await b.hoy("2026-12-01");
  await hacer.registrar(compra({ concepto: "Tenis", monto: 900, fecha_pago: "2026-12-05" }));
  await b.hoy("2026-12-16");
  await entrarComo("lalo");
  await page.goto("/");
  await page.getByRole("button", { name: "BBVA", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya lo había pagado" }).click();
  await expect(page.getByRole("button", { name: "BBVA", exact: true })).toHaveCount(0);
});
