// Gastos extra en cualquier quincena, y de qué es cada peso para la gráfica de Inicio.
import { beforeEach, describe, expect, test } from "vitest";
import type { DatosAnalisis, Deuda, Quincena } from "@/lib/datos/tipos";
import { crearBase, ids, type Base } from "./arnes";
import { acciones, DIC, ENE, libre } from "./ayudas";
import { BBVA, EFECTIVO, registro } from "./casos";

let b: Base;
beforeEach(async () => {
  b = await crearBase();
  return () => b.cerrar();
});
const { ver, registrar, confirmar, deshacer, pagarEsto, credito } = acciones(() => b);

const reyes = registro({ concepto: "Reyes", categoria: "otros", monto: 1000, como: "mas_adelante", fecha_pago: "2027-01-05" });
const futuros = () => b.admin("select concept, amount, projected_date, category, shared_pct::float, is_paid from projections");
const deudas = () => b.admin("select concept, amount, due_date, card_id, is_paid from inter_person_debts order by created_at, amount desc");
const de = (q: Quincena, concepto: string) =>
  [...q.pendientes, ...q.pagado, ...q.cuentas].filter((x) => x.concepto === concepto).map((x) => x.grupo);

describe("algo para otra quincena, de los dos", () => {
  test("queda esperando en esa quincena, con la parte de cada quien", async () => {
    const antes = { dic: libre(await ver()), ene: libre(await ver("lalo", ENE)), ale: libre(await ver("ale", ENE)) };
    await registrar(reyes);
    expect(await futuros()).toEqual([
      { concept: "Reyes", amount: 1000, projected_date: "2027-01-05", category: "otros", shared_pct: 24, is_paid: false },
    ]);
    expect(await deudas()).toEqual([{ concept: "Reyes", amount: 240, due_date: "2027-01-05", card_id: null, is_paid: false }]);

    const ene = await ver("lalo", ENE);
    expect(ene.pendientes.find((p) => p.concepto === "Reyes")).toMatchObject({ tipo: "futuro", monto: 1000, mi_parte: 760, parte_otro: 240 });
    expect(ene.cuentas.find((c) => c.concepto === "Reyes")).toMatchObject({ monto: 240, acreedor: "yo", estado: "pendiente", vence: "2027-01-05" });
    expect(libre(ene)).toBe(antes.ene - 760);
    expect(libre(await ver("ale", ENE))).toBe(antes.ale - 240);
    expect(libre(await ver())).toBe(antes.dic);
  });

  test("si costó otra cantidad, la parte de Ale se corrige; deshacer la regresa", async () => {
    await registrar(reyes);
    const { op } = await pagarEsto("Reyes", { monto: 1100, fin: ENE });
    expect(await deudas()).toMatchObject([{ amount: 264 }]);
    expect(await b.admin("select amount from period_payments where concept = 'Reyes'")).toEqual([{ amount: 836 }]);
    await deshacer(op);
    expect(await deudas()).toMatchObject([{ amount: 240 }]);
    expect(await futuros()).toMatchObject([{ amount: 1000, is_paid: false }]);
  });

  test("si Ale ya había dado su parte, lo que costó de más se vuelve otra deuda", async () => {
    await registrar(reyes);
    const c = (await ver("lalo", ENE)).cuentas.find((x) => x.concepto === "Reyes")!;
    await confirmar({ periodo: ENE, neto: 240, lineas: [{ tipo: "deuda", id: c.id }] });
    await pagarEsto("Reyes", { monto: 1100, fin: ENE });
    expect(await deudas()).toMatchObject([
      { amount: 240, is_paid: true },
      { amount: 24, is_paid: false },
    ]);
  });

  test("borrarlo quita las dos cosas", async () => {
    const antes = await b.foto();
    const { op } = await registrar(reyes);
    await deshacer(op);
    expect(await futuros()).toEqual([]);
    expect(await deudas()).toEqual([]);
    expect((await b.foto()).projections).toEqual(antes.projections);
  });

  test("su deuda no se cambia suelta: dice de qué día es", async () => {
    await registrar(reyes);
    const [{ id }] = await b.admin<{ id: string }>("select id from inter_person_debts");
    expect(await b.rpc<Deuda>("lalo", "deuda", { p_id: id })).toMatchObject({ compra: null, futuro: "2027-01-05" });
    await expect(
      b.rpc("lalo", "cambiar_deuda", { p_op: crypto.randomUUID(), p_datos: { id, concepto: "X", monto: 1, fecha: null } }),
    ).rejects.toThrow("NQ_COMBINACION");
  });
});

