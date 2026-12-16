import type { Page } from "@playwright/test";
import { libre } from "../base/ayudas";
import { expect, test } from "./servidor";

const aviso = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });
const guardar = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Guardar" }).click();

async function agregar(page: Page, nombre: string, deQuien: "Mío" | "De los dos") {
  await page.goto("/proyectos");
  await page.getByRole("button", { name: "Agregar proyecto" }).click();
  await page.getByLabel("¿Para qué?").fill(nombre);
  await page.getByLabel("¿Cuánto cuesta?").fill("20,000");
  await page.getByLabel("¿Para cuándo?").fill("2027-06-01");
  await page.getByRole("radio", { name: deQuien }).check();
  await guardar(page);
  await expect(aviso(page)).toContainText(`Agregaste ${nombre}`);
}

test("uno mío sale con las cantidades tapadas hasta pedirlas", async ({ page, entrarComo }) => {
  await entrarComo("lalo");
  await agregar(page, "Viaje", "Mío");
  await expect(page.getByText("$20,000")).toHaveCount(0);
  await page.getByRole("button", { name: "Mostrar cantidades" }).click();
  await expect(page.getByRole("link", { name: /^Viaje/ })).toContainText("$0 de $20,000");
  await entrarComo("ale");
  await page.goto("/proyectos");
  await expect(page.getByText("Viaje")).toHaveCount(0);
  await expect(page.getByText("Aquí van las cosas para las que quieren juntar dinero.")).toBeVisible();
});

test("se abona con comprobante y baja lo que queda libre", async ({ page, entrarComo, hacer }) => {
  await entrarComo("lalo");
  await agregar(page, "Viaje", "De los dos");
  const antes = libre(await hacer.ver("lalo"));
  await page.getByRole("link", { name: /^Viaje/ }).click();
  await expect(page.getByText("Para llegar al 1 de junio faltan $3,333.34 al mes.")).toBeVisible();
  await page.getByRole("button", { name: "Abonar" }).click();
  await page.getByLabel("¿Cuánto?").fill("2,000");
  await page.getByLabel("Nota").fill("Vuelo");
  await page.getByLabel("Comprobante").setInputFiles({
    name: "recibo del vuelo.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 prueba"),
  });
  await guardar(page);
  await expect(aviso(page)).toContainText("Abonaste a Viaje");
  await expect(page.getByRole("progressbar", { name: "Viaje" })).toHaveAttribute("aria-valuenow", "10");
  expect(libre(await hacer.ver("lalo"))).toBe(antes - 2000);

  const abono = page.getByRole("listitem").filter({ hasText: "Vuelo" });
  const enlace = abono.getByRole("link", { name: "Ver el comprobante" });
  const r = await page.request.get((await enlace.getAttribute("href"))!);
  expect([r.status(), r.headers()["content-type"], await r.text()]).toEqual([200, "application/pdf", "%PDF-1.4 prueba"]);

  // Ale lo ve, pero no puede quitar lo de Lalo.
  await entrarComo("ale");
  await page.reload();
  await expect(abono).toContainText("Lalo");
  await expect(abono.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cambiar", exact: true })).toHaveCount(0);
});

test("un archivo que no es foto ni PDF no se acepta", async ({ page, entrarComo, b }) => {
  await entrarComo("lalo");
  await agregar(page, "Viaje", "Mío");
  await page.getByRole("link", { name: /^Viaje/ }).click();
  await page.getByRole("button", { name: "Abonar" }).click();
  await page.getByLabel("¿Cuánto?").fill("100");
  await page.getByLabel("Comprobante").setInputFiles({ name: "x.html", mimeType: "text/html", buffer: Buffer.from("<p>") });
  await guardar(page);
  await expect(page.getByText("Elige una foto o un PDF de hasta 10 MB.")).toBeVisible();
  expect(await b.admin("select 1 from project_payments")).toHaveLength(0);
});

test("se quita un abono y el proyecto, y se deshace", async ({ page, entrarComo }) => {
  await entrarComo("lalo");
  await agregar(page, "Viaje", "Mío");
  await page.getByRole("link", { name: /^Viaje/ }).click();
  await page.getByRole("button", { name: "Abonar" }).click();
  await page.getByLabel("¿Cuánto?").fill("20,000");
  await guardar(page);
  await expect(page.getByText("Ya está completo.")).toBeVisible();
  await page.getByRole("listitem").getByRole("button", { name: /^Quitar/ }).click();
  await expect(aviso(page)).toContainText("Quitaste un abono a Viaje");
  await expect(page.getByText("Ya está completo.")).toHaveCount(0);
  await page.getByRole("button", { name: "Cambiar", exact: true }).click();
  await page.getByRole("button", { name: "Quitar este proyecto" }).click();
  await expect(page).toHaveURL("/proyectos");
  await expect(page.getByRole("link", { name: /^Viaje/ })).toHaveCount(0);
  await aviso(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(page.getByRole("link", { name: /^Viaje/ })).toBeVisible();
});
