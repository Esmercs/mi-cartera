import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test } from "vitest";
import type { Quincena, Registro } from "@/lib/datos/tipos";
import { crearBase, ids, type Base, type Persona } from "./arnes";
import { BBVA, registro } from "./casos";

const DIC = "2026-12-30";
const ENE = "2027-01-14";
const ENE30 = "2027-01-30";

let b: Base;
beforeEach(async () => {
  b = await crearBase();
  return () => b.cerrar();
});

const ver = (quien: Persona, fin = DIC) => b.rpc<Quincena>(quien, "quincena", { p_fin: fin });
const registrar = (datos: Registro, quien: Persona = "lalo") =>
  b.rpc(quien, "registrar", { p_op: randomUUID(), p_datos: datos });
const breve = (q: Quincena) =>
  Object.fromEntries(q.pendientes.map((p) => [p.concepto, [p.monto, p.mi_parte, p.parte_otro, p.vencido]]));
const cuentas = (q: Quincena, estado = "pendiente") =>
  Object.fromEntries(q.cuentas.filter((c) => c.estado === estado).map((c) => [c.concepto, [c.monto, c.acreedor]]));

/** Un pago como lo guarda la app vieja: sin identificadores, solo concepto y tarjeta. */
async function pagoViejo(quien: "lalo" | "ale", fila: { concept: string; amount: number; card_id?: string; installment_id?: string; fin?: string }) {
  const [{ id }] = await b.admin<{ id: string }>(
    `insert into periods (owner_id, period_date, income) values ($1, $2, 0)
       on conflict (owner_id, period_date) do update set period_date = excluded.period_date returning id`,
    [ids[quien], fila.fin ?? DIC],
  );
  await b.como(
    quien,
    "insert into period_payments (period_id, concept, amount, card_id, installment_id, paid_at) values ($1, $2, $3, $4, $5, '2026-12-16')",
    [id, fila.concept, fila.amount, fila.card_id ?? null, fila.installment_id ?? null],
  );
}

