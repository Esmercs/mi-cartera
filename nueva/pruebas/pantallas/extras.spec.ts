import type { Page } from "@playwright/test";
import { ids } from "../base/arnes";
import { ENE } from "../base/ayudas";
import { registro } from "../base/casos";
import { expect, test } from "./servidor";

const hoja = (page: Page) => page.getByRole("dialog", { name: "Gasto extra" });
const extras = (page: Page) => page.getByRole("region", { name: "Gastos extra" }).getByRole("listitem");
const aviso = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });

async function escribir(page: Page, monto: string, concepto: string) {
  await page.getByRole("button", { name: "Gasto extra" }).click();
  await hoja(page).getByLabel("¿Cuánto?").fill(monto);
  await hoja(page).getByLabel("¿En qué?").fill(concepto);
  await hoja(page).getByRole("radio", { name: "Efectivo" }).check();
}
const guardar = async (page: Page, concepto: string) => {
  await hoja(page).getByRole("button", { name: "Guardar" }).click();
  await expect(aviso(page)).toContainText(`Guardado: ${concepto}`);
};

test.describe("agregar un gasto extra", () => {
  test.beforeEach(({ entrarComo }) => entrarComo("lalo"));

  test("a una quincena que todavía no empieza, entre los dos", async ({ page, b, hacer }) => {
    await page.goto(`/?q=${ENE}`);
    await escribir(page, "1000", "Reyes");
    await expect(hoja(page)).toContainText("Quincena del 31 de diciembre – 14 de enero");
    const dia = hoja(page).getByLabel("¿Qué día?");
    await expect(dia).toHaveValue("2026-12-31");
    await expect(hoja(page).getByRole("radio", { name: "Diversión" })).toHaveCount(0);
    await expect(hoja(page).getByText("¿Cómo?")).toHaveCount(0);

    await dia.fill("2027-01-20");
    await hoja(page).getByRole("button", { name: "Guardar" }).click();
    await expect(hoja(page).getByText("Elige un día del 31 de diciembre al 14 de enero.")).toBeVisible();
    await dia.fill("2027-01-05");
    await expect(hoja(page).getByText("Aparecerá en la quincena del 31 de diciembre. Ale te deberá $240, su 24%.")).toBeVisible();
    await guardar(page, "Reyes");

    await expect(page).toHaveURL(`/?q=${ENE}`);
    await expect(extras(page)).toContainText(["Para el 5 de enero"]);
    await expect(extras(page)).toContainText(["Tu parte: $760"]);
    await expect(page.getByRole("button", { name: "Pagar Reyes, $1,000" })).toBeVisible();
    expect(await b.admin("select projected_date, amount from projections")).toEqual([{ projected_date: "2027-01-05", amount: 1000 }]);
    expect((await hacer.ver("ale", ENE)).cuentas).toContainEqual(expect.objectContaining({ concepto: "Reyes", monto: 240 }));
  });

  test("a una que ya pasó", async ({ page, b }) => {
    await page.goto("/?q=2026-12-14");
    await escribir(page, "500", "Posada");
    await hoja(page).getByRole("radio", { name: "Mío" }).check();
    await expect(hoja(page).getByLabel("¿Qué día?")).toHaveValue("2026-12-14");
    await hoja(page).getByLabel("¿Qué día?").fill("2026-12-11");
    await guardar(page, "Posada");
    await expect(extras(page)).toContainText(["11 de diciembre"]);
    expect(await b.admin("select purchase_date from card_expenses")).toEqual([{ purchase_date: "2026-12-11" }]);
    await page.getByRole("link", { name: "Ir a la de hoy" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("15 – 30 de diciembre");
    await expect(page.getByRole("region", { name: "Gastos extra" })).toHaveCount(0);
  });

  test("a la de hoy: si el día no llega, queda por pagar", async ({ page }) => {
    await page.goto("/");
    await escribir(page, "2600", "Cena");
    await hoja(page).getByRole("radio", { name: "De Ale" }).check();
    await hoja(page).getByLabel("¿Qué día?").fill("2026-12-24");
    // De Ale completo no puede ser algo que todavía no pasa.
    await expect(hoja(page).getByRole("radio", { name: "De los dos" })).toBeChecked();
    await guardar(page, "Cena");
    await expect(page.getByRole("button", { name: "Pagar Cena, $2,600" })).toBeVisible();
    await expect(extras(page)).toContainText(["Para el 24 de diciembre"]);
  });

  test("borrar la fecha no rompe la hoja", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Gasto extra" }).click();
    await hoja(page).getByLabel("¿Cuánto?").fill("100");
    await hoja(page).getByLabel("¿En qué?").fill("Algo");
    await hoja(page).getByRole("radio", { name: "BBVA", exact: true }).check();
    await hoja(page).getByLabel("¿Qué día?").fill("");
    await hoja(page).getByRole("button", { name: "Guardar" }).click();
    await expect(hoja(page).getByText("Elige un día del 15 de diciembre al 30 de diciembre.")).toBeVisible();
  });
});

test("un gasto extra se corrige o se borra desde Inicio", async ({ page, b, hacer, entrarComo }) => {
  await hacer.registrar(registro({ de: "mio", concepto: "Libro", monto: 300 }));
  await entrarComo("lalo");
  await page.goto("/");
  await page.getByRole("button", { name: "Libro", exact: true }).click();
  await page.getByRole("dialog", { name: "Libro" }).getByRole("button", { name: "Corregir" }).click();
  const corregir = page.getByRole("dialog", { name: "Corregir" });
  await corregir.getByLabel("¿Cuánto?").fill("350");
  await corregir.getByLabel("¿Qué día?").fill("2026-12-15");
  await corregir.getByRole("button", { name: "Guardar" }).click();
  await expect(extras(page)).toContainText(["$350"]);
  expect(await b.admin("select total_amount, purchase_date from card_expenses")).toEqual([{ total_amount: 350, purchase_date: "2026-12-15" }]);

  await page.getByRole("button", { name: "Libro", exact: true }).click();
  const detalle = page.getByRole("dialog", { name: "Libro" });
  await detalle.getByRole("button", { name: "Borrar" }).click();
  await detalle.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page.getByRole("region", { name: "Gastos extra" })).toHaveCount(0);
  expect(await b.admin("select 1 from card_expenses")).toEqual([]);
});

