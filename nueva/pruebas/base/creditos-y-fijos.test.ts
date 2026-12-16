import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { Credito, CreditoCompleto, DatosCredito, Fijo, Quitar, Registro, Resultado } from "@/lib/datos/tipos";
import { crearBase, ids, type Base, type Persona } from "./arnes";
import { acciones, DIC, ENE30, libre, neto } from "./ayudas";
import { BBVA, DEBITO, EFECTIVO, registro } from "./casos";

let b: Base;
const { ver, registrar, pagarEsto, deshacer, credito, domiciliar } = acciones(() => b);
beforeEach(async () => {
  b = await crearBase();
});
afterEach(() => b.cerrar());

const cambiar = <D>(fn: string, datos: D, quien: Persona = "lalo") =>
  b.rpc<Resultado>(quien, fn, { p_op: randomUUID(), p_datos: datos });
const quitar = (datos: Quitar, quien?: Persona) => cambiar("quitar", datos, quien);
async function idaYVuelta(hacer: () => Promise<Resultado>, quien: Persona = "lalo") {
  const antes = await b.foto();
  const { op } = await hacer();
  expect(await b.foto()).not.toEqual(antes);
  await deshacer(op, quien);
  expect(await b.foto()).toEqual(antes);
}

describe("créditos", () => {
  const creditos = async (quien: Persona = "lalo") => (await b.rpc<{ creditos: Credito[] }>(quien, "tarjetas")).creditos;
  const uno = (id: string, quien: Persona = "lalo") => b.rpc<CreditoCompleto>(quien, "credito", { p_id: id });
  const nuevo: DatosCredito = { nombre: "Carro", saldo: 12000, tasa: 24, cuota: 1500, dia_pago: 15, de: "dos", paga: "yo" };

  test("se registra con lo que se debe hoy; cada quien ve su parte", async () => {
    await idaYVuelta(() => cambiar("guardar_credito", nuevo));
    await cambiar("guardar_credito", nuevo);
    expect(await creditos()).toEqual([
      { id: expect.any(String), nombre: "Carro", saldo: 12000, mi_saldo: 9120, tasa: 24, cuota: 1500, mi_cuota: 1140, dia_pago: 15, de: "dos", paga: "yo" },
    ]);
    expect((await creditos("ale"))[0]).toMatchObject({ mi_saldo: 2880, mi_cuota: 360, paga: "otro" });
    // Los intereses empiezan el mes que entra, sobre ese saldo.
    await b.hoy("2027-01-02");
    await ver("lalo");
    await b.rpc("lalo", "preparar_quincena");
    expect((await creditos())[0].saldo).toBe(12278.4); // 12,000 × 24% × 1.16 / 12
  });

  test("uno mío no lo ve la otra persona", async () => {
    await cambiar("guardar_credito", { ...nuevo, de: "mio", paga: undefined });
    const [c] = await creditos();
    expect(c).toMatchObject({ de: "mio", paga: "cada_quien", mi_saldo: 12000 });
    expect(await creditos("ale")).toEqual([]);
    await expect(uno(c.id, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });

  test("cambiar el saldo deja la diferencia como ajuste", async () => {
    const id = await credito("lalo", "each", 8000, ids.lalo);
    const datos = { ...nuevo, id, de: "mio" as const, paga: undefined, tasa: 0 };
    for (const saldo of [8500, 7000]) await idaYVuelta(() => cambiar("guardar_credito", { ...datos, saldo }));
    await cambiar("guardar_credito", { ...datos, saldo: 7000 });
    const c = await uno(id);
    expect(c.saldo).toBe(7000);
    expect(c.movimientos.map((m) => [m.tipo, m.monto])).toEqual([["ajuste", 1000], ["inicial", 8000]]);
    // No es dinero que haya salido.
    expect((await ver("lalo")).pagado).toEqual([]);
  });

  test("abonar de más baja el saldo y no cuenta como el pago de la quincena", async () => {
    const id = await credito("shared", "lalo", 8000);
    await idaYVuelta(() => cambiar("abonar_credito", { id, monto: 2000 }));
    const antes = await ver("lalo");
    await cambiar("abonar_credito", { id, monto: 2000 });
    const q = await ver("lalo");
    expect((await uno(id)).saldo).toBe(6000);
    expect(q.pendientes.find((p) => p.tipo === "credito")).toMatchObject({ monto: 1000 });
    expect(libre(q)).toBe(libre(antes) - 1520);
    expect(neto(q)).toBe(neto(antes) + 480);
  });

  test("abonar todo lo cierra; lo que debían de la quincena pasada se conserva", async () => {
    const id = await credito("shared", "lalo", 3000);
    await b.hoy("2027-01-16");
    await pagarEsto("Carro", { fin: ENE30 });
    await b.hoy("2027-02-01");
    expect((await ver("ale", ENE30)).cuentas.find((c) => c.concepto === "Carro")!.monto).toBe(240);
    await idaYVuelta(() => cambiar("abonar_credito", { id, monto: 5000 }));
    await cambiar("abonar_credito", { id, monto: 5000 });
    expect(await creditos()).toEqual([]);
    const debe = (await ver("ale", "2027-02-14")).cuentas.filter((c) => c.concepto === "Carro").map((c) => c.monto);
    expect(debe.sort((x, y) => x - y)).toEqual([240, 480]); // la de enero y su parte de los 2,000
  });

  test("el que paga la otra persona no se cambia ni se quita", async () => {
    const id = await credito("shared", "ale", 3000);
    await expect(cambiar("guardar_credito", { ...nuevo, id })).rejects.toThrow(/^NQ_LO_PAGA_OTRO$/);
    await expect(quitar({ que: "credito", id })).rejects.toThrow(/^NQ_LO_PAGA_OTRO$/);
    await idaYVuelta(() => quitar({ que: "credito", id }, "ale"), "ale");
  });

  test("pide una cuota y un saldo con sentido", async () => {
    await expect(cambiar("guardar_credito", { ...nuevo, cuota: 0 })).rejects.toThrow(/^NQ_MONTO$/);
    await expect(cambiar("guardar_credito", { ...nuevo, saldo: 0 })).rejects.toThrow(/^NQ_MONTO$/);
    await expect(cambiar("guardar_credito", { ...nuevo, tasa: -1 })).rejects.toThrow(/^NQ_TASA$/);
    await expect(cambiar("guardar_credito", { ...nuevo, dia_pago: 20 })).rejects.toThrow(/^NQ_FECHA$/);
  });
});

describe("gastos fijos", () => {
  const fijos = (quien: Persona = "lalo") => b.rpc<Fijo[]>(quien, "fijos");
  const fijo = async (concepto: string, quien: Persona = "lalo") => (await fijos(quien)).find((f) => f.concepto === concepto)!;
  const datosDe = (f: Fijo): Registro & { id: string } => ({
    id: f.id,
    monto: f.monto,
    concepto: f.concepto,
    categoria: f.categoria,
    medio: f.medio,
    de: f.de,
    como: "se_repite",
    intervalo: f.intervalo,
    ...(f.de === "dos" && { paga: f.paga }),
    ...(f.dia_pago && { dia_pago: f.dia_pago }),
    ...(f.proxima_fecha && { proxima_fecha: f.proxima_fecha }),
    ...(f.fecha_cargo && { fecha_cargo: f.fecha_cargo }),
  });
  const guardar = (datos: Registro & { id: string }, quien?: Persona) => cambiar("guardar_fijo", datos, quien);

  test("cada quien ve los suyos y los de los dos, con su parte", async () => {
    expect((await fijos()).map((f) => [f.concepto, f.monto, f.mi_parte, f.de, f.paga, f.editable])).toEqual([
      ["Gas", 426.32, 324, "dos", "otro", false],
      ["Internet", 700, 700, "mio", "cada_quien", true],
      ["Luz", 500, 380, "dos", "yo", true],
      ["Renta", 6000, 4560, "dos", "yo", true],
    ]);
    expect((await fijos("ale")).map((f) => f.concepto)).toEqual(["Gas", "Luz", "Renta", "Secreto"]);
  });

  test("guardar sin cambios no mueve nada de lo que ya tenía", async () => {
    for (const c of ["Internet", "Luz", "Renta"]) {
      const antes = await b.foto();
      await guardar(datosDe(await fijo(c)));
      expect(await b.foto(), c).toEqual(antes);
    }
  });

  test("se cambia el monto, el día, de quién es y con qué; y se deshace", async () => {
    const f = datosDe(await fijo("Internet"));
    await idaYVuelta(() => guardar({ ...f, monto: 800, de: "dos", paga: "cada_quien", dia_pago: 30 }));
    await guardar({ ...f, monto: 800, medio: BBVA, fecha_cargo: "2026-12-28" });
    expect(await fijo("Internet")).toMatchObject({ monto: 800, tarjeta: "BBVA", fecha_cargo: "2026-12-28", medio: BBVA });
  });

  test("subir el precio no cambia lo que ya se debía", async () => {
    await pagarEsto("Renta");
    const antes = neto(await ver("lalo"));
    await idaYVuelta(async () => guardar({ ...datosDe(await fijo("Renta")), monto: 7000 }));
    await guardar({ ...datosDe(await fijo("Renta")), monto: 7000 });
    expect(neto(await ver("lalo"))).toBe(antes);
    // La que sigue ya lleva el precio nuevo, más lo que se debe de diciembre.
    expect(neto(await ver("lalo", ENE30))).toBe(1440 + 1680 - 324);
  });

  test("si todavía no se paga, el precio nuevo vale desde esta quincena", async () => {
    await guardar({ ...datosDe(await fijo("Renta")), monto: 7000 });
    const q = await ver("lalo");
    expect(q.pendientes.find((p) => p.concepto === "Renta")!.monto).toBe(7000);
    expect(q.cuentas.find((c) => c.concepto === "Renta")!.monto).toBe(1680);
  });

  test("cambiar el nombre no vuelve a pedir lo que se pagó antes de esta app", async () => {
    await b.admin(
      `with p as (insert into periods (owner_id, period_date, label, income, budget_fijos, budget_extra)
         values ($1, $2, 'x', 38000, 38000, 0) returning id)
       insert into period_payments (period_id, concept, amount, payment_type, paid_at) select id, 'Internet', 700, 'fijo', $2 from p`,
      [ids.lalo, DIC],
    );
    await idaYVuelta(async () => guardar({ ...datosDe(await fijo("Internet")), concepto: "Izzi" }));
    await guardar({ ...datosDe(await fijo("Internet")), concepto: "Izzi" });
    const q = await ver("lalo");
    expect(q.pendientes.map((p) => p.concepto)).not.toContain("Izzi");
    expect(q.pagado.map((p) => p.concepto)).toEqual(["Izzi"]);
  });

  test("acepta los valores de antes si no cambiaron", async () => {
    await b.admin("update recurring_expenses set interval_type = 'c/21 dias', next_payment_date = '2026-12-02', card_id = $2 where id = $1", [
      ids.internet,
      ids.debito,
    ]);
    const f = await fijo("Internet");
    expect(f).toMatchObject({ intervalo: "c/21 dias", proxima_fecha: "2026-12-02", medio: DEBITO });
    await guardar({ ...datosDe(f), monto: 750 });
    expect(await fijo("Internet")).toMatchObject({ monto: 750, intervalo: "c/21 dias", proxima_fecha: "2026-12-02", medio: DEBITO });
    await expect(guardar({ ...datosDe(f), proxima_fecha: "2026-12-01" })).rejects.toThrow(/^NQ_FECHA$/);
    await guardar({ ...datosDe(f), intervalo: "mensual", dia_pago: 15, medio: EFECTIVO });
    await expect(guardar({ ...datosDe(f), intervalo: "c/21 dias" })).rejects.toThrow(/^NQ_COMBINACION$/);
  });

  test("los de antes que caían en las dos quincenas o en una sola se leen como son", async () => {
    await b.admin("update recurring_expenses set payment_day = 0 where id = $1", [ids.internet]);
    await b.admin("update recurring_expenses set interval_type = 'quincenal' where id = $1", [ids.renta]);
    expect(await fijo("Internet")).toMatchObject({ intervalo: "quincenal", dia_pago: 0 });
    expect(await fijo("Renta")).toMatchObject({ intervalo: "mensual", dia_pago: 15 });
    const antes = [await ver("lalo"), await ver("lalo", ENE30)].map((q) => q.pendientes);
    for (const c of ["Internet", "Renta"]) await guardar(datosDe(await fijo(c)));
    expect([await ver("lalo"), await ver("lalo", ENE30)].map((q) => q.pendientes)).toEqual(antes);
  });

  test("con una tarjeta de crédito que no lo cobra sola, se guarda igual", async () => {
    await b.admin("update recurring_expenses set card_id = $1 where id = $2", [ids.bbva, ids.internet]);
    const f = await fijo("Internet");
    expect(f).toMatchObject({ medio: BBVA, fecha_cargo: null, dia_pago: 15 });
    const antes = await b.foto();
    await guardar(datosDe(f));
    expect(await b.foto()).toEqual(antes);
    await expect(guardar({ ...datosDe(await fijo("Renta")), medio: BBVA })).rejects.toThrow(/^NQ_FECHA$/);
  });

  test("el que paga la otra persona no se cambia ni se quita; uno ajeno no existe", async () => {
    await expect(guardar(datosDe(await fijo("Gas")))).rejects.toThrow(/^NQ_LO_PAGA_OTRO$/);
    await expect(quitar({ que: "fijo", id: ids.gas })).rejects.toThrow(/^NQ_LO_PAGA_OTRO$/);
    await expect(quitar({ que: "fijo", id: ids.secreto })).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await expect(guardar({ ...datosDe(await fijo("Internet")), id: ids.secreto })).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });

  test("quitarlo conserva lo que ya se debía", async () => {
    await pagarEsto("Renta");
    const antes = neto(await ver("lalo"));
    await idaYVuelta(() => quitar({ que: "fijo", id: ids.renta }));
    await quitar({ que: "fijo", id: ids.renta });
    expect(await fijo("Renta")).toBeUndefined();
    expect(neto(await ver("lalo"))).toBe(antes);
    // En la que sigue solo queda lo que se debe de diciembre.
    expect((await ver("lalo", ENE30)).cuentas.filter((c) => c.concepto === "Renta").map((c) => [c.tipo, c.monto])).toEqual([
      ["deuda", 1440],
    ]);
  });

  test("uno que cobra la tarjeta se puede quitar y ya no se cobra", async () => {
    await domiciliar(ids.internet, "2026-12-28");
    await quitar({ que: "fijo", id: ids.internet });
    await b.hoy("2026-12-29");
    await b.rpc("lalo", "preparar_quincena");
    expect(await b.admin("select id from card_expenses")).toEqual([]);
  });

  test("lo que se registró con + también se puede cambiar aquí, y entonces ya no se borra desde Movimientos", async () => {
    const { op } = await registrar(registro({ como: "se_repite", intervalo: "mensual", paga: "yo", dia_pago: 15, concepto: "Agua" }));
    await guardar({ ...datosDe(await fijo("Agua")), monto: 900 });
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Cambiaste Agua$/);
  });
});