describe("quincena: lo que toca pagar", () => {
  test("sin decir cuál, es la de hoy", async () => {
    await b.hoy("2027-01-03");
    expect(await b.rpc("lalo", "quincena", { p_fin: null })).toMatchObject({ fin: ENE, es_actual: true });
  });

  test("Lalo: lo suyo y lo que adelanta; lo que paga Ale no", async () => {
    const q = await ver("lalo");
    expect(breve(q)).toEqual({
      Renta: [6000, 4560, 1440, false],
      Internet: [700, 700, 0, false],
      Luz: [500, 380, 120, false],
    });
    expect(q).toMatchObject({
      hoy: "2026-12-16",
      inicio: "2026-12-15",
      fin: DIC,
      es_actual: true,
      ingreso: 38000,
      yo: "lalo",
      pareja: { id: ids.ale, nombre: "Ale" },
      pagado: [],
      anteriores: null,
      diversion: { presupuesto: 4000, gastado: 0, gastos: [] },
    });
    expect(q.pendientes.find((p) => p.concepto === "Luz")).toEqual({
      tipo: "fijo",
      id: ids.luz,
      concepto: "Luz",
      cubre: DIC,
      vence: "2026-12-20",
      vencido: false,
      monto: 500,
      mi_parte: 380,
      parte_otro: 120,
      card_id: null,
      tarjeta: null,
      tarjeta_credito: false,
      variable: true,
      cuota: null,
      cuotas: null,
      categoria: "servicios",
      grupo: "fijos",
    });
  });

  test("Ale: lo suyo y el gas, que adelanta", async () => {
    const q = await ver("ale");
    expect(breve(q)).toEqual({ Secreto: [999, 999, 0, false], Gas: [426.32, 102.32, 324, false] });
    expect(q.ingreso).toBe(12000);
  });

  test("lo de Ale no trae nada personal de Lalo, ni al revés", async () => {
    await registrar(registro({ de: "mio", concepto: "Sorpresa", medio: BBVA }));
    for (const fin of [DIC, ENE]) {
      expect(JSON.stringify(await ver("ale", fin))).not.toMatch(/Internet|Sorpresa|BBVA/);
      expect(JSON.stringify(await ver("lalo", fin))).not.toMatch(/Secreto/);
    }
  });

  test("un fijo de los dos, cada quien lo suyo: solo mi parte", async () => {
    await b.admin(`update recurring_expenses set paid_by = 'each' where id = '${ids.renta}'`);
    expect(breve(await ver("lalo")).Renta).toEqual([4560, 4560, 0, false]);
    expect(breve(await ver("ale")).Renta).toEqual([1440, 1440, 0, false]);
    expect(cuentas(await ver("lalo")).Renta).toBeUndefined();
  });

  test("los fijos del día 30 tocan en la otra quincena, y los de cada quincena en las dos", async () => {
    await b.admin(`update recurring_expenses set payment_day = 30 where id = '${ids.internet}'`);
    await b.admin(`update recurring_expenses set payment_day = 0, interval_type = 'quincenal' where id = '${ids.renta}'`);
    expect(Object.keys(breve(await ver("lalo", DIC))).sort()).toEqual(["Luz", "Renta"]);
    expect(Object.keys(breve(await ver("lalo", ENE))).sort()).toEqual(["Internet", "Renta"]);
  });

  test("una compra que se llama igual que un fijo no lo marca como pagado", async () => {
    await registrar(registro({ concepto: "Gas", de: "mio", monto: 500 }), "ale");
    expect(breve(await ver("ale")).Gas).toEqual([426.32, 102.32, 324, false]);
  });

  test("pagar el fijo en la app vieja sí lo marca, completo o en parte", async () => {
    await pagoViejo("ale", { concept: "Gas", amount: 102.32 });
    expect(breve(await ver("ale")).Gas).toBeUndefined();

    await pagoViejo("lalo", { concept: "Renta", amount: 2280 });
    expect(breve(await ver("lalo")).Renta).toEqual([3000, 2280, 720, false]);
  });

  test("una cuota de los dos se ve completa, con la parte de cada quien", async () => {
    await registrar(registro({ medio: BBVA }));
    const q = await ver("lalo", ENE);
    expect(q.pendientes.find((p) => p.concepto === "Súper")).toMatchObject({
      tipo: "cuota",
      monto: 850,
      mi_parte: 646,
      parte_otro: 204,
      vence: "2026-12-31",
      cubre: ENE,
      card_id: ids.bbva,
      tarjeta: "BBVA",
      tarjeta_credito: true,
      variable: false,
      cuota: null,
      cuotas: null,
    });
    expect(breve(await ver("lalo", DIC)).Súper).toBeUndefined();
  });

  test("una cuota que le toca completa a la otra persona igual sale de mi cuenta", async () => {
    await registrar(registro({ medio: BBVA, de: "otro" }));
    expect(breve(await ver("lalo", ENE)).Súper).toEqual([850, 0, 850, false]);
  });

  test("un fijo recién registrado aparece desde la quincena en que se registró, no antes", async () => {
    await registrar(registro({ de: "mio", como: "se_repite", intervalo: "mensual", dia_pago: 15 }));
    expect(breve(await ver("lalo", DIC)).Súper).toEqual([850, 850, 0, false]);
    expect(breve(await ver("lalo", "2026-11-29")).Súper).toBeUndefined();
  });

  test("una compra a meses dice qué cuota es", async () => {
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 1000 }));
    const q = await ver("lalo", ENE30);
    expect(q.pendientes.find((p) => p.concepto === "Súper")).toMatchObject({ cuota: 1, cuotas: 3, monto: 333.33 });
  });

  test("lo de más adelante aparece en su quincena", async () => {
    await registrar(registro({ de: "mio", como: "mas_adelante", fecha_pago: "2027-01-10" }));
    expect(breve(await ver("lalo", DIC)).Súper).toBeUndefined();
    expect((await ver("lalo", ENE)).pendientes.find((p) => p.concepto === "Súper")).toMatchObject({
      tipo: "futuro",
      vence: "2027-01-10",
      monto: 850,
      mi_parte: 850,
    });
  });

  describe("créditos", () => {
    const credito = (de: string, paga: string, saldo: number, dueno: string | null = null) =>
      b.admin(
        `with c as (insert into credits (owner_id, ownership, paid_by, name, principal, term_months, monthly_payment, payment_day, started_at, created_at)
           values (${dueno ? `'${dueno}'` : "null"}, '${de}', '${paga}', 'Carro', 10000, 10, 1000, 15, '2026-06-01', '2026-06-01') returning id)
         insert into credit_movements (credit_id, kind, amount, effective_date) select id, 'disbursement', ${saldo}, '2026-06-01' from c`,
      );

    test("de los dos, lo pago yo: la mensualidad completa", async () => {
      await credito("shared", "lalo", 8000);
      expect(breve(await ver("lalo")).Carro).toEqual([1000, 760, 240, false]);
      expect(cuentas(await ver("ale")).Carro).toEqual([240, "otro"]);
      expect(breve(await ver("ale")).Carro).toBeUndefined();
    });

    test("el último pago no pide más que el saldo", async () => {
      await credito("lalo", "each", 300, ids.lalo);
      expect(breve(await ver("lalo")).Carro).toEqual([300, 300, 0, false]);
    });
  });
});

