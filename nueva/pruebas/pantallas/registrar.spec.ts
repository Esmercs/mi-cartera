import type { Page } from "@playwright/test";
import { ids, type Base } from "../base/arnes";
import { registro } from "../base/casos";
import { expect, test } from "./servidor";

const hoja = (page: Page) => page.getByRole("dialog", { name: "Registrar un gasto" });
const monto = (page: Page) => hoja(page).getByLabel("¿Cuánto?");
const concepto = (page: Page) => hoja(page).getByLabel("¿En qué?");
const elegir = (page: Page, nombre: string) => hoja(page).getByRole("radio", { name: nombre, exact: true }).check();
const guardar = (page: Page) => hoja(page).getByRole("button", { name: "Guardar" });
const aviso = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });
const gastos = (b: Base) => b.admin("select concept, total_amount, card_id, months, category, is_shared from card_expenses");

async function abrir(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Registrar un gasto" }).click();
  await expect(monto(page)).toBeFocused();
}

test.beforeEach(async ({ entrarComo }) => entrarComo("lalo"));

test("súper compartido con lo recordado: escribir, + y Guardar", async ({ page, b }) => {
  await page.goto("/");
  await page.evaluate(() => {
    (window as unknown as { toques: number }).toques = 0;
    addEventListener("pointerdown", () => (window as unknown as { toques: number }).toques++, true);
  });
  await page.getByRole("button", { name: "Registrar un gasto" }).click();
  await page.keyboard.type("850"); // el foco ya está en el monto
  await concepto(page).click();
  await page.keyboard.type("Súper");
  await guardar(page).click();
  await expect(aviso(page)).toContainText("Guardado: Súper, $850");
  await expect(hoja(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { toques: number }).toques)).toBeLessThanOrEqual(4);
  expect(await gastos(b)).toEqual([
    { concept: "Súper", total_amount: 850, card_id: ids.bbva, months: 1, category: "alimentacion", is_shared: true },
  ]);

  await aviso(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(aviso(page)).toContainText("Listo, quedó como estaba.");
  expect(await gastos(b)).toEqual([]);
});

test("la frase cambia con cada elección", async ({ page }) => {
  await abrir(page);
  const dice = (texto: string) => expect(hoja(page).getByText(texto, { exact: true })).toBeVisible();
  await monto(page).fill("850");
  await dice("Se suma a BBVA. Ale te debe $204, su 24%.");
  await elegir(page, "Mío");
  await dice("Se suma a BBVA. Solo lo ves tú.");
  await elegir(page, "Más adelante");
  await hoja(page).getByLabel("¿Para cuándo?").fill("2027-02-05");
  await dice("Aparecerá en la quincena del 31 de enero.");
  await elegir(page, "De los dos");
  await elegir(page, "A meses");
  await hoja(page).getByLabel("¿En cuántos pagos?").fill("12");
  await dice("Se suma a BBVA en 12 pagos de $70.83. Ale te debe $17 en cada uno.");
  await elegir(page, "Efectivo");
  await dice("Sale de tu efectivo. Ale te debe $204, su 24%.");
  await elegir(page, "Se repite");
  await dice("Se repite cada mes, el 15. Lo pagas tú y Ale te debe $204 cada vez.");
  await elegir(page, "Cada quien");
  await elegir(page, "Fin de mes");
  await dice("Se repite cada fin de mes. Tú pagas $646 y Ale $204.");
  await elegir(page, "De Ale");
  await dice("Sale de tu efectivo. Ale te debe todo: $850.");
  await elegir(page, "Diversión");
  await dice("Se descuenta de Diversión. Quedarían $3,150 de $4,000.");
});