test.describe("la gráfica de la quincena", () => {
  test.beforeEach(async ({ cuentas, hacer, entrarComo }) => {
    await cuentas();
    await hacer.registrar(registro({ de: "mio", concepto: "CETES", monto: 2000, categoria: "inversiones" }));
    await entrarComo("lalo");
  });
  const grupo = (page: Page, nombre: string) => page.getByRole("list", { name: "A dónde se va" }).getByRole("button", { name: nombre });

  test("dice a dónde se va el dinero, también sin verla", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("img")).toHaveAccessibleName(
      "De $38,000 que ganas: Fijos, $5,584; Gastos, $646; Meses y créditos, $0; Ahorro e inversión, $2,000. Te queda libre: $29,770.",
    );
    await expect(grupo(page, "Fijos")).toContainText("15%");
    await expect(page.getByText("$29,770", { exact: true })).toBeVisible();
  });

  test("tocar un grupo dice qué hay en él; tocarlo otra vez regresa a lo libre", async ({ page }) => {
    await page.goto("/");
    await grupo(page, "Fijos").click();
    await page.mouse.move(0, 0);
    await expect(page.getByText("15% de $38,000")).toBeVisible();
    const cosas = page.getByRole("list", { name: "A dónde se va" });
    await expect(cosas).toContainText("Se lo debes a Ale");
    await expect(cosas.getByRole("listitem").filter({ hasText: "Renta" }).last()).toContainText("$4,560");
    await grupo(page, "Meses y créditos").click();
    await expect(cosas).toContainText("Nada en esta quincena.");
    await grupo(page, "Meses y créditos").click();
    await page.mouse.move(0, 0);
    await expect(page.getByText("Te queda libre")).toBeVisible();
  });

  test("cabe en un celular angosto, aunque la cantidad sea larga", async ({ page, b }) => {
    await b.admin("update periods set income = 1234567.89 where owner_id = $1", [ids.lalo]);
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/");
    const anillo = (await page.getByRole("img").boundingBox())!;
    const numero = await page.getByText(/^\$1,22\d,\d{3}\.89$/).evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      const { left, right } = r.getBoundingClientRect();
      return { left, right };
    });
    const hueco = anillo.width * 0.11; // lo que ocupa el trazo de cada lado
    expect(numero.left).toBeGreaterThan(anillo.x + hueco);
    expect(numero.right).toBeLessThan(anillo.x + anillo.width - hueco);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
});

test("de algo apuntado para después, Nosotros lleva a su quincena", async ({ page, hacer, entrarComo }) => {
  await hacer.registrar(registro({ concepto: "Reyes", como: "mas_adelante", fecha_pago: "2027-01-05" }));
  await entrarComo("ale");
  await page.goto(`/nosotros?q=${ENE}`);
  await expect(page.getByText("Reyes, lo paga Lalo")).toBeVisible();
  await entrarComo("lalo");
  await page.goto(`/nosotros?q=${ENE}`);
  await page.getByRole("link", { name: "Reyes" }).click();
  await expect(page).toHaveURL(`/?q=${ENE}`);
});
