import type { Page } from "@playwright/test";
import { DIC } from "../base/ayudas";
import { BBVA, registro } from "../base/casos";
import { expect, test } from "./servidor";

const aviso = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });
const desglose = (page: Page) => page.getByRole("region", { name: "De dónde sale" });
const linea = (page: Page, que: string) => desglose(page).getByRole("listitem").filter({ hasText: que });

test("si Ale dio de más, ve la devolución y la marca cuando la recibe", async ({ page, entrarComo, hacer }) => {
  const luz = (await hacer.ver("lalo")).cuentas.find((c) => c.concepto === "Luz")!;
  await hacer.confirmar({ periodo: DIC, neto: luz.monto, lineas: [{ tipo: luz.tipo, id: luz.id }] });
  await hacer.pagarEsto("Luz", { monto: 300 });
  await entrarComo("ale");
  await page.goto("/nosotros");
  await expect(linea(page, "Devolución de Luz")).toContainText("$48");
  await page.getByRole("button", { name: "Lalo ya me dio Devolución de Luz, $48" }).click();
  await expect(aviso(page)).toContainText("Lalo te dio la devolución de Luz");
  await expect(linea(page, "Devolución de Luz")).toHaveCount(0);
});

test.describe("con el escenario de cuentas", () => {
  test.beforeEach(async ({ cuentas }) => cuentas());

  test("Lalo ve «Ale te debe $1,320» y el desglose con −$324", async ({ page, entrarComo }) => {
    await entrarComo("lalo");
    await page.goto("/nosotros");
    await expect(page.getByText("Ale te debe", { exact: true })).toBeVisible();
    await expect(page.getByText("$1,320", { exact: true })).toBeVisible();
    await expect(linea(page, "Renta")).toContainText("$1,440");
    await expect(linea(page, "Súper")).toContainText("$204");
    await expect(linea(page, "Gas, lo paga Ale")).toContainText("−$324");
  });

  test("en un celular angosto ninguna cantidad se parte en dos renglones", async ({ page, entrarComo, hacer }) => {
    await hacer.registrar(registro({ concepto: "Despensa de la semana", monto: 1240 }));
    await page.setViewportSize({ width: 320, height: 700 });
    await entrarComo("ale");
    await page.goto("/nosotros");
    await expect(linea(page, "Despensa de la semana")).toContainText("−$297.60");
    const renglones = await desglose(page)
      .getByText(/^−\$/)
      .evaluateAll((todas) =>
        todas.map((e) => {
          const texto = document.createRange();
          texto.selectNodeContents(e);
          return new Set([...texto.getClientRects()].map((r) => Math.round(r.top))).size;
        }),
      );
    expect(renglones.length).toBeGreaterThan(1);
    expect(renglones.every((n) => n === 1)).toBe(true);
  });

  test("«Ya me pagó» deja «Están a mano»; Deshacer lo regresa", async ({ page, entrarComo, hacer }) => {
    await entrarComo("lalo");
    await page.goto("/nosotros");
    await page.getByRole("button", { name: "Ya me pagó", exact: true }).click();
    await expect(page.getByText("Están a mano", { exact: true })).toBeVisible();
    await expect(aviso(page)).toContainText("Ale te pagó");
    expect((await hacer.ver("ale")).cuentas.every((c) => c.estado === "saldada")).toBe(true);
    await aviso(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(page.getByText("$1,320", { exact: true })).toBeVisible();
  });

  test("Ale ve que le debe a Lalo y no ve el botón para saldar todo", async ({ page, entrarComo }) => {
    await entrarComo("ale");
    await page.goto("/nosotros");
    await expect(page.getByText("Le debes a Lalo", { exact: true })).toBeVisible();
    await expect(page.getByText("$1,320", { exact: true })).toBeVisible();
    await expect(page.getByText("Lalo lo confirma cuando lo reciba.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Ya me pagó", exact: true })).toHaveCount(0);
  });

  test("Ale confirma solo la línea de Gas", async ({ page, entrarComo }) => {
    await entrarComo("ale");
    await page.goto("/nosotros");
    await expect(desglose(page).getByRole("button")).toHaveCount(1);
    await page.getByRole("button", { name: "Lalo ya me pagó Gas, $324" }).click();
    await expect(page.getByText("$1,644", { exact: true })).toBeVisible();
    await expect(aviso(page)).toContainText("Lalo te pagó Gas");
    await expect(linea(page, "Gas")).toHaveCount(0);
  });

  test("si las cuentas cambiaron mientras las veía, no salda y enseña las nuevas", async ({ page, entrarComo, hacer }) => {
    await entrarComo("lalo");
    await page.goto("/nosotros");
    await expect(page.getByText("$1,320", { exact: true })).toBeVisible();
    await hacer.registrar(registro({ concepto: "Pan", monto: 100 }));
    await page.getByRole("button", { name: "Ya me pagó", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Las cuentas cambiaron mientras las veías." })).toBeVisible();
    await expect(page.getByText("$1,344", { exact: true })).toBeVisible();
  });

  test("lo de BBVA sale en «Para la próxima quincena» y no suma", async ({ page, entrarComo, hacer }) => {
    await hacer.registrar(registro({ medio: BBVA, concepto: "Cortinas", monto: 1000 }));
    await entrarComo("lalo");
    await page.goto("/nosotros");
    await expect(page.getByText("$1,320", { exact: true })).toBeVisible();
    const proxima = page.getByRole("region", { name: "Para la próxima quincena" });
    await expect(proxima).toContainText("Cortinas");
    await expect(proxima).toContainText("$240");
    await expect(linea(page, "Cortinas")).toHaveCount(0);
  });

  test("una renta de enero sin saldar avisa en febrero y lleva a esa quincena", async ({ page, entrarComo, hacer, b }) => {
    await hacer.confirmar({ periodo: DIC, neto: 1320, lineas: null });
    await b.hoy("2027-02-16");
    await entrarComo("lalo");
    await page.goto("/nosotros");
    await page.getByRole("link", { name: "De quincenas anteriores: Ale te debe $1,116" }).click();
    await expect(page).toHaveURL("/nosotros?q=2027-01-30");
    await expect(page.getByText("$1,116", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Ya me pagó", exact: true }).click();
    await expect(page.getByText("Están a mano", { exact: true })).toBeVisible();
  });

  test("Diversión: «Quedan $2,600 de $4,000»; Ale cambia el presupuesto", async ({ page, entrarComo, hacer }) => {
    await hacer.registrar(registro({ de: "diversion", categoria: "diversion", concepto: "Cine", monto: 1400 }));
    await entrarComo("ale");
    await page.goto("/nosotros");
    await page.getByText("Quedan $2,600 de $4,000").click();
    const cine = page.getByRole("listitem").filter({ hasText: "Cine" });
    await expect(cine).toContainText("$1,400");
    await expect(cine).toContainText("Lalo");
    await page.getByRole("button", { name: "Cambiar el presupuesto" }).click();
    await page.getByLabel("¿Cuánto para esta quincena?").fill("1,200");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("Se pasaron por $200 de $1,200")).toBeVisible();
  });
});

test("otra cantidad en Luz: la parte de Ale se calcula sobre lo que costó", async ({ page, entrarComo, hacer }) => {
  await hacer.pagarEsto("Luz", { monto: 620 });
  await entrarComo("lalo");
  await page.goto("/nosotros");
  await expect(linea(page, "Luz")).toContainText("$148.80");
});

test("una deuda de antes se corrige o se quita desde su línea; la de una compra lleva a su tarjeta", async ({
  page,
  entrarComo,
  hacer,
  b,
}) => {
  await b.admin(
    `insert into inter_person_debts (creditor_id, debtor_id, concept, amount, due_date) values ($1, $2, 'Boletos', 500, '2026-12-15')`,
    [b.ids.lalo, b.ids.ale],
  );
  await hacer.registrar(registro({ medio: BBVA, concepto: "Cortinas", monto: 1000 }));
  await entrarComo("lalo");
  await page.goto("/nosotros");
  await page.getByRole("link", { name: "Boletos" }).click();
  await page.getByLabel("¿Cuánto te debe?").fill("450");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL("/nosotros");
  await expect(linea(page, "Boletos")).toContainText("$450");
  await page.getByRole("link", { name: "Boletos" }).click();
  await page.getByRole("button", { name: "Quitar esta deuda" }).click();
  await expect(page).toHaveURL("/nosotros");
  await expect(page.getByRole("link", { name: "Boletos" })).toHaveCount(0);
  await aviso(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(linea(page, "Boletos")).toContainText("$450");
  await page.getByRole("region", { name: "Para la próxima quincena" }).getByRole("link", { name: "Cortinas" }).click();
  await expect(page).toHaveURL(`/tarjetas/${b.ids.bbva}`);
});
