import type { Page } from "@playwright/test";
import { ids } from "../base/arnes";
import { BBVA, registro } from "../base/casos";
import { expect, test } from "./servidor";

const aviso = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ });
const deshacer = (page: Page) => aviso(page).getByRole("button", { name: "Deshacer" }).click();
const guardar = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Guardar" }).click();

test.beforeEach(async ({ entrarComo }) => entrarComo("lalo"));

test("dice cuánto se debe en cada tarjeta y cuánto toca", async ({ page, hacer, b }) => {
  await hacer.registrar(registro({ medio: BBVA }));
  await hacer.registrar(registro({ medio: BBVA, como: "a_meses", meses: 12, monto: 12000, concepto: "Refri", de: "mio" }));
  await b.admin("update cards set credit_limit = 20000, last_four = '4321' where id = $1", [ids.bbva]);
  await b.hoy("2027-01-02");
  await page.goto("/");
  await page.getByRole("link", { name: "Tarjetas" }).click();
  await expect(page.getByText("Debes en tarjetas")).toBeVisible();
  await expect(page.getByText("$12,850", { exact: true })).toHaveCount(2); // el total y la única tarjeta
  const bbva = page.getByRole("link", { name: /^BBVA 4321/ });
  await expect(bbva).toContainText("Toca pagar $850");
  await expect(bbva).toContainText("Te quedan $7,150 de $20,000");
  await expect(page.getByRole("link", { name: /BBVA débito/ })).toBeVisible();
});

test("se agrega una tarjeta y se puede deshacer", async ({ page }) => {
  await page.goto("/tarjetas");
  await page.getByRole("button", { name: "Agregar tarjeta" }).click();
  await guardar(page);
  await expect(page.getByText("Escribe el nombre.")).toBeVisible();
  await page.getByLabel("Nombre").fill("Rappi");
  await page.getByLabel("Últimos 4 números").fill("12");
  await guardar(page);
  await expect(page.getByText("Son 4 números.")).toBeVisible();
  await page.getByLabel("Últimos 4 números").fill("1234");
  await page.getByLabel("Límite de crédito").fill("15,000");
  await guardar(page);
  await expect(aviso(page)).toContainText("Agregaste Rappi");
  await expect(page.getByRole("link", { name: /^Rappi 1234/ })).toContainText("Te quedan $15,000 de $15,000");
  await deshacer(page);
  await expect(page.getByRole("link", { name: /^Rappi/ })).toHaveCount(0);
});

test("se paga desde la tarjeta", async ({ page, hacer, b }) => {
  await hacer.registrar(registro({ medio: BBVA }));
  await b.hoy("2027-01-02");
  await page.goto(`/tarjetas/${ids.bbva}`);
  await page.getByRole("button", { name: "Pagar BBVA, $850" }).click();
  await expect(aviso(page)).toContainText("Pagado: BBVA");
  await expect(page.getByText("No debes nada en esta tarjeta.")).toBeVisible();
  await page.getByText("Ya pagadas").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Súper" })).toContainText("$850");
});

test("una compra se corrige: total, nombre y fecha", async ({ page, hacer, b }) => {
  await hacer.registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 900 }));
  await page.goto(`/tarjetas/${ids.bbva}`);
  const linea = page.getByRole("listitem").filter({ hasText: "Súper" });
  await expect(linea).toContainText("Faltan 3 de 3 pagos. Siguen $300 el 15 de enero.");
  await expect(linea).toContainText("Ale te debe $216 de esto.");
  await page.getByRole("button", { name: "Súper", exact: true }).click();
  await page.getByLabel("¿En qué?").fill("Refri");
  await page.getByLabel("¿Cuánto fue en total?").fill("1,200");
  await page.getByLabel("¿Cuándo toca el siguiente pago?").fill("2027-02-15");
  await guardar(page);
  const nueva = page.getByRole("listitem").filter({ hasText: "Refri" });
  await expect(nueva).toContainText("Siguen $400 el 15 de febrero.");
  await expect(nueva).toContainText("Ale te debe $288 de esto.");
  expect(await b.admin("select due_date from inter_person_debts")).toEqual([{ due_date: "2027-02-15" }]);
  await deshacer(page);
  await expect(linea).toContainText("Siguen $300 el 15 de enero.");
});

test("guardar una compra sin cambiar nada no mueve sus fechas", async ({ page, hacer, b }) => {
  await hacer.registrar(registro({ medio: BBVA, como: "a_meses", meses: 6, monto: 900, fecha_pago: "2027-01-31" }));
  await page.goto(`/tarjetas/${ids.bbva}`);
  await page.getByRole("button", { name: "Súper", exact: true }).click();
  const antes = await b.foto();
  await guardar(page);
  await expect(aviso(page)).toContainText("Cambiaste Súper");
  expect(await b.foto()).toEqual(antes);
});

test("con pagos hechos el total ya no se cambia; se puede quitar lo que falta", async ({ page, hacer, b }) => {
  await hacer.registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 900 }));
  await b.hoy("2027-01-16");
  await hacer.pagarEsto("Súper", { fin: "2027-01-30" });
  await page.goto(`/tarjetas/${ids.bbva}`);
  await page.getByRole("button", { name: "Súper", exact: true }).click();
  await expect(page.getByLabel("¿Cuánto fue en total?")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toContainText("Ya tiene pagos, así que el total no se puede cambiar.");
  await page.getByRole("button", { name: "Quitar lo que falta" }).click();
  await expect(aviso(page)).toContainText("Quitaste Súper");
  await expect(page.getByText("No debes nada en esta tarjeta.")).toBeVisible();
  await deshacer(page);
  await expect(page.getByText("$600", { exact: true }).first()).toBeVisible();
});

