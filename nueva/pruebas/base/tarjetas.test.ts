import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { Compra, DatosCompra, DatosTarjeta, Quitar, Resultado, Tarjeta, TarjetaCompleta } from "@/lib/datos/tipos";
import { crearBase, ids, type Base, type Persona } from "./arnes";
import { acciones, ENE, ENE30, neto } from "./ayudas";
import { BBVA, registro } from "./casos";

let b: Base;
const { ver, registrar, confirmar, pagarEsto, deshacer } = acciones(() => b);
beforeEach(async () => {
  b = await crearBase();
});
afterEach(() => b.cerrar());

const tarjetas = async (quien: Persona = "lalo") => (await b.rpc<{ tarjetas: Tarjeta[] }>(quien, "tarjetas")).tarjetas;
const bbva = (quien: Persona = "lalo") => b.rpc<TarjetaCompleta>(quien, "tarjeta", { p_id: ids.bbva });
const cambiar = <D>(fn: string, datos: D, quien: Persona = "lalo") =>
  b.rpc<Resultado>(quien, fn, { p_op: randomUUID(), p_datos: datos });
const quitar = (datos: Quitar, quien?: Persona) => cambiar("quitar", datos, quien);
const compra = async (concepto = "Súper") => (await bbva()).compras.find((c) => c.concepto === concepto)!;
const datosDe = (c: Compra): DatosCompra => ({
  id: c.id,
  concepto: c.concepto,
  categoria: c.categoria,
  total: c.total,
  card_id: c.card_id,
  fecha: c.siguiente!.fin,
});
/** Lo hace y lo deshace: todo tiene que quedar idéntico. */
async function idaYVuelta(hacer: () => Promise<Resultado>, quien: Persona = "lalo") {
  const antes = await b.foto();
  const { op } = await hacer();
  const despues = await b.foto();
  expect(despues).not.toEqual(antes);
  await deshacer(op, quien);
  expect(await b.foto()).toEqual(antes);
}

describe("ver", () => {
  test("el saldo es lo que falta por pagar y «toca» es lo mismo que pide Inicio", async () => {
    await registrar(registro({ medio: BBVA }));
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 12, monto: 12000, concepto: "Refri", de: "mio" }));
    await b.hoy("2027-01-02");
    const t = (await tarjetas()).find((x) => x.id === ids.bbva)!;
    expect(t).toMatchObject({ nombre: "BBVA", tipo: "credito", saldo: 12850, toca: 850, vencido: 0, activa: true });
    expect((await ver("lalo", ENE)).pendientes.filter((p) => p.card_id === ids.bbva).map((p) => p.monto)).toEqual([850]);
  });

  test("cada compra dice cuántos pagos lleva, cuándo sigue y qué falta de la otra persona", async () => {
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 900 }));
    expect(await compra()).toMatchObject({
      tipo: "compra",
      total: 900,
      resta: 900,
      meses: 3,
      pagados: 0,
      siguiente: { fin: ENE30, monto: 300 },
      de: "dos",
      falta_otro: 216,
      mia: true,
      automatica: false,
    });
    await b.hoy("2027-01-16");
    await pagarEsto("Súper", { fin: ENE30 });
    expect(await compra()).toMatchObject({ resta: 600, pagados: 1, siguiente: { fin: "2027-02-27", monto: 300 } });
  });

  test("lo pagado pasa a «pagadas»; una deuda suelta con la tarjeta suma al saldo", async () => {
    await registrar(registro({ medio: BBVA, de: "mio" }));
    await b.admin(
      `insert into inter_person_debts (creditor_id, debtor_id, concept, amount, total_installments, paid_installments, card_id, due_date)
       values ($1, $2, 'Lentes', 500, 4, 1, $3, '2027-01-15')`,
      [ids.lalo, ids.ale, ids.bbva],
    );
    await b.hoy("2027-01-02");
    await pagarEsto("Súper", { fin: ENE });
    const t = await bbva();
    expect(t.saldo).toBe(1500);
    expect(t.sueltas).toEqual([{ id: expect.any(String), concepto: "Lentes", resta: 1500 }]);
    expect(t.compras).toEqual([]);
    expect(t.pagadas.map((c) => c.concepto)).toEqual(["Súper"]);
  });

  test("Ale no ve la tarjeta de Lalo, y sin sesión nadie ve nada", async () => {
    expect(await tarjetas("ale")).toEqual([]);
    await expect(bbva("ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await expect(b.rpc("anon", "tarjetas")).rejects.toThrow(/permission denied/);
  });

  test("una tarjeta quitada sigue a la vista mientras se deba algo", async () => {
    await registrar(registro({ medio: BBVA, de: "mio" }));
    await quitar({ que: "tarjeta", id: ids.bbva });
    expect((await tarjetas()).find((t) => t.id === ids.bbva)).toMatchObject({ activa: false, saldo: 850 });
    await quitar({ que: "tarjeta", id: ids.debito });
    expect((await tarjetas()).map((t) => t.nombre)).toEqual(["BBVA"]);
  });
});