describe("quincena: fijos que cobra la tarjeta", () => {
  beforeEach(async () => {
    await b.admin(
      `update recurring_expenses set card_id = '${ids.bbva}', next_charge_date = '2026-12-16' where id = '${ids.renta}'`,
    );
  });

  test("al hacerse el cargo se ve la cuota y no el fijo", async () => {
    expect((await ver("lalo")).pendientes.filter((p) => p.concepto === "Renta")).toMatchObject([{ tipo: "fijo" }]);
    await b.rpc("lalo", "preparar_quincena");
    expect((await ver("lalo")).pendientes.filter((p) => p.concepto === "Renta")).toMatchObject([
      { tipo: "cuota", monto: 6000, mi_parte: 4560, parte_otro: 1440, variable: true },
    ]);
    // Ale lo sigue debiendo una vez.
    expect(cuentas(await ver("ale")).Renta).toEqual([1440, "otro"]);
  });

  test("la cuota pagada tampoco hace reaparecer el fijo", async () => {
    await b.rpc("lalo", "preparar_quincena");
    await b.como("lalo", "update card_expense_installments set is_paid = true, paid_at = now()");
    expect(breve(await ver("lalo")).Renta).toBeUndefined();
  });

  test("si la tarjeta lo cobra en la otra quincena del mes, no sale dos veces", async () => {
    await b.admin(`update recurring_expenses set next_charge_date = '2027-01-05' where id = '${ids.renta}'`);
    await b.hoy("2027-01-05");
    await b.rpc("lalo", "preparar_quincena");
    expect(breve(await ver("lalo", ENE)).Renta).toEqual([6000, 4560, 1440, false]);
    expect(breve(await ver("lalo", ENE30)).Renta).toBeUndefined();
  });

  test("si ya se pagó antes del cargo, el cargo no se vuelve a pedir", async () => {
    await pagoViejo("lalo", { concept: "Renta", amount: 4560, card_id: ids.bbva });
    await b.rpc("lalo", "preparar_quincena");
    expect(breve(await ver("lalo")).Renta).toBeUndefined();
  });
});

