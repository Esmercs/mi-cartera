import type { Page } from "@playwright/test";
import type { Movimiento } from "../../lib/datos/tipos";
import { BBVA, registro } from "../base/casos";
import { expect, test } from "./servidor";

const movimiento = (page: Page, que: string) => page.getByRole("listitem").filter({ has: page.getByText(que, { exact: true }) });
const aviso = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });

test.beforeEach(async ({ entrarComo }) => entrarComo("lalo"));

test("corregir 850 a 580 abre el + con los datos y deja uno", async ({ page, hacer, b }) => {
  await hacer.registrar(registro({ medio: BBVA, fecha: "2026-12-12" }));
  await page.goto("/mas");
  await page.getByRole("link", { name: "Movimientos" }).click();
  await movimiento(page, "Súper").getByRole("button", { name: "Corregir Súper" }).click();
  const hoja = page.getByRole("dialog", { name: "Corregir" });
  await expect(hoja.getByLabel("¿En qué?")).toHaveValue("Súper");
  await expect(hoja.getByRole("radio", { name: "BBVA", exact: true })).toBeChecked();
  await hoja.getByLabel("¿Cuánto?").fill("580");
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(aviso(page)).toContainText("Corregido: Súper, $580");
  expect(await b.admin("select total_amount, purchase_date from card_expenses")).toEqual([
    { total_amount: 580, purchase_date: "2026-12-12" },
  ]);
  await expect(movimiento(page, "$580").getByRole("button", { name: "Corregir Súper" })).toBeVisible();
  await expect(movimiento(page, "$850")).toContainText("Borrado");
});

test("borrar pide confirmar", async ({ page, hacer, b }) => {
  await hacer.registrar(registro());
  await page.goto("/movimientos");
  await page.getByRole("button", { name: "Borrar Súper" }).click();
  await page.getByRole("button", { name: "No", exact: true }).click();
  expect(await b.admin("select 1 from inter_person_debts")).toHaveLength(1);
  await page.getByRole("button", { name: "Borrar Súper" }).click();
  await page.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(movimiento(page, "Súper")).toContainText("Borrado");
  await expect(movimiento(page, "Súper").getByRole("button")).toHaveCount(0);
  expect(await b.admin("select 1 from inter_person_debts")).toHaveLength(0);
});

test("borrar una compra ya pagada dice qué deshacer primero", async ({ page, hacer }) => {
  await hacer.registrar(registro({ medio: BBVA, de: "mio", concepto: "Tenis", monto: 900, fecha_pago: "2026-12-16" }));
  await hacer.pagarEsto("Tenis");
  await page.goto("/movimientos");
  await page.getByRole("button", { name: "Borrar Tenis" }).click();
  await page.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Primero deshaz este movimiento: Pagaste BBVA." })).toBeVisible();

  await page.getByRole("button", { name: "Deshacer Pagaste BBVA" }).click();
  await expect(movimiento(page, "Pagaste BBVA")).toContainText("Deshecho");
  await page.getByRole("button", { name: "Borrar Tenis" }).click();
  await page.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(movimiento(page, "Tenis")).toContainText("Borrado");
});

test("sin movimientos lo dice", async ({ page }) => {
  await page.goto("/movimientos");
  await expect(page.getByText("Todavía no hay nada.")).toBeVisible();
});

test("si hay muchos, se piden más", async ({ page, hacer, b }) => {
  await hacer.registrar(registro());
  await b.admin(
    `insert into app_operations (id, owner_id, kind, summary, amount, payload, created_at)
       select gen_random_uuid(), $1, 'pagar', 'Pago ' || g, g, '{}', '2026-12-01'::timestamptz - g * interval '1 hour' from generate_series(1, 120) g`,
    [b.ids.lalo],
  );
  expect(await b.rpc<Movimiento[]>("lalo", "movimientos", { p_limite: 500 })).toHaveLength(121);
  await page.goto("/movimientos");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(50);
  await page.getByRole("link", { name: "Ver más" }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(100);
  await page.getByRole("link", { name: "Ver más" }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(121);
  await expect(page.getByRole("link", { name: "Ver más" })).toHaveCount(0);
});

test("cambiar el ingreso actualiza lo libre", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("$32,036", { exact: true })).toBeVisible(); // 38,000 − 4,560 − 700 − 380 − 324
  await page.goto("/mas");
  await expect(page.getByText("$38,000 por quincena")).toBeVisible();
  await page.getByRole("button", { name: "Cambiar tu ingreso" }).click();
  await page.getByLabel("¿Cuánto ganas al mes?").fill("80,000");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("$40,000 por quincena")).toBeVisible();
  await page.getByRole("link", { name: "Inicio" }).click();
  // Con 80,000 y 24,000 le toca 77%, sin decimales como en la app anterior: 40,000 − 4,620 − 700 − 385 − 328.27
  await expect(page.getByText("$33,966.73", { exact: true })).toBeVisible();
});

test("Más enlaza a la app anterior, deja salir y dice quién entró", async ({ page }) => {
  await page.goto("/mas");
  await expect(page.getByText("Entraste como Lalo")).toBeVisible();
  for (const [nombre, ruta] of [
    ["Gastos fijos", "gastos-fijos"],
    ["Proyectos", "proyectos"],
    ["Análisis", "analisis"],
  ]) {
    const enlace = page.getByRole("link", { name: `${nombre} (app anterior)` });
    await expect(enlace).toHaveAttribute("href", new RegExp(`/${ruta}$`));
    await expect(enlace).toHaveAttribute("target", "_blank");
  }
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL("/entrar");
});