test("si el banco dice otra cantidad, se ajusta", async ({ page, hacer }) => {
  await hacer.registrar(registro({ medio: BBVA }));
  await page.goto(`/tarjetas/${ids.bbva}`);
  await page.getByRole("button", { name: "El banco dice otra cantidad" }).click();
  await page.getByLabel("¿Cuánto debes según el banco?").fill("0");
  await guardar(page);
  await expect(page.getByText("$0", { exact: true })).toBeVisible();
  const ajuste = page.getByRole("listitem").filter({ hasText: "Ajuste de saldo" });
  await expect(ajuste).toContainText("−$850");
  await ajuste.getByRole("button", { name: "Quitar" }).click();
  await expect(page.getByText("$850", { exact: true }).first()).toBeVisible();
});

test("quitar una tarjeta con saldo la deja a la vista hasta terminar de pagarla", async ({ page, hacer }) => {
  await hacer.registrar(registro({ medio: BBVA }));
  await page.goto(`/tarjetas/${ids.bbva}`);
  await page.getByRole("button", { name: "Cambiar", exact: true }).click();
  await page.getByRole("button", { name: "Quitar esta tarjeta" }).click();
  await expect(page).toHaveURL("/tarjetas");
  await expect(page.getByRole("link", { name: /^BBVA/ }).first()).toContainText("La quitaste, pero todavía debes esto.");
  await deshacer(page);
  await expect(page.getByText("La quitaste")).toHaveCount(0);
});

test("algo que no existe o no es mío lo dice y deja regresar", async ({ page, entrarComo }) => {
  await entrarComo("ale");
  for (const ruta of [
    `/tarjetas/${ids.bbva}`,
    "/tarjetas/hola",
    `/tarjetas/credito/${ids.bbva}`,
    `/proyectos/${ids.bbva}`,
    `/nosotros/deuda/${ids.bbva}`,
  ]) {
    await page.goto(ruta);
    await expect(page.getByText("Eso ya no está."), ruta).toBeVisible();
    await expect(page.getByRole("link", { name: /^Volver a/ }), ruta).toBeVisible();
  }
});

test("un crédito: se agrega, dice cuándo termina y se le abona de más", async ({ page, hacer }) => {
  await page.goto("/tarjetas");
  await page.getByRole("button", { name: "Agregar crédito" }).click();
  await page.getByLabel("Nombre").fill("Carro");
  await page.getByLabel("¿Cuánto debes hoy?").fill("12,000");
  await page.getByLabel("¿Cuánto pagas al mes?").fill("1,000");
  await page.getByRole("radio", { name: "De los dos" }).check();
  await guardar(page);
  const carro = page.getByRole("link", { name: /^Carro/ });
  await expect(carro).toContainText("$12,000");
  await expect(carro).toContainText("$1,000 al mes, el 15");
  await carro.click();
  await expect(page.getByText("Tu parte es $9,120.")).toBeVisible();
  await expect(page.getByText("Pagando $1,000 al mes terminas en 12 meses, en noviembre de 2027.")).toBeVisible();
  await page.getByRole("button", { name: "Abonar de más" }).click();
  await page.getByLabel("¿Cuánto abonaste?").fill("3,000");
  await expect(page.getByText("Terminas 3 meses antes.")).toBeVisible();
  await expect(page.getByText("Ale te debe $720 de este abono.")).toBeVisible();
  await guardar(page);
  await expect(aviso(page)).toContainText("Abonaste a Carro");
  await expect(page.getByText("$9,000", { exact: true })).toBeVisible();
  // La cuota de la quincena se sigue pidiendo.
  expect((await hacer.ver("lalo")).pendientes.filter((p) => p.tipo === "credito").map((p) => p.monto)).toEqual([1000]);
});

test("al cambiar quién paga un crédito regresa a Tarjetas, con el nuevo y sin el anterior", async ({ page, hacer }) => {
  const id = await hacer.credito("shared", "lalo", 5000, null);
  await page.goto(`/tarjetas/credito/${id}`);
  await page.getByRole("button", { name: "Cambiar" }).click();
  await page.getByRole("radio", { name: "Cada quien" }).check();
  await guardar(page);
  await expect(page).toHaveURL(/\/tarjetas$/);
  await expect(aviso(page)).toContainText("Cambiaste Carro");
  await expect(page.getByRole("link", { name: /^Carro/ })).toHaveCount(1);
  await page.getByRole("link", { name: /^Carro/ }).click();
  await expect(page.getByText("Cada quien paga su parte.")).toBeVisible();
});

test("un crédito que no baja lo advierte", async ({ page, hacer, b }) => {
  const id = await hacer.credito("lalo", "each", 100000, ids.lalo, 24);
  await b.admin("update credits set monthly_payment = 2000 where id = $1", [id]);
  await page.goto(`/tarjetas/credito/${id}`);
  await expect(page.getByText("Con $2,000 al mes no baja: los intereses son más que lo que pagas.")).toBeVisible();
});
