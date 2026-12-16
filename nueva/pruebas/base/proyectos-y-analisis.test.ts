import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { DatosAbono, DatosAnalisis, DatosDeuda, DatosProyecto, Deuda, Proyecto, Quitar, Resultado } from "@/lib/datos/tipos";
import { crearBase, ids, type Base, type Persona } from "./arnes";
import { acciones, DIC, ENE, libre, neto } from "./ayudas";
import { BBVA, registro } from "./casos";

let b: Base;
const { ver, registrar, pagarEsto, confirmar, deshacer } = acciones(() => b);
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

describe("proyectos", () => {
  const proyectos = (quien: Persona = "lalo") => b.rpc<Proyecto[]>(quien, "proyectos");
  const viaje: DatosProyecto = { nombre: "Viaje", costo: 20000, fecha: "2027-06-01", notas: "Oaxaca", compartido: false };
  const abono = (id: string, cambios: Partial<DatosAbono> = {}): DatosAbono => ({
    id,
    monto: 2000,
    fecha: "2026-12-16",
    nota: null,
    comprobante: null,
    ...cambios,
  });

  test("uno privado solo lo ve su dueño", async () => {
    await idaYVuelta(() => cambiar("guardar_proyecto", viaje));
    await cambiar("guardar_proyecto", viaje);
    expect(await proyectos()).toEqual([
      { ...viaje, id: expect.any(String), abonado: 0, mio: true, abonos: [] },
    ]);
    expect(await proyectos("ale")).toEqual([]);
    const [p] = await proyectos();
    await expect(cambiar("abonar_proyecto", abono(p.id), "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await expect(cambiar("guardar_proyecto", { ...viaje, id: p.id }, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await expect(quitar({ que: "proyecto", id: p.id }, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });

  test("un abono sale en Pagado y baja lo que queda libre, solo a quien lo puso", async () => {
    await cambiar("guardar_proyecto", { ...viaje, compartido: true });
    const [p] = await proyectos();
    const antes = [libre(await ver("lalo")), libre(await ver("ale"))];
    await idaYVuelta(() => cambiar("abonar_proyecto", abono(p.id, { nota: "Vuelo", comprobante: "x/y.pdf" }), "ale"), "ale");
    const { op } = await cambiar("abonar_proyecto", abono(p.id, { nota: "Vuelo", comprobante: "x/y.pdf" }), "ale");
    expect([libre(await ver("lalo")), libre(await ver("ale"))]).toEqual([antes[0], antes[1] - 2000]);
    expect((await ver("ale")).pagado).toEqual([expect.objectContaining({ concepto: "Viaje", mi_parte: 2000, op, origen: "yo" })]);
    expect((await proyectos())[0]).toMatchObject({
      abonado: 2000,
      abonos: [{ monto: 2000, nota: "Vuelo", comprobante: "x/y.pdf", quien: "Ale", mio: false }],
    });
  });

  test("un abono de antes sale en Pagado sin deshacer", async () => {
    await cambiar("guardar_proyecto", viaje);
    const [p] = await proyectos();
    await b.admin("insert into project_payments (project_id, owner_id, amount, paid_at) values ($1, $2, 500, '2026-12-16')", [p.id, ids.lalo]);
    expect((await ver("lalo")).pagado).toEqual([expect.objectContaining({ concepto: "Viaje", op: null, origen: "proyecto" })]);
    const [a] = (await proyectos())[0].abonos;
    await idaYVuelta(() => quitar({ que: "abono", id: a.id }));
  });

  test("quitarlo se lleva mis abonos y se puede deshacer; con abonos de la otra persona no se quita ni se hace privado", async () => {
    await cambiar("guardar_proyecto", { ...viaje, compartido: true });
    const [p] = await proyectos();
    await cambiar("abonar_proyecto", abono(p.id));
    await idaYVuelta(() => quitar({ que: "proyecto", id: p.id }));
    await cambiar("abonar_proyecto", abono(p.id), "ale");
    await expect(quitar({ que: "proyecto", id: p.id })).rejects.toThrow(/^NQ_CON_ABONOS$/);
    await expect(cambiar("guardar_proyecto", { ...viaje, id: p.id })).rejects.toThrow(/^NQ_CON_ABONOS$/);
    await idaYVuelta(() => cambiar("guardar_proyecto", { ...viaje, id: p.id, compartido: true, costo: 25000 }));
    const deAle = (await proyectos())[0].abonos.find((a) => !a.mio)!;
    await expect(quitar({ que: "abono", id: deAle.id })).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });

  test("pide nombre, costo y una fecha que ya haya llegado", async () => {
    await expect(cambiar("guardar_proyecto", { ...viaje, nombre: "" })).rejects.toThrow(/^NQ_CONCEPTO$/);
    await expect(cambiar("guardar_proyecto", { ...viaje, costo: 0 })).rejects.toThrow(/^NQ_MONTO$/);
    await cambiar("guardar_proyecto", viaje);
    const [p] = await proyectos();
    await expect(cambiar("abonar_proyecto", abono(p.id, { fecha: "2026-12-17" }))).rejects.toThrow(/^NQ_FECHA$/);
  });
});

describe("análisis", () => {
  const analisis = (quien: Persona = "lalo", desde = "2026-12-01", hasta = "2026-12-31") =>
    b.rpc<DatosAnalisis>(quien, "analisis", { p_desde: desde, p_hasta: hasta });

  test("cuenta mi parte de lo que compré y de lo que compró la otra persona", async () => {
    await registrar(registro()); // súper de los dos, en efectivo
    await registrar(registro({ de: "mio", concepto: "Tenis", categoria: "ropa", monto: 500 }));
    await registrar(registro({ de: "otro", concepto: "Regalo", categoria: "otros", monto: 100 }));
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 900, de: "mio", concepto: "Refri", fecha_pago: "2026-12-20" }));
    await registrar(registro({ de: "diversion", concepto: "Cine", monto: 200 }));
    const l = await analisis();
    expect(l.ingreso).toBe(76000);
    expect(l.compras).toEqual([
      { concepto: "Súper", categoria: "alimentacion", a_meses: false, monto: 646 },
      { concepto: "Tenis", categoria: "ropa", a_meses: false, monto: 500 },
      { concepto: "Refri", categoria: "alimentacion", a_meses: true, monto: 300 },
    ]);
    expect(l.diversion).toBe(152);
    const a = await analisis("ale");
    expect(a.compras).toEqual([
      { concepto: "Súper", categoria: "alimentacion", a_meses: false, monto: 204 },
      { concepto: "Regalo", categoria: "otros", a_meses: false, monto: 100 },
    ]);
  });

  test("lo que compró la otra persona para sí no aparece", async () => {
    await registrar(registro({ de: "mio", concepto: "Sorpresa" }));
    expect(JSON.stringify(await analisis("ale"))).not.toContain("Sorpresa");
  });

  test("los cargos de un gasto fijo no se cuentan dos veces", async () => {
    await b.admin("update recurring_expenses set card_id = $1, next_charge_date = '2026-12-16' where id = $2", [ids.bbva, ids.internet]);
    await b.rpc("lalo", "preparar_quincena");
    const l = await analisis();
    expect(l.compras).toEqual([]);
    expect(l.fijos.map((f) => f.concepto)).toContain("Internet");
  });

  test("por mes suma lo que salió, con los meses en que no salió nada", async () => {
    await pagarEsto("Renta");
    expect((await analisis("lalo", "2026-11-01", "2026-12-31")).por_mes).toMatchObject([
      { mes: "2026-12", monto: 4560 },
      { mes: "2026-11", monto: 0 },
    ]);
  });
});

describe("deudas de antes", () => {
  const crear = async (cuotas: number | null = null, pagadas = 0) =>
    (
      await b.admin<{ id: string }>(
        `insert into inter_person_debts (creditor_id, debtor_id, concept, amount, due_date, total_installments, paid_installments)
         values ($1, $2, 'Boletos', 500, '2026-12-15', $3, $4) returning id`,
        [ids.lalo, ids.ale, cuotas, pagadas],
      )
    )[0].id;
  const deuda = (id: string, quien: Persona = "lalo") => b.rpc<Deuda>(quien, "deuda", { p_id: id });
  const datos = (id: string): DatosDeuda => ({ id, concepto: "Concierto", monto: 450, fecha: "2026-12-31" });

  test("quien la cobra la corrige o la quita, y se deshace", async () => {
    const id = await crear();
    expect(await deuda(id)).toEqual({ id, concepto: "Boletos", monto: 500, fecha: "2026-12-15", cuotas: null, pagadas: 0, compra: null, futuro: null });
    await idaYVuelta(() => cambiar("cambiar_deuda", datos(id)));
    await cambiar("cambiar_deuda", datos(id));
    expect((await ver("ale", ENE)).cuentas.find((c) => c.id === id)).toMatchObject({ concepto: "Concierto", monto: 450 });
    await idaYVuelta(() => quitar({ que: "deuda", id }));
    await expect(deuda(id, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await expect(cambiar("cambiar_deuda", datos(id), "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await expect(quitar({ que: "deuda", id }, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });

  test("con cuotas ya pagadas, quitarla la da por terminada", async () => {
    const id = await crear(4, 1);
    await idaYVuelta(() => quitar({ que: "deuda", id }));
    await quitar({ que: "deuda", id });
    expect(await b.admin("select is_paid, total_installments from inter_person_debts")).toEqual([{ is_paid: true, total_installments: 1 }]);
    expect(neto(await ver("lalo", DIC))).toBe(1440 + 120 - 324);
  });

  test("la que viene de una compra se cambia desde su tarjeta", async () => {
    await registrar(registro({ medio: BBVA }));
    const { id } = (await ver("lalo", ENE)).cuentas.find((c) => c.tipo === "deuda")!;
    expect((await deuda(id)).compra).toEqual({ card_id: ids.bbva, tarjeta: "BBVA" });
    await expect(cambiar("cambiar_deuda", datos(id))).rejects.toThrow(/^NQ_COMBINACION$/);
    await expect(quitar({ que: "deuda", id })).rejects.toThrow(/^NQ_COMBINACION$/);
  });

  test("una ya saldada no se toca", async () => {
    const id = await crear();
    await confirmar({ periodo: DIC, neto: 500, lineas: [{ tipo: "deuda", id }] });
    await expect(cambiar("cambiar_deuda", datos(id))).rejects.toThrow(/^NQ_YA_PAGADO$/);
  });
});