test("un gasto de una quincena que ya pasó cuenta en esa", async () => {
  const antes = libre(await ver("lalo", "2026-12-14"));
  await registrar(registro({ concepto: "Posada", monto: 500, de: "mio", fecha: "2026-12-12" }));
  const q = await ver("lalo", "2026-12-14");
  expect(q.pagado.map((p) => p.concepto)).toContain("Posada");
  expect(libre(q)).toBe(antes - 500);
  expect(q.extras.map((e) => e.concepto)).toEqual(["Posada"]);
  expect((await ver()).extras).toEqual([]);
});

describe("los gastos extra de una quincena", () => {
  test("trae lo que se registró en ella y cuándo se paga", async () => {
    const contado = await registrar(registro());
    await registrar(registro({ concepto: "Libro", monto: 300, medio: BBVA, de: "mio", categoria: "otros" }));
    await registrar(registro({ concepto: "Sala", monto: 12000, medio: BBVA, de: "mio", categoria: "hogar", como: "a_meses", meses: 12 }));
    await registrar(registro({ de: "diversion", concepto: "Cine" }));
    await registrar(registro({ concepto: "Agua", como: "se_repite", intervalo: "mensual", dia_pago: 15, paga: "yo" }));
    const { extras } = await ver();
    expect(extras).toHaveLength(3);
    expect(extras.find((e) => e.concepto === "Súper")).toMatchObject({
      categoria: "alimentacion",
      fecha: "2026-12-16",
      monto: 850,
      mi_parte: 646,
      tarjeta: null,
      se_paga: null,
      meses: 1,
      op: contado.op,
      registro: { concepto: "Súper", monto: 850, fecha: "2026-12-16" },
    });
    expect(extras.find((e) => e.concepto === "Libro")).toMatchObject({ tarjeta: "BBVA", se_paga: "2026-12-31", mi_parte: 300 });
    expect(extras.find((e) => e.concepto === "Sala")).toMatchObject({ meses: 12, se_paga: "2027-01-15" });
  });

  test("lo apuntado para después sale en su quincena, no en la de hoy", async () => {
    await registrar(reyes);
    expect((await ver()).extras).toEqual([]);
    expect((await ver("lalo", ENE)).extras).toMatchObject([
      { concepto: "Reyes", fecha: "2027-01-05", monto: 1000, mi_parte: 760, se_paga: "2027-01-05" },
    ]);
    await pagarEsto("Reyes", { fin: ENE });
    expect((await ver("lalo", ENE)).extras).toMatchObject([{ concepto: "Reyes", se_paga: null }]);
  });

  test("Ale no ve los de Lalo", async () => {
    await registrar(registro({ de: "mio", concepto: "Sorpresa" }));
    expect((await ver("ale")).extras).toEqual([]);
  });
});

