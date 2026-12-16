import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test } from "vitest";
import type { Registro, Resultado } from "@/lib/datos/tipos";
import { crearBase, ids, type Base, type Persona } from "./arnes";
import { BBVA, CASOS, DEBITO, EFECTIVO, registro } from "./casos";

let b: Base;
beforeEach(async () => {
  b = await crearBase();
  return () => b.cerrar();
});

const registrar = (datos: Registro, quien: Persona = "lalo", op: string = randomUUID()) =>
  b.rpc<Resultado>(quien, "registrar", { p_op: op, p_datos: datos });
const deshacer = (op: string, quien: Persona = "lalo") => b.rpc(quien, "deshacer", { p_op: op });

const gastos = () =>
  b.admin(
    `select owner_id, card_id, concept, total_amount, months, purchase_date, is_shared, shared_pct::float, category,
            expense_type, source, inter_person_debt_id is not null as enlazada
       from card_expenses order by created_at`,
  );
const cuotas = () =>
  b.admin(
    "select number, amount, due_period_date, is_paid, paid_at is not null as con_fecha from card_expense_installments order by number",
  );
const deudas = () =>
  b.admin(
    `select debtor_id, creditor_id, concept, amount, due_date, card_id, total_installments, paid_installments, is_paid
       from inter_person_debts`,
  );
const pagos = () =>
  b.admin(
    `select p.owner_id, p.period_date, pp.concept, pp.amount, pp.card_id, pp.payment_type, pp.paid_at,
            pp.covers_period_date, pp.closes_item, pp.operation_id, pp.installment_id is not null as con_cuota
       from period_payments pp join periods p on p.id = pp.period_id`,
  );