describe("quincena: lo vencido", () => {
  const cuotaVieja = () =>
    b.admin(
      `with e as (insert into card_expenses (owner_id, card_id, concept, total_amount, purchase_date)
         values ('${ids.lalo}', '${ids.bbva}', 'Zapatos', 900, '2026-10-01') returning id)
       insert into card_expense_installments (expense_id, number, amount, due_period_date) select id, 1, 900, '2026-10-30' from e`,
    );

  test("una cuota de octubre sale vencida en la quincena actual, y solo ahí", async () => {
    await cuotaVieja();
    expect(breve(await ver("lalo")).Zapatos).toEqual([900, 900, 0, true]);
    expect(breve(await ver("lalo", ENE)).Zapatos).toBeUndefined();
    expect(breve(await ver("lalo", "2026-10-30")).Zapatos).toEqual([900, 900, 0, false]);
  });

  test("un fijo por fecha y algo de más adelante también vencen", async () => {
    await b.admin(
      `insert into projections (owner_id, concept, amount, projected_date) values ('${ids.lalo}', 'Llantas', 5000, '2026-12-01')`,
    );
    await b.hoy("2027-01-05");
    const p = breve(await ver("lalo", ENE));
    expect(p.Luz).toEqual([500, 380, 120, true]);
    expect(p.Llantas).toEqual([5000, 5000, 0, true]);
  });

  test("un ajuste de saldo, sin fecha, nunca sale", async () => {
    await b.admin(
      `with e as (insert into card_expenses (owner_id, card_id, concept, total_amount, expense_type)
         values ('${ids.lalo}', '${ids.bbva}', 'Ajuste', 900, 'ajuste') returning id)
       insert into card_expense_installments (expense_id, number, amount) select id, 1, 900 from e`,
    );
    expect(breve(await ver("lalo")).Ajuste).toBeUndefined();
  });

  test("un fijo mensual sin pagar vence solo desde la primera quincena en la app nueva", async () => {
    // La primera es la que termina el 14 de enero. Los fijos del 15 de diciembre no se reclaman.
    await b.hoy("2027-01-16");
    expect(breve(await ver("lalo", ENE30))).toMatchObject({ Renta: [6000, 4560, 1440, false] });
    expect((await ver("lalo", ENE30)).pendientes.filter((p) => p.concepto === "Renta")).toHaveLength(1);

    await b.hoy("2027-02-16");
    const renta = (await ver("lalo", "2027-02-27")).pendientes.filter((p) => p.concepto === "Renta");
    expect(renta.map((p) => [p.cubre, p.vencido])).toEqual([
      [ENE30, true],
      ["2027-02-27", false],
    ]);
  });

  test("un fijo no vence en quincenas anteriores a que existiera", async () => {
    await b.admin(`update recurring_expenses set created_at = '2027-02-10' where id = '${ids.renta}'`);
    await b.hoy("2027-02-16");
    const renta = (await ver("lalo", "2027-02-27")).pendientes.filter((p) => p.concepto === "Renta");
    expect(renta.map((p) => p.cubre)).toEqual(["2027-02-27"]);
  });
});

describe("quincena: lo pagado", () => {
  test("mis pagos y lo que ya le pagué a la otra persona", async () => {
    await registrar(registro());
    await b.como(
      "lalo",
      `insert into internal_debt_settlements (recurring_expense_id, period_date, payer, amount, paid_at, paid_by_user_id)
       values ('${ids.gas}', '${DIC}', 'lalo', 324, '2026-12-16', '${ids.lalo}')`,
    );
    const q = await ver("lalo");
    expect(q.pagado.map((p) => [p.concepto, p.mi_parte, p.origen, p.op !== null])).toEqual(
      expect.arrayContaining([
        ["Súper", 646, "yo", true],
        ["Gas", 324, "antes", false],
      ]),
    );
    expect(q.pagado).toHaveLength(2);
  });

  test("una cuota de los dos pagada en la app vieja cuenta solo mi parte", async () => {
    await registrar(registro({ medio: BBVA }));
    const [{ id }] = await b.admin<{ id: string }>("select id from card_expense_installments");
    await pagoViejo("lalo", { concept: "Súper", amount: 850, card_id: ids.bbva, installment_id: id });
    expect((await ver("lalo")).pagado).toMatchObject([
      { concepto: "Súper", mi_parte: 646, op: null, origen: "antes", tarjeta: "BBVA" },
    ]);
  });
});

