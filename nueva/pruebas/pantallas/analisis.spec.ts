import { registro } from "../base/casos";
import { expect, test } from "./servidor";

test("compara con lo recomendado y cambia de periodo", async ({ page, entrarComo, hacer }) => {
  await hacer.registrar(registro({ de: "mio", monto: 9000 }));
  await entrarComo("lalo");
  await page.goto("/mas");
  await page.getByRole("link", { name: "Análisis" }).click();
  // Al mes: fijos 5,774; el súper, 9,000 entre tres meses.
  const necesario = page.getByRole("region", { name: "Lo necesario" });
  await expect(necesario).toContainText("$8,774");
  await expect(necesario).toContainText("11.5% de lo que ganas");
  await expect(necesario.getByRole("meter")).toHaveAttribute("aria-valuenow", "11.5");
  await page.getByRole("link", { name: "Este mes" }).click();
  await expect(necesario).toContainText("$14,774");
  await expect(page.getByRole("link", { name: "Este mes" })).toHaveAttribute("aria-current", "true");
  await necesario.getByText("Ver de qué", { exact: true }).click();
  await expect(necesario.getByRole("listitem").filter({ hasText: "Alimentación" })).toContainText("$9,000");
});

test("en un celular angosto se ven todos los periodos", async ({ page, entrarComo }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await entrarComo("lalo");
  await page.goto("/analisis");
  const periodos = page.getByRole("navigation", { name: "Periodo" }).getByRole("link");
  await expect(periodos).toHaveCount(5);
  for (const p of await periodos.all()) await expect(p).toBeInViewport({ ratio: 1 });
});

test("muestra lo que salió cada mes", async ({ page, entrarComo, hacer }) => {
  await hacer.pagarEsto("Renta");
  await entrarComo("lalo");
  await page.goto("/analisis?r=6");
  const meses = page.getByRole("region", { name: "Lo que salió cada mes" }).getByRole("listitem");
  await expect(meses).toHaveCount(6);
  await expect(meses.first()).toContainText("Diciembre");
  await expect(meses.first()).toContainText("$4,560");
});

test("Ale no ve nada de lo que es solo de Lalo", async ({ page, entrarComo, hacer }) => {
  await hacer.registrar(registro({ de: "mio", concepto: "Sorpresa", monto: 9000 }));
  await entrarComo("ale");
  await page.goto("/analisis?r=1");
  await expect(page.getByRole("region", { name: "Lo necesario" })).toBeVisible();
  expect(await page.content()).not.toContain("Sorpresa");
});