test("solo ofrece lo que se puede", async ({ page }) => {
  await abrir(page);
  const opciones = async (grupo: string) => {
    const g = hoja(page).getByRole("group", { name: grupo });
    return Promise.all((await g.getByRole("radio").all()).map((r) => r.evaluate((e: HTMLInputElement) => e.labels![0].textContent)));
  };
  expect(await opciones("¿Con qué?")).toEqual(["BBVA", "BBVA débito", "Efectivo"]);
  expect(await opciones("¿De quién es?")).toEqual(["De los dos", "Mío", "De Ale", "Diversión"]);
  expect(await opciones("¿Cómo?")).toEqual(["Una vez", "A meses", "Se repite", "Más adelante"]);

  await elegir(page, "Efectivo");
  expect(await opciones("¿Cómo?")).toEqual(["Una vez", "Se repite", "Más adelante"]);
  await elegir(page, "Mío");
  expect(await opciones("¿Cómo?")).toEqual(["Una vez", "Se repite", "Más adelante"]);
  await elegir(page, "De Ale");
  await expect(hoja(page).getByRole("group", { name: "¿Cómo?" })).toHaveCount(0);
  await elegir(page, "Diversión");
  await expect(hoja(page).getByRole("group", { name: "¿Con qué?" })).toHaveCount(0);
  await expect(hoja(page).getByLabel("Categoría")).toHaveCount(0);
});

test("se repite, de los dos, con BBVA: no ofrece «cada quien»", async ({ page, b }) => {
  await abrir(page);
  await monto(page).fill("219");
  await concepto(page).fill("Netflix");
  await elegir(page, "Se repite");
  await expect(hoja(page).getByRole("group", { name: "¿Quién lo paga?" })).toHaveCount(0);
  await expect(hoja(page).getByRole("radio", { name: "Cada quien" })).toHaveCount(0);
  await guardar(page).click();
  await expect(hoja(page).getByText("Elige qué día la cobra la tarjeta.")).toBeVisible();
  await hoja(page).getByLabel("¿Qué día lo cobra BBVA?").fill("2026-12-20");
  await guardar(page).click();
  await expect(aviso(page)).toContainText("Guardado: Netflix");
  expect(await b.admin("select concept, card_id, paid_by, next_charge_date, category from recurring_expenses where concept = 'Netflix'")).toEqual([
    { concept: "Netflix", card_id: ids.bbva, paid_by: "lalo", next_charge_date: "2026-12-20", category: "suscripciones" },
  ]);
});

test("una compra con crédito dice cuándo se paga y se puede cambiar", async ({ page, b }) => {
  await abrir(page);
  await monto(page).fill("500");
  await concepto(page).fill("Libro");
  await expect(hoja(page).getByText("Se paga el 31 de diciembre.")).toBeVisible();
  await hoja(page).getByRole("button", { name: "Cambiar la fecha de pago" }).click();
  await hoja(page).getByLabel("¿Cuándo se paga?").fill("2027-01-15");
  await guardar(page).click();
  await expect(aviso(page)).toContainText("Guardado: Libro");
  expect(await b.admin("select due_period_date from card_expense_installments")).toEqual([{ due_period_date: "2027-01-30" }]);
});

test("«12,5» pide escribirlo como 1,250.50", async ({ page, b }) => {
  await abrir(page);
  await guardar(page).click();
  await expect(hoja(page).getByText("Escribe cuánto fue.")).toBeVisible();
  await monto(page).fill("12,5");
  await concepto(page).fill("Pan");
  await guardar(page).click();
  await expect(hoja(page).getByText("Escribe el monto así: 1,250.50")).toBeVisible();
  await expect(monto(page)).toBeFocused();
  expect(await gastos(b)).toEqual([]);
});

test("sin conexión: avisa, conserva todo y al reintentar guarda uno", async ({ page, context, b }) => {
  await abrir(page);
  await monto(page).fill("850");
  await concepto(page).fill("Súper");
  await elegir(page, "Efectivo");
  await context.setOffline(true);
  await guardar(page).click();
  await expect(hoja(page).getByRole("alert")).toHaveText("No hay conexión. No se guardó; lo que escribiste sigue aquí.");
  await expect(monto(page)).toHaveValue("850");
  await expect(concepto(page)).toHaveValue("Súper");
  await expect(hoja(page).getByRole("radio", { name: "Efectivo" })).toBeChecked();
  await context.setOffline(false);
  await guardar(page).click();
  await expect(aviso(page)).toContainText("Guardado: Súper");
  expect(await gastos(b)).toHaveLength(1);
});