describe("de qué es cada peso", () => {
  test("fijos, gastos, deudas y ahorro, antes y después de pagar", async () => {
    await credito("lalo", "lalo", 5000, ids.lalo);
    await registrar(registro({ concepto: "Sala", monto: 12000, medio: BBVA, de: "mio", como: "a_meses", meses: 12, fecha_pago: "2026-12-16" }));
    await registrar(registro({ concepto: "Libro", monto: 300, medio: BBVA, de: "mio", fecha_pago: "2026-12-16" }));
    await registrar(registro({ concepto: "CETES", monto: 2000, de: "mio", categoria: "inversiones" }));
    await registrar(
      registro({ concepto: "Fondo", monto: 500, de: "mio", categoria: "inversiones", medio: EFECTIVO, como: "se_repite", intervalo: "quincenal" }),
    );
    const q = await ver();
    expect(q.pendientes.find((p) => p.concepto === "Renta")).toMatchObject({ grupo: "fijos", categoria: "vivienda" });
    expect(de(q, "Carro")).toEqual(["deudas"]);
    expect(de(q, "Sala")).toEqual(["deudas"]);
    expect(de(q, "Libro")).toEqual(["gastos"]);
    expect(de(q, "CETES")).toEqual(["ahorro"]);
    expect(de(q, "Fondo")).toEqual(["ahorro"]);
    for (const que of ["Renta", "Carro", "Sala", "Libro", "Fondo"]) await pagarEsto(que);
    const despues = await ver();
    expect(despues.pagado.find((p) => p.concepto === "Renta")).toMatchObject({ grupo: "fijos", categoria: "vivienda" });
    expect(de(despues, "Carro")).toEqual(["deudas"]);
    expect(de(despues, "Sala")).toEqual(["deudas"]);
    expect(de(despues, "Libro")).toEqual(["gastos"]);
    expect(de(despues, "Fondo")).toEqual(["ahorro"]);
  });

  test("lo que le debo a la otra persona, y lo que abono a un proyecto", async () => {
    await registrar(registro(), "ale");
    const [{ id }] = await b.admin<{ id: string }>(
      "insert into projects (owner_id, name, total_cost) values ($1, 'Viaje', 9000) returning id", [ids.lalo]); // prettier-ignore
    await b.rpc("lalo", "abonar_proyecto", {
      p_op: crypto.randomUUID(),
      p_datos: { id, monto: 400, fecha: "2026-12-16", nota: null, comprobante: null },
    });
    const q = await ver();
    expect(q.cuentas.find((c) => c.concepto === "Gas")).toMatchObject({ grupo: "fijos" });
    expect(de(q, "Súper")).toEqual(["gastos"]);
    expect(de(q, "Viaje")).toEqual(["ahorro"]);
  });

  test("lo que le debo de una compra a meses cuenta como deuda, también cuando ya se lo di", async () => {
    await registrar(registro({ concepto: "Sala", monto: 12000, medio: BBVA, como: "a_meses", meses: 12, fecha_pago: "2026-12-16" }));
    const q = await ver("ale");
    const sala = q.cuentas.find((c) => c.concepto === "Sala")!;
    expect(sala).toMatchObject({ monto: 240, grupo: "deudas" });
    await confirmar({ periodo: DIC, neto: 240, lineas: [{ tipo: "deuda", id: sala.id }] });
    expect((await ver("ale")).pagado).toMatchObject([{ concepto: "Pago a Lalo: Sala", mi_parte: 240, grupo: "deudas" }]);
  });

  test("los pagos de antes se reconocen por su nombre", async () => {
    await b.admin(
      `with p as (insert into periods (owner_id, period_date, income, budget_fijos) values ($1, '2026-11-29', 38000, 38000)
         on conflict (owner_id, period_date) do update set income = excluded.income returning id)
       insert into period_payments (period_id, concept, amount, payment_type, paid_at)
       select id, x.c, 100, 'fijo', '2026-11-16' from p, (values ('Renta'), ('Tacos')) x(c)`,
      [ids.lalo],
    );
    const q = await ver("lalo", "2026-11-29");
    expect(de(q, "Renta")).toContain("fijos");
    expect(q.pagado.find((p) => p.concepto === "Tacos")).toMatchObject({ grupo: "gastos" });
  });

  test("Análisis reparte cada mes igual", async () => {
    await pagarEsto("Renta");
    await registrar(registro({ concepto: "CETES", monto: 2000, de: "mio", categoria: "inversiones" }));
    await registrar(registro({ monto: 100, de: "mio" }));
    const a = await b.rpc<DatosAnalisis>("lalo", "analisis", { p_desde: "2026-12-01", p_hasta: "2026-12-31" });
    expect(a.por_mes).toEqual([{ mes: "2026-12", monto: 6660, grupos: { fijos: 4560, gastos: 100, deudas: 0, ahorro: 2000 } }]);
  });

  test("lo apuntado para después también cuenta en Análisis", async () => {
    await registrar(reyes);
    const ver = async (quien: "lalo" | "ale") =>
      (await b.rpc<DatosAnalisis>(quien, "analisis", { p_desde: "2027-01-01", p_hasta: "2027-01-31" })).compras;
    expect(await ver("lalo")).toEqual([{ concepto: "Reyes", categoria: "otros", a_meses: false, monto: 760 }]);
    expect(await ver("ale")).toEqual([{ concepto: "Reyes", categoria: "otros", a_meses: false, monto: 240 }]);
  });
});