describe("quincena: cuentas entre los dos", () => {
  test("los fijos que adelanta cada quien", async () => {
    expect(cuentas(await ver("lalo"))).toEqual({ Renta: [1440, "yo"], Luz: [120, "yo"], Gas: [324, "otro"] });
    expect(cuentas(await ver("ale"))).toEqual({ Renta: [1440, "otro"], Luz: [120, "otro"], Gas: [324, "yo"] });
  });

  test("lo saldado se separa, y lo convertido en deuda no se repite", async () => {
    await b.admin(
      `insert into internal_debt_settlements (recurring_expense_id, period_date, payer, amount, paid_by_user_id) values
         ('${ids.gas}', '${DIC}', 'lalo', 324, '${ids.ale}'), ('${ids.luz}', '${DIC}', 'ale', 0, '${ids.lalo}')`,
    );
    const q = await ver("lalo");
    expect(cuentas(q)).toEqual({ Renta: [1440, "yo"] });
    expect(cuentas(q, "saldada")).toEqual({ Gas: [324, "otro"] });
  });

  test("una compra de los dos con tarjeta se debe hasta la próxima quincena", async () => {
    await registrar(registro({ medio: BBVA }));
    for (const [quien, acreedor] of [["lalo", "yo"], ["ale", "otro"]] as const) {
      expect(cuentas(await ver(quien, DIC)).Súper).toBeUndefined();
      expect(cuentas(await ver(quien, DIC), "proxima")).toEqual({ Súper: [204, acreedor] });
      expect(cuentas(await ver(quien, ENE)).Súper).toEqual([204, acreedor]);
    }
  });

  test("con efectivo se debe desde hoy, y una deuda atrasada se arrastra", async () => {
    await registrar(registro());
    expect(cuentas(await ver("ale")).Súper).toEqual([204, "otro"]);
    await b.hoy("2027-02-16");
    expect(cuentas(await ver("ale", "2027-02-27")).Súper).toEqual([204, "otro"]);
  });

  test("avisa de lo que quedó sin saldar desde la primera quincena, sin contar deudas", async () => {
    await registrar(registro());
    await b.admin(`update recurring_expenses set is_active = false where id = '${ids.luz}'`);
    await b.hoy("2027-01-16");
    expect((await ver("lalo", ENE30)).anteriores).toBeNull();
    await b.hoy("2027-02-16");
    expect((await ver("lalo", "2027-02-27")).anteriores).toEqual({ fin: ENE30, neto: 1116 }); // 1440 − 324
    expect((await ver("ale", "2027-02-27")).anteriores).toEqual({ fin: ENE30, neto: -1116 });
  });
});

test("diversión: lo gastado, quién y cuánto queda", async () => {
  await registrar(registro({ de: "diversion", concepto: "Cine", monto: 300 }));
  await registrar(registro({ de: "diversion", concepto: "Cena", monto: 1100 }), "ale");
  const { diversion } = await ver("lalo");
  expect(diversion).toMatchObject({ presupuesto: 4000, gastado: 1400 });
  expect(diversion.gastos).toEqual(
    expect.arrayContaining([
      { concepto: "Cine", monto: 300, fecha: "2026-12-16", quien: "Lalo" },
      { concepto: "Cena", monto: 1100, fecha: "2026-12-16", quien: "Ale" },
    ]),
  );
});

test("cualquier fecha lleva a su quincena, y consultar no escribe nada", async () => {
  const antes = await b.foto();
  const q = await b.como<{ r: Quincena }>("lalo", "set transaction read only").then(() => ver("lalo", "2027-01-03"));
  expect(q).toMatchObject({ inicio: "2026-12-31", fin: ENE, es_actual: false, ingreso: 38000 });
  expect(await b.foto()).toEqual(antes);
  expect(await b.admin("select id from periods")).toEqual([]);
});

test("sin una cuenta aprobada no se ve nada", async () => {
  await b.admin(`update profiles set status = 'pending' where id = '${ids.ale}'`);
  await expect(ver("ale")).rejects.toThrow(/^NQ_SIN_ACCESO$/);
  await expect(b.rpc("ale", "preparar_quincena")).rejects.toThrow(/^NQ_SIN_ACCESO$/);
});