describe("guardar una tarjeta", () => {
  const nueva: DatosTarjeta = { nombre: "Rappi", tipo: "credito", ultimos: "1234", limite: 20000 };

  test("la crea a mi nombre, la cambia y se deshace", async () => {
    await idaYVuelta(() => cambiar("guardar_tarjeta", nueva, "ale"), "ale");
    await cambiar("guardar_tarjeta", nueva, "ale");
    const [t] = await tarjetas("ale");
    expect(t).toMatchObject({ nombre: "Rappi", ultimos: "1234", limite: 20000, saldo: 0 });
    expect((await tarjetas("lalo")).map((x) => x.nombre)).not.toContain("Rappi");
    await idaYVuelta(() => cambiar("guardar_tarjeta", { ...nueva, id: t.id, nombre: "Nu", limite: 0 }, "ale"), "ale");
  });

  test("no se deshace si ya tiene compras", async () => {
    const { op } = await cambiar("guardar_tarjeta", nueva);
    const t = (await tarjetas()).find((x) => x.nombre === "Rappi")!;
    await registrar(registro({ medio: { tipo: "credito", card_id: t.id } }));
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Súper$/);
  });

  test("pide nombre y no deja tocar la de la otra persona", async () => {
    await expect(cambiar("guardar_tarjeta", { ...nueva, nombre: " " })).rejects.toThrow(/^NQ_CONCEPTO$/);
    await expect(cambiar("guardar_tarjeta", { ...nueva, limite: -1 })).rejects.toThrow(/^NQ_MONTO$/);
    await expect(cambiar("guardar_tarjeta", { ...nueva, id: ids.bbva }, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });
});

describe("ajustar el saldo", () => {
  const ajustar = (saldo: number, quien?: Persona) => cambiar("ajustar_saldo", { id: ids.bbva, saldo }, quien);

  test.each([[1200.5], [300], [0]])("a $%d", async (saldo) => {
    await registrar(registro({ medio: BBVA }));
    await idaYVuelta(() => ajustar(saldo));
    await ajustar(saldo);
    const t = await bbva();
    expect(t.saldo).toBe(saldo);
    // No se pide en ninguna quincena ni cambia lo que Ale debe.
    expect((await ver("lalo", ENE)).pendientes.find((p) => p.concepto === "Súper")!.monto).toBe(850);
    expect(t.compras.find((c) => c.tipo === "ajuste")!.resta).toBe(Math.round((saldo - 850) * 100) / 100);
  });

  test("si ya coincide no guarda nada; solo quien tiene la tarjeta la ajusta", async () => {
    const antes = await b.foto();
    await ajustar(0);
    expect(await b.foto()).toEqual(antes);
    await expect(ajustar(10, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await expect(ajustar(-5)).rejects.toThrow(/^NQ_MONTO$/);
  });

  test("un ajuste se puede quitar", async () => {
    await ajustar(100);
    const [a] = (await bbva()).compras;
    await idaYVuelta(() => quitar({ que: "ajuste", id: a.id }));
  });
});

describe("cambiar una compra", () => {
  test("el total vuelve a repartir los pagos y la parte de la otra persona", async () => {
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 900 }));
    const c = await compra();
    await idaYVuelta(() => cambiar("cambiar_compra", { ...datosDe(c), total: 1000 }));
    await cambiar("cambiar_compra", { ...datosDe(c), total: 1000, concepto: "Refri", categoria: "hogar" });
    expect(
      await b.admin("select amount from card_expense_installments where expense_id = $1 order by number", [c.id]),
    ).toEqual([{ amount: 333.33 }, { amount: 333.33 }, { amount: 333.34 }]);
    expect(await compra("Refri")).toMatchObject({ total: 1000, resta: 1000, falta_otro: 240, categoria: "hogar" });
    expect((await ver("ale", ENE30)).cuentas.find((k) => k.concepto === "Refri")!.monto).toBe(80);
  });

  test("la fecha recorre lo que falta, mes a mes, y también la deuda", async () => {
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 900 }));
    const c = await compra();
    await cambiar("cambiar_compra", { ...datosDe(c), fecha: "2027-02-15" });
    expect(
      (await b.admin<{ due_period_date: string }>("select due_period_date from card_expense_installments order by number")).map(
        (i) => i.due_period_date,
      ),
    ).toEqual(["2027-02-27", "2027-03-30", "2027-04-29"]);
    expect(await b.admin("select due_date from inter_person_debts")).toEqual([{ due_date: "2027-02-15" }]);
  });

  test("con pagos hechos ya no cambia el total, pero sí el nombre y la tarjeta", async () => {
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 900 }));
    await b.hoy("2027-01-16");
    await pagarEsto("Súper", { fin: ENE30 });
    const c = await compra();
    await expect(cambiar("cambiar_compra", { ...datosDe(c), total: 1000 })).rejects.toThrow(/^NQ_CON_PAGOS$/);
    await idaYVuelta(() => cambiar("cambiar_compra", { ...datosDe(c), concepto: "Despensa" }));
  });

  test("si la otra persona ya pagó su parte, el total no cambia", async () => {
    await registrar(registro({ medio: BBVA }));
    await b.hoy("2027-01-02");
    const q = await ver("lalo", ENE);
    const linea = q.cuentas.find((k) => k.concepto === "Súper")!;
    await confirmar({ periodo: ENE, neto: linea.monto, lineas: [{ tipo: "deuda", id: linea.id }] });
    const c = await compra();
    await expect(cambiar("cambiar_compra", { ...datosDe(c), total: 900 })).rejects.toThrow(/^NQ_CON_PAGOS$/);
  });

  test("solo quien la registró", async () => {
    await registrar(registro({ medio: BBVA }));
    const c = await compra();
    await expect(cambiar("cambiar_compra", datosDe(c), "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await expect(quitar({ que: "compra", id: c.id }, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });
});

describe("quitar una compra", () => {
  test("sin pagos desaparece, también lo que debía la otra persona", async () => {
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 900 }));
    const c = await compra();
    await idaYVuelta(() => quitar({ que: "compra", id: c.id }));
    await quitar({ que: "compra", id: c.id });
    expect((await bbva()).saldo).toBe(0);
    expect(await b.admin("select id from inter_person_debts")).toEqual([]);
  });

  test("con pagos se quita lo que falta; lo pagado y lo que se debe de eso se queda", async () => {
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 900 }));
    await b.hoy("2027-01-16");
    await pagarEsto("Súper", { fin: ENE30 });
    const c = await compra();
    const antes = await ver("lalo", ENE30);
    await idaYVuelta(() => quitar({ que: "compra", id: c.id }));
    await quitar({ que: "compra", id: c.id });
    const q = await ver("lalo", ENE30);
    // Se quedó en un solo pago: ya no es una compra a meses.
    expect(q.pagado).toEqual(antes.pagado.map((p) => ({ ...p, grupo: "gastos" })));
    expect(neto(q)).toBe(neto(antes));
    const t = await bbva();
    expect([t.saldo, t.pagadas[0].total]).toEqual([0, 300]);
    expect(await b.admin("select total_installments, is_paid from inter_person_debts")).toEqual([
      { total_installments: 1, is_paid: false },
    ]);
  });
});