describe("registrar", () => {
  test("crédito, de los dos: cuota pendiente y la deuda de Ale enlazada", async () => {
    const op = randomUUID();
    expect(await registrar(registro({ medio: BBVA }), "lalo", op)).toEqual({ op, resumen: "Súper" });
    expect(await gastos()).toEqual([
      {
        owner_id: ids.lalo,
        card_id: ids.bbva,
        concept: "Súper",
        total_amount: 850,
        months: 1,
        purchase_date: "2026-12-16",
        is_shared: true,
        shared_pct: 24,
        category: "alimentacion",
        expense_type: "compra",
        source: "app",
        enlazada: true,
      },
    ]);
    expect(await cuotas()).toEqual([
      { number: 1, amount: 850, due_period_date: "2027-01-14", is_paid: false, con_fecha: false },
    ]);
    expect(await deudas()).toEqual([
      {
        debtor_id: ids.ale,
        creditor_id: ids.lalo,
        concept: "Súper",
        amount: 204,
        due_date: "2026-12-31",
        card_id: ids.bbva,
        total_installments: null,
        paid_installments: 0,
        is_paid: false,
      },
    ]);
    expect(await pagos()).toEqual([]);
  });

  test("efectivo, de los dos: mi parte sale hoy y la deuda vence hoy", async () => {
    const { op } = await registrar(registro());
    expect(await cuotas()).toEqual([
      { number: 1, amount: 850, due_period_date: "2026-12-30", is_paid: true, con_fecha: true },
    ]);
    expect(await pagos()).toEqual([
      {
        owner_id: ids.lalo,
        period_date: "2026-12-30",
        concept: "Súper",
        amount: 646,
        card_id: null,
        payment_type: "extra",
        paid_at: "2026-12-16",
        covers_period_date: "2026-12-30",
        closes_item: true,
        operation_id: op,
        con_cuota: true,
      },
    ]);
    expect(await deudas()).toMatchObject([{ amount: 204, due_date: "2026-12-16", debtor_id: ids.ale }]);
  });

  test("débito, mío: sale completo, de esa tarjeta", async () => {
    await registrar(registro({ medio: DEBITO, de: "mio" }));
    expect(await pagos()).toMatchObject([{ amount: 850, card_id: ids.debito }]);
    expect(await deudas()).toEqual([]);
    expect(await gastos()).toMatchObject([{ is_shared: false, shared_pct: null }]);
  });

  test("efectivo, de Ale: me lo debe todo y a mí no me cuenta", async () => {
    await registrar(registro({ de: "otro" }));
    expect(await deudas()).toMatchObject([{ amount: 850, debtor_id: ids.ale, creditor_id: ids.lalo }]);
    expect(await gastos()).toMatchObject([{ is_shared: true, shared_pct: 100 }]);
    expect(await pagos()).toEqual([]);
  });

  test("a 3 meses, de los dos: la última cuota absorbe el centavo", async () => {
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 1000 }));
    expect(await cuotas()).toMatchObject([
      { number: 1, amount: 333.33, due_period_date: "2027-01-30" },
      { number: 2, amount: 333.33, due_period_date: "2027-02-27" },
      { number: 3, amount: 333.34, due_period_date: "2027-03-30" },
    ]);
    expect(await deudas()).toMatchObject([{ amount: 80, total_installments: 3, due_date: "2027-01-16" }]);
  });

  test("diversión: solo el gasto, con el último presupuesto", async () => {
    await b.admin(
      "insert into fun_budget_periods (period_start, period_end, base_budget) values ('2026-11-30', '2026-12-14', 3500)",
    );
    const antes = await b.foto();
    await registrar(registro({ de: "diversion", concepto: "Cine" }));
    const despues = await b.foto();
    expect(
      await b.admin(
        `select e.concept, e.amount, e.expense_date, e.registered_by, p.period_start, p.period_end, p.base_budget
           from fun_expenses e join fun_budget_periods p on p.id = e.budget_period_id`,
      ),
    ).toEqual([
      {
        concept: "Cine",
        amount: 850,
        expense_date: "2026-12-16",
        registered_by: ids.lalo,
        period_start: "2026-12-15",
        period_end: "2026-12-30",
        base_budget: 3500,
      },
    ]);
    const cambiaron = Object.keys(despues).filter((t) => JSON.stringify(antes[t]) !== JSON.stringify(despues[t]));
    expect(cambiaron).toEqual(["fun_budget_periods", "fun_expenses"]);
  });

  const fijos = () =>
    b.admin(
      `select owner_id, ownership, concept, total_amount, interval_type, payment_day, next_payment_date, card_id,
              next_charge_date, paid_by, category from recurring_expenses where concept = 'Súper'`,
    );

  test("se repite con crédito, de los dos: el día de pago sale del día en que la cobra", async () => {
    await registrar(
      registro({ medio: BBVA, como: "se_repite", intervalo: "mensual", paga: "yo", fecha_cargo: "2026-12-20" }),
    );
    expect(await fijos()).toEqual([
      {
        owner_id: null,
        ownership: "shared",
        concept: "Súper",
        total_amount: 850,
        interval_type: "mensual",
        payment_day: 15,
        next_payment_date: null,
        card_id: ids.bbva,
        next_charge_date: "2026-12-20",
        paid_by: "lalo",
        category: "alimentacion",
      },
    ]);
    expect(await deudas()).toEqual([]);
    expect(await gastos()).toEqual([]);
  });

  test("se repite con crédito cada dos meses: toca cuando la cobra", async () => {
    await registrar(
      registro({ medio: BBVA, de: "mio", como: "se_repite", intervalo: "bimestral", fecha_cargo: "2027-01-05" }),
    );
    expect(await fijos()).toMatchObject([
      { payment_day: 30, next_payment_date: "2027-01-05", next_charge_date: "2027-01-05", paid_by: "each" },
    ]);
  });

  test("se repite en efectivo o débito: sin tarjeta", async () => {
    await registrar(registro({ medio: DEBITO, de: "mio", como: "se_repite", intervalo: "mensual", dia_pago: 30 }));
    expect(await fijos()).toMatchObject([
      { owner_id: ids.lalo, ownership: "lalo", card_id: null, payment_day: 30, next_charge_date: null },
    ]);
  });

  test("se repite cada quincena: toca las dos", async () => {
    await registrar(registro({ como: "se_repite", intervalo: "quincenal", paga: "cada_quien" }), "ale");
    expect(await fijos()).toMatchObject([{ payment_day: 0, paid_by: "each", ownership: "shared" }]);
  });

  test("se repite y lo paga la otra persona", async () => {
    await registrar(registro({ como: "se_repite", intervalo: "anual", paga: "otro", proxima_fecha: "2027-03-10" }));
    expect(await fijos()).toMatchObject([{ paid_by: "ale", next_payment_date: "2027-03-10" }]);
  });

  test("más adelante: queda esperando su fecha", async () => {
    await registrar(registro({ de: "mio", como: "mas_adelante", fecha_pago: "2027-02-05", medio: BBVA }));
    expect(
      await b.admin("select owner_id, concept, amount, projected_date, card_id, is_paid from projections"),
    ).toEqual([
      {
        owner_id: ids.lalo,
        concept: "Súper",
        amount: 850,
        projected_date: "2027-02-05",
        card_id: ids.bbva,
        is_paid: false,
      },
    ]);
  });

  test("Ale registra algo de los dos: lo suyo es 204 y Lalo le debe 646", async () => {
    await registrar(registro(), "ale");
    expect(await pagos()).toMatchObject([{ owner_id: ids.ale, amount: 204 }]);
    expect(await deudas()).toMatchObject([{ debtor_id: ids.lalo, creditor_id: ids.ale, amount: 646 }]);
  });

  test("una compra de otro día cae en su quincena", async () => {
    await registrar(registro({ fecha: "2026-12-10" }));
    expect(await gastos()).toMatchObject([{ purchase_date: "2026-12-10" }]);
    expect(await pagos()).toMatchObject([
      { period_date: "2026-12-14", covers_period_date: "2026-12-14", paid_at: "2026-12-10" },
    ]);
    expect(await deudas()).toMatchObject([{ due_date: "2026-12-10" }]);
  });

  test("limpia el concepto y una categoría desconocida queda en otros", async () => {
    await registrar(registro({ concepto: "  Súper  ", categoria: "inventada" as never }));
    expect(await gastos()).toMatchObject([{ concept: "Súper", category: "otros" }]);
  });

  test.each<[string, Registro, RegExp]>([
    ["más adelante de la otra persona", registro({ de: "otro", como: "mas_adelante", fecha_pago: "2027-02-05" }), /^NQ_COMBINACION$/],
    ["de la otra persona que se repite", registro({ de: "otro", como: "se_repite", intervalo: "mensual", dia_pago: 15 }), /^NQ_COMBINACION$/],
    ["diversión a meses", registro({ de: "diversion", como: "a_meses", meses: 3, medio: BBVA }), /^NQ_COMBINACION$/],
    ["cada quien con crédito", registro({ medio: BBVA, como: "se_repite", intervalo: "mensual", paga: "cada_quien", fecha_cargo: "2026-12-20" }), /^NQ_COMBINACION$/],
    ["paga la otra persona con mi tarjeta", registro({ medio: BBVA, como: "se_repite", intervalo: "mensual", paga: "otro", fecha_cargo: "2026-12-20" }), /^NQ_COMBINACION$/],
    ["se repite entre los dos sin decir quién paga", registro({ como: "se_repite", intervalo: "mensual", dia_pago: 15 }), /^NQ_COMBINACION$/],
    ["a meses en efectivo", registro({ como: "a_meses", meses: 3 }), /^NQ_TARJETA$/],
    ["crédito con una tarjeta de débito", registro({ medio: { tipo: "credito", card_id: ids.debito } }), /^NQ_TARJETA$/],
    ["crédito sin tarjeta", registro({ medio: { tipo: "credito", card_id: null } }), /^NQ_TARJETA$/],
    ["monto 0", registro({ monto: 0 }), /^NQ_MONTO$/],
    ["monto negativo", registro({ monto: -5 }), /^NQ_MONTO$/],
    ["monto enorme", registro({ monto: 1e12 }), /^NQ_MONTO$/],
    ["sin concepto", registro({ concepto: "  " }), /^NQ_CONCEPTO$/],
    ["1 mes", registro({ medio: BBVA, como: "a_meses", meses: 1 }), /^NQ_MESES$/],
    ["61 meses", registro({ medio: BBVA, como: "a_meses", meses: 61 }), /^NQ_MESES$/],
    ["más adelante sin fecha", registro({ de: "mio", como: "mas_adelante" }), /^NQ_FECHA$/],
    ["más adelante en el pasado", registro({ de: "mio", como: "mas_adelante", fecha_pago: "2026-12-15" }), /^NQ_FECHA$/],
    ["una compra de mañana", registro({ fecha: "2026-12-17" }), /^NQ_FECHA$/],
    ["mensual sin día", registro({ de: "mio", como: "se_repite", intervalo: "mensual" }), /^NQ_FECHA$/],
    ["una fecha que no existe", registro({ medio: BBVA, fecha_pago: "2027-02-31" }), /^NQ_FECHA$/],
  ])("rechaza %s y no guarda nada", async (_, datos, error) => {
    const antes = await b.foto();
    await expect(registrar(datos)).rejects.toThrow(error);
    expect(await b.foto()).toEqual(antes);
    expect(await b.admin("select * from app_operations")).toEqual([]);
  });

  test("Ale no puede usar la tarjeta de Lalo", async () => {
    await expect(registrar(registro({ medio: BBVA }), "ale")).rejects.toThrow(/^NQ_TARJETA$/);
  });

  test("sin sesión no se registra", async () => {
    await expect(registrar(registro(), "anon")).rejects.toThrow(/permission denied/);
  });

  test("en la noche del 14 de enero en México sigue siendo esa quincena", async () => {
    await b.ahora("2027-01-15T00:30:00Z"); // 18:30 del 14
    await registrar(registro());
    expect(await pagos()).toMatchObject([{ period_date: "2027-01-14", paid_at: "2027-01-14" }]);
  });
});

