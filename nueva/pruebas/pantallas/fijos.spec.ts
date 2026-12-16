import type { Page } from "@playwright/test";
import { expect, test } from "./servidor";

const aviso = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });
const hoja = (page: Page) => page.getByRole("dialog");
test.beforeEach(async ({ entrarComo, page }) => {
  await entrarComo("lalo");
  await page.goto("/mas");
  await page.getByRole("link", { name: "Gastos fijos" }).click();
});

test("dice cuánto cuestan al mes y separa los de los dos", async ({ page }) => {
  await expect(page.getByText("Te cuestan al mes")).toBeVisible();
  await expect(page.getByText("$5,774", { exact: true })).toBeVisible(); // 4,560 + 324 + 700 + 380 ÷ 2
  const dos = page.getByRole("region", { name: "De los dos" });
  await expect(dos.getByRole("listitem").filter({ hasText: "Renta" })).toContainText("Cada mes, el 15. Lo pagas tú. Tu parte: $4,560.");
  await expect(dos.getByRole("listitem").filter({ hasText: "Luz" })).toContainText("Cada dos meses, sigue el 20 de diciembre.");
  await expect(page.getByRole("region", { name: "Tuyos" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText("Secreto")).toHaveCount(0);
});

test("se cambia el monto y el día, y se deshace", async ({ page, hacer }) => {
  await page.getByRole("button", { name: "Internet", exact: true }).click();
  await expect(hoja(page).getByRole("heading", { name: "Cambiar Internet" })).toBeVisible();
  await expect(hoja(page).getByRole("group", { name: "¿Cómo?" })).toHaveCount(0);
  await expect(hoja(page).getByRole("radio", { name: "Diversión" })).toHaveCount(0);
  await hoja(page).getByLabel("¿Cuánto?").fill("800");
  await hoja(page).getByRole("radio", { name: "Fin de mes" }).check();
  await hoja(page).getByRole("button", { name: "Guardar" }).click();
  await expect(aviso(page)).toContainText("Cambiaste Internet");
  const internet = page.getByRole("listitem").filter({ hasText: "Internet" });
  await expect(internet).toContainText("$800");
  await expect(internet).toContainText("Cada fin de mes");
  expect((await hacer.ver("lalo")).pendientes.map((p) => p.concepto)).not.toContain("Internet");
  await aviso(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(internet).toContainText("$700");
});

test("se quita y se deshace", async ({ page }) => {
  await page.getByRole("button", { name: "Internet", exact: true }).click();
  await hoja(page).getByRole("button", { name: "Quitar este gasto" }).click();
  await expect(aviso(page)).toContainText("Quitaste Internet");
  await expect(page.getByText("$5,074", { exact: true })).toBeVisible();
  await aviso(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(page.getByText("$5,774", { exact: true })).toBeVisible();
});

test("el que paga la otra persona no se toca", async ({ page }) => {
  const gas = page.getByRole("listitem").filter({ has: page.getByText("Gas", { exact: true }) });
  await expect(gas).toContainText("Lo paga Ale");
  await expect(gas.getByRole("button")).toHaveCount(0);
});

test("agregar abre el + ya en «Se repite»", async ({ page }) => {
  await page.getByRole("button", { name: "Agregar un gasto fijo" }).click();
  await expect(hoja(page).getByRole("radio", { name: "Se repite" })).toBeChecked();
  await hoja(page).getByLabel("¿Cuánto?").fill("300");
  await hoja(page).getByLabel("¿En qué?").fill("Agua");
  await hoja(page).getByRole("radio", { name: "Efectivo", exact: true }).check();
  await hoja(page).getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Agua" })).toBeVisible();
});
