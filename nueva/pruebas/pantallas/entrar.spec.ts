import { expect, test } from "./servidor";

test("sin sesión manda a /entrar", async ({ page, b }) => {
  expect(b.url).toContain("nq_pantallas");
  for (const ruta of ["/", "/nosotros", "/mas"]) {
    await page.goto(ruta);
    await expect(page).toHaveURL("/entrar");
  }
  await expect(page.getByLabel("Correo")).toBeVisible();
  await expect(page.getByLabel("Contraseña")).toBeVisible();
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
});

test("con sesión, /entrar lleva a Inicio", async ({ page, b, entrarComo }) => {
  expect(b.ids.lalo).toBeTruthy();
  await entrarComo("lalo");
  await page.goto("/entrar");
  await expect(page).toHaveURL("/");
});

test("el menú se ve completo y se puede tocar", async ({ page, b, entrarComo }) => {
  expect(b.ids.lalo).toBeTruthy();
  await entrarComo("lalo");
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Menú" });
  for (const nombre of ["Inicio", "Nosotros", "Tarjetas (app anterior)", "Más"]) {
    await expect(menu.getByRole("link", { name: nombre })).toBeInViewport({ ratio: 1 });
  }
  await expect(menu.getByRole("link", { name: "Inicio" })).toHaveAttribute("aria-current", "page");
  await expect(menu.getByRole("link", { name: "Tarjetas (app anterior)" })).toHaveAttribute("target", "_blank");
  await expect(menu.getByRole("button", { name: "Registrar un gasto" })).toBeInViewport({ ratio: 1 });

  for (const x of await menu.getByRole("link").or(menu.getByRole("button")).all()) {
    const caja = (await x.boundingBox())!;
    expect(caja.width).toBeGreaterThanOrEqual(44);
    expect(caja.height).toBeGreaterThanOrEqual(44);
  }
});

test("una cuenta sin aprobar no ve nada y puede salir", async ({ page, b, entrarComo }) => {
  await b.admin("update profiles set status = 'pending' where display_name = 'Ale'");
  await entrarComo("ale");
  await page.goto("/");
  await expect(page.getByText("Tu cuenta todavía no tiene acceso.")).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL("/entrar");
});

test("se puede instalar: el manifiesto y sus íconos responden", async ({ request, b }) => {
  expect(b.url).toBeTruthy();
  const r = await request.get("/manifest.webmanifest");
  expect(r.status()).toBe(200);
  const manifiesto = await r.json();
  expect(manifiesto).toMatchObject({ name: "Nuestra Quincena", lang: "es-MX", display: "standalone", start_url: "/" });
  expect(manifiesto.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  for (const { src } of manifiesto.icons) {
    const icono = await request.get(src);
    expect(icono.status(), src).toBe(200);
    expect(icono.headers()["content-type"]).toBe("image/png");
  }
});