describe("repetir y deshacer", () => {
  test("repetir con otros datos no se calla: avisa que ya se había guardado", async () => {
    const op = randomUUID();
    await registrar(registro(), "lalo", op);
    await expect(registrar(registro({ monto: 580 }), "lalo", op)).rejects.toThrow("NQ_YA_GUARDADO");
    expect(await gastos()).toMatchObject([{ total_amount: 850 }]);
  });

  test("el mismo identificador, en serie y a la vez, deja un solo registro", async () => {
    const op = randomUUID();
    const datos = registro();
    const juntos = await Promise.all([1, 2, 3].map(() => registrar(datos, "lalo", op)));
    const despues = await registrar(datos, "lalo", op);
    for (const r of [...juntos, despues]) expect(r).toEqual({ op, resumen: "Súper" });
    expect(await gastos()).toHaveLength(1);
    expect(await pagos()).toHaveLength(1);
    expect(await deudas()).toHaveLength(1);
  });

  test("el identificador de otra persona no sirve", async () => {
    const { op } = await registrar(registro());
    await expect(registrar(registro({ medio: EFECTIVO }), "ale", op)).rejects.toThrow(/^NQ_NO_EXISTE$/);
    expect(await gastos()).toHaveLength(1);
  });

  test.each(CASOS)("deshacer deja la base idéntica: %s", async (_, datos) => {
    await b.admin("insert into fun_budget_periods (period_start, period_end) values ('2026-12-15', '2026-12-30')");
    const antes = await b.foto();
    const { op } = await registrar(datos);
    expect(await b.foto()).not.toEqual(antes);
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);
  });

  test("deshacer dos veces no falla ni cambia nada", async () => {
    const { op } = await registrar(registro());
    await deshacer(op);
    const antes = await b.foto();
    expect(await deshacer(op)).toEqual({ op });
    expect(await b.foto()).toEqual(antes);
  });

  test("no se deshace una compra con una cuota ya pagada en la app vieja", async () => {
    const { op } = await registrar(registro({ medio: BBVA }));
    await b.como("lalo", "update card_expense_installments set is_paid = true, paid_at = now()");
    const antes = await b.foto();
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:$/);
    expect(await b.foto()).toEqual(antes);
  });

  test("no se deshace un fijo que ya tiene un pago o un cargo", async () => {
    const { op } = await registrar(registro({ de: "mio", como: "se_repite", intervalo: "mensual", dia_pago: 15 }));
    const [{ id }] = await b.admin<{ id: string }>("select id from recurring_expenses where concept = 'Súper'");
    await b.admin(
      `with p as (insert into periods (owner_id, period_date) values ('${ids.lalo}', '2026-12-30') returning id)
       insert into period_payments (period_id, concept, amount, recurring_expense_id) select id, 'Súper', 850, '${id}' from p`,
    );
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:/);
    expect(await b.admin("select id from period_payments where recurring_expense_id is not null")).toHaveLength(1);
  });

  test("se deshace aunque la conexión tenga otra zona horaria", async () => {
    const { op } = await registrar(registro());
    await b.como("lalo", `set local timezone = 'Asia/Tokyo'; select public.deshacer('${op}')`);
    expect(await gastos()).toEqual([]);
  });

  test("Ale no deshace un movimiento de Lalo", async () => {
    const { op } = await registrar(registro());
    await expect(deshacer(op, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await expect(deshacer(randomUUID())).rejects.toThrow(/^NQ_NO_EXISTE$/);
    expect(await gastos()).toHaveLength(1);
  });

  test("nadie deshace algo fuera de la lista de tablas", async () => {
    const op = randomUUID();
    await b.como(
      "ale",
      `insert into app_operations (id, owner_id, kind, summary, amount, payload, effects)
       values ('${op}', '${ids.ale}', 'registrar', '', 0, '{}',
               '[{"tabla": "income_config", "antes": null, "despues": {"id": "${ids.ale}"}}]')`,
    );
    await expect(deshacer(op, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });
});