test("si la respuesta se pierde, reintentar no lo guarda dos veces", async ({ page, b }) => {
  await abrir(page);
  await monto(page).fill("850");
  await concepto(page).fill("Súper");
  let perdidas = 0;
  await page.route("**/*", async (r) => {
    if (r.request().method() !== "POST" || perdidas) return r.continue();
    perdidas++;
    await r.fetch(); // llega al servidor, pero el teléfono no se entera
    await r.abort();
  });
  await guardar(page).click();
  await expect(hoja(page).getByRole("alert")).toBeVisible();
  expect(await gastos(b)).toHaveLength(1);
  await guardar(page).click();
  await expect(aviso(page)).toContainText("Guardado: Súper");
  expect(await gastos(b)).toHaveLength(1);
});

test("doble toque en Guardar: un solo registro", async ({ page, b }) => {
  await abrir(page);
  await monto(page).fill("850");
  await concepto(page).fill("Súper");
  await guardar(page).dblclick();
  await expect(aviso(page)).toContainText("Guardado: Súper");
  expect(await gastos(b)).toHaveLength(1);
});

test("Ale ve «De Lalo» y «De los dos»", async ({ page, entrarComo }) => {
  await entrarComo("ale");
  await abrir(page);
  await expect(hoja(page).getByRole("radio", { name: "De Lalo" })).toBeVisible();
  await expect(hoja(page).getByRole("radio", { name: "De los dos" })).toBeChecked();
  await expect(hoja(page).getByRole("radio", { name: "De Ale" })).toHaveCount(0);
  await monto(page).fill("100");
  await expect(hoja(page).getByText("Sale de tu efectivo. Lalo te debe $76, su 76%.")).toBeVisible();
});

test("recuerda la última tarjeta y de quién fue", async ({ page }) => {
  await abrir(page);
  await monto(page).fill("120");
  await concepto(page).fill("Café");
  await elegir(page, "BBVA débito");
  await elegir(page, "Mío");
  await guardar(page).click();
  await expect(aviso(page)).toContainText("Guardado: Café");
  await page.reload();
  await page.getByRole("button", { name: "Registrar un gasto" }).click();
  await expect(hoja(page).getByRole("radio", { name: "BBVA débito" })).toBeChecked();
  await expect(hoja(page).getByRole("radio", { name: "Mío" })).toBeChecked();
});

test("«Súper» sugiere Alimentación y se puede cambiar; después recuerda el cambio", async ({ page, b }) => {
  await abrir(page);
  await monto(page).fill("850");
  await concepto(page).fill("Súper");
  const categoria = hoja(page).getByLabel("Categoría");
  await expect(categoria.locator("option:checked")).toHaveText("Alimentación");
  await categoria.selectOption("Hogar");
  await guardar(page).click();
  await expect(aviso(page)).toContainText("Guardado: Súper");
  expect(await gastos(b)).toMatchObject([{ category: "hogar" }]);

  await page.getByRole("button", { name: "Registrar un gasto" }).click();
  await concepto(page).fill("sup");
  await hoja(page).getByRole("button", { name: "Súper", exact: true }).click();
  await expect(concepto(page)).toHaveValue("Súper");
  await expect(categoria.locator("option:checked")).toHaveText("Hogar");
});

test("al volver a la app se pone al día", async ({ page, hacer }) => {
  await page.goto("/");
  await expect(page.getByText("Están a mano")).toHaveCount(0);
  const antes = await page.getByRole("region", { name: "Toca pagar" }).textContent();
  await hacer.registrar(registro({ de: "mio", como: "mas_adelante", fecha_pago: "2026-12-20", concepto: "Regalo" }));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("button", { name: "Pagar Regalo" })).toBeVisible();
  expect(antes).not.toContain("Regalo");
});
