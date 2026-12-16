import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test } from "vitest";
import type { Pago, Pendiente, Quincena, Registro, Resultado } from "@/lib/datos/tipos";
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

const ver = (quien: Persona = "lalo", fin = DIC) => b.rpc<Quincena>(quien, "quincena", { p_fin: fin });
const registrar = (datos: Registro, quien: Persona = "lalo", op: string = randomUUID()) =>
  b.rpc<Resultado>(quien, "registrar", { p_op: op, p_datos: datos });
const pagar = (datos: Pago, quien: Persona = "lalo", op: string = randomUUID()) =>
  b.rpc<Resultado>(quien, "pagar", { p_op: op, p_datos: datos });
const deshacer = (op: string, quien: Persona = "lalo") => b.rpc(quien, "deshacer", { p_op: op });

async function pendiente(concepto: string, fin = DIC, quien: Persona = "lalo"): Promise<Pendiente> {
  const p = (await ver(quien, fin)).pendientes.find((x) => x.concepto === concepto);
  if (!p) throw new Error(`No está pendiente: ${concepto}`);
  return p;
}
/** Paga algo de la lista. Sin monto, completo. */
async function pagarEsto(
  concepto: string,
  { monto, falta = false, fin = DIC, quien = "lalo" as Persona }: { monto?: number; falta?: boolean; fin?: string; quien?: Persona } = {},
) {
  const { tipo, id, cubre, monto: todo } = await pendiente(concepto, fin, quien);
  return pagar({ periodo: fin, pagos: [{ tipo, id, cubre, monto: monto ?? todo, es_total: !falta }] }, quien);
}
const buscar = (q: Quincena, concepto: string) => q.pendientes.filter((p) => p.concepto === concepto);
const cuentas = (q: Quincena, concepto: string) =>
  q.cuentas.filter((c) => c.concepto === concepto).map((c) => [c.tipo, c.monto, c.acreedor, c.estado]);
const libre = (q: Quincena) => {
  const suma = (n: number[]) => n.reduce((a, x) => a + x, 0);
  return (
    Math.round(
      (q.ingreso -
        suma(q.pagado.map((p) => p.mi_parte)) -
        suma(q.pendientes.map((p) => p.mi_parte)) -
        suma(q.cuentas.filter((c) => c.estado === "pendiente" && c.acreedor === "otro").map((c) => c.monto))) *
        100,
    ) / 100
  );
};

const pagos = () =>
  b.admin(
    `select p.period_date, pp.concept, pp.amount, pp.card_id, pp.payment_type, pp.paid_at, pp.covers_period_date, pp.closes_item
       from period_payments pp join periods p on p.id = pp.period_id where pp.operation_id is not null order by pp.created_at`,
  );
const deudas = () =>
  b.admin("select debtor_id, creditor_id, concept, amount, due_date, card_id, total_installments from inter_person_debts");
const liquidaciones = () =>
  b.admin("select recurring_expense_id as id, period_date, payer, amount, paid_by_user_id from internal_debt_settlements");
const proxima = async (id: string) =>
  (await b.admin<{ f: string }>("select next_payment_date as f from recurring_expenses where id = $1", [id]))[0].f;
const saldo = async (tarjeta: string = ids.bbva) =>
  (
    await b.admin<{ s: number }>(
      `select coalesce(sum(i.amount), 0) as s from card_expense_installments i join card_expenses e on e.id = i.expense_id
        where not i.is_paid and e.card_id = $1`,
      [tarjeta],
    )
  )[0].s;
const credito = async (de: string, paga: string, saldoInicial: number, dueno: string | null = null, tasa = 0) =>
  (
    await b.admin<{ id: string }>(
      `with c as (insert into credits (owner_id, ownership, paid_by, name, principal, annual_rate, term_months, monthly_payment, payment_day, started_at, created_at)
         values ($1, $2, $3, 'Carro', 10000, $4, 10, 1000, 15, '2026-11-01', '2026-11-01') returning id)
       insert into credit_movements (credit_id, kind, amount, effective_date) select id, 'disbursement', $5, '2026-11-01' from c
       returning credit_id as id`,
      [dueno, de, paga, tasa, saldoInicial],
    )
  )[0].id;

describe("pagar un fijo", () => {
  test("la renta completa: de lo mío salen 4,560 y Ale me sigue debiendo 1,440", async () => {
    expect((await pagarEsto("Renta")).resumen).toBe("Pagaste Renta");
    expect(await pagos()).toEqual([
      {
        period_date: DIC,
        concept: "Renta",
        amount: 4560,
        card_id: null,
        payment_type: "fijo",
        paid_at: "2026-12-16",
        covers_period_date: DIC,
        closes_item: true,
      },
    ]);
    const q = await ver();
    expect(buscar(q, "Renta")).toEqual([]);
    expect(cuentas(q, "Renta")).toEqual([["fijo", 1440, "yo", "pendiente"]]);
    expect(q.pagado).toMatchObject([{ concepto: "Renta", mi_parte: 4560, origen: "yo" }]);
    expect(await deudas()).toEqual([]);
  });

  test("uno por fecha que costó otra cantidad: recorre la fecha y Ale debe su parte real", async () => {
    await pagarEsto("Luz", { monto: 620 });
    expect(await pagos()).toMatchObject([{ concept: "Luz", amount: 471.2, closes_item: true }]);
    expect(await proxima(ids.luz)).toBe("2027-02-20");
    expect(await deudas()).toEqual([
      {
        debtor_id: ids.ale,
        creditor_id: ids.lalo,
        concept: "Luz",
        amount: 148.8,
        due_date: "2026-12-15",
        card_id: null,
        total_installments: null,
      },
    ]);
    expect(await liquidaciones()).toEqual([
      { id: ids.luz, period_date: DIC, payer: "ale", amount: 0, paid_by_user_id: ids.lalo },
    ]);
    expect(cuentas(await ver(), "Luz")).toEqual([["deuda", 148.8, "yo", "pendiente"]]);
    expect(cuentas(await ver("ale"), "Luz")).toEqual([["deuda", 148.8, "otro", "pendiente"]]);
  });

  test("si Ale ya me había dado 120, solo debe lo que falta", async () => {
    await b.como(
      "ale",
      `insert into internal_debt_settlements (recurring_expense_id, period_date, payer, amount, paid_by_user_id)
       values ('${ids.luz}', '${DIC}', 'ale', 120, '${ids.ale}')`,
    );
    await pagarEsto("Luz", { monto: 620 });
    expect(await deudas()).toMatchObject([{ amount: 28.8 }]);
    expect(await liquidaciones()).toMatchObject([{ amount: 120 }]);
  });

  test("si falta una parte, sigue pendiente el resto y la fecha no cambia", async () => {
    await pagarEsto("Luz", { monto: 200, falta: true });
    expect(await pagos()).toMatchObject([{ amount: 152, closes_item: false }]);
    expect(buscar(await ver(), "Luz")).toMatchObject([{ monto: 300, mi_parte: 228, parte_otro: 72 }]);
    expect(await proxima(ids.luz)).toBe("2026-12-20");
    expect(await deudas()).toEqual([]);

    // Al completarlo con otra cantidad, la parte de Ale sale del total de los dos pagos.
    await pagarEsto("Luz", { monto: 420 });
    expect(await pagos()).toMatchObject([{ amount: 152 }, { amount: 319.2 }]);
    expect(await deudas()).toMatchObject([{ amount: 148.8 }]);
    expect(await proxima(ids.luz)).toBe("2027-02-20");
  });

  test("pagar de más sin decir que fue el total no se acepta", async () => {
    await expect(pagarEsto("Renta", { monto: 6100, falta: true })).rejects.toThrow(/^NQ_MONTO$/);
  });

  test("la renta salió en menos: se cierra y Ale debe su parte de lo que costó", async () => {
    await pagarEsto("Renta", { monto: 5000 });
    expect(buscar(await ver(), "Renta")).toEqual([]);
    expect(cuentas(await ver(), "Renta")).toEqual([["deuda", 1200, "yo", "pendiente"]]);
    expect(await pagos()).toMatchObject([{ amount: 3800 }]);
  });

  test("la de enero pagada hoy sale de diciembre y en enero ya está pagada", async () => {
    await pagarEsto("Renta", { fin: ENE30 });
    expect(await pagos()).toMatchObject([{ period_date: DIC, covers_period_date: ENE30, amount: 4560 }]);
    expect(buscar(await ver("lalo", ENE30), "Renta")).toEqual([]);
    expect(buscar(await ver("lalo", DIC), "Renta")).toHaveLength(1);
    expect(cuentas(await ver("ale", ENE30), "Renta")).toEqual([["fijo", 1440, "otro", "pendiente"]]);
  });

  test("viendo una quincena pasada, el pago se registra en esa", async () => {
    await b.hoy("2027-01-05");
    await pagarEsto("Renta", { fin: DIC });
    expect(await pagos()).toMatchObject([{ period_date: DIC, covers_period_date: DIC, paid_at: "2027-01-05" }]);
  });

  test("uno por fecha que paga cada quien: la fecha avanza hasta que pagan los dos", async () => {
    await b.admin(`update recurring_expenses set paid_by = 'each' where id = '${ids.luz}'`);
    await pagarEsto("Luz");
    expect(await pagos()).toMatchObject([{ amount: 380 }]);
    expect(await proxima(ids.luz)).toBe("2026-12-20");
    expect(buscar(await ver(), "Luz")).toEqual([]);
    expect(buscar(await ver("ale"), "Luz")).toMatchObject([{ monto: 120 }]);
    await pagarEsto("Luz", { quien: "ale" });
    expect(await proxima(ids.luz)).toBe("2027-02-20");
    expect(await deudas()).toEqual([]);
  });
});

describe("pagar con tarjeta", () => {
  test("la cuota de una compra de los dos: queda pagada y de lo mío salen 646", async () => {
    await registrar(registro({ medio: BBVA }));
    expect((await pagarEsto("Súper", { fin: ENE })).resumen).toBe("Pagaste BBVA");
    expect(await b.admin("select amount, is_paid, paid_at is not null as con_fecha from card_expense_installments")).toEqual([
      { amount: 850, is_paid: true, con_fecha: true },
    ]);
    expect(await pagos()).toMatchObject([{ amount: 646, card_id: ids.bbva, period_date: DIC, covers_period_date: ENE }]);
    expect(await saldo()).toBe(0);
    expect(cuentas(await ver("lalo", ENE), "Súper")).toEqual([["deuda", 204, "yo", "pendiente"]]);
  });

  test("una parte de la cuota la divide en dos que suman lo mismo", async () => {
    await registrar(registro({ medio: BBVA }));
    await pagarEsto("Súper", { monto: 500, fin: ENE });
    expect(
      await b.admin("select number, amount, is_paid, due_period_date from card_expense_installments order by amount desc"),
    ).toEqual([
      { number: 1, amount: 500, is_paid: true, due_period_date: ENE },
      { number: 1, amount: 350, is_paid: false, due_period_date: ENE },
    ]);
    expect(await pagos()).toMatchObject([{ amount: 380 }]);
    expect(buscar(await ver("lalo", ENE), "Súper")).toMatchObject([{ monto: 350, mi_parte: 266, parte_otro: 84 }]);
  });

  test("una cuota no acepta más de lo que vale", async () => {
    await registrar(registro({ medio: BBVA }));
    await expect(pagarEsto("Súper", { monto: 851, fin: ENE })).rejects.toThrow(/^NQ_MONTO$/);
  });

  test("lo que le toca completo a Ale no cuenta como gasto mío", async () => {
    await registrar(registro({ medio: BBVA, de: "otro" }));
    await pagarEsto("Súper", { fin: ENE });
    expect(await pagos()).toEqual([]);
    expect(await saldo()).toBe(0);
  });

  test("un fijo que la tarjeta no ha cobrado baja su saldo", async () => {
    await b.admin(`update recurring_expenses set card_id = '${ids.bbva}' where id = '${ids.internet}'`);
    await registrar(registro({ medio: BBVA, de: "mio", monto: 1000 }));
    await pagarEsto("Internet", { monto: 300, falta: true });
    expect(await saldo()).toBe(700);
    expect(buscar(await ver(), "Internet")).toMatchObject([{ monto: 400 }]);
    expect(
      await b.admin("select concept, total_amount, expense_type, source_id from card_expenses where expense_type = 'ajuste'"),
    ).toEqual([{ concept: "Abono Internet", total_amount: -300, expense_type: "ajuste", source_id: null }]);
  });

  test("pagado antes del cargo, el cargo entra y sale del saldo sin volver a pedirse", async () => {
    await b.admin(
      `update recurring_expenses set card_id = '${ids.bbva}', next_charge_date = '2026-12-20' where id = '${ids.internet}'`,
    );
    await pagarEsto("Internet");
    await b.hoy("2026-12-20");
    await b.rpc("lalo", "preparar_quincena");
    expect(buscar(await ver(), "Internet")).toEqual([]);
    expect(await saldo()).toBe(0);
    await b.hoy("2027-01-05");
    expect(buscar(await ver("lalo", ENE), "Internet")).toEqual([]);
  });

  test("el cargo de un fijo de los dos llegó por otra cantidad: la cuota y el gasto toman el real", async () => {
    await b.admin(
      `update recurring_expenses set card_id = '${ids.bbva}', next_charge_date = '2026-12-16' where id = '${ids.renta}'`,
    );
    await b.rpc("lalo", "preparar_quincena");
    await pagarEsto("Renta", { monto: 6500 });
    expect(
      await b.admin("select e.total_amount, i.amount, i.is_paid from card_expenses e join card_expense_installments i on i.expense_id = e.id"),
    ).toEqual([{ total_amount: 6500, amount: 6500, is_paid: true }]);
    expect(await pagos()).toMatchObject([{ amount: 4940, concept: "Renta", card_id: ids.bbva }]);
    expect(cuentas(await ver(), "Renta")).toEqual([["deuda", 1560, "yo", "pendiente"]]);
  });

  test("un fijo por fecha que ya cobró la tarjeta también recorre su próximo pago", async () => {
    await b.admin(
      `update recurring_expenses set card_id = '${ids.bbva}', next_charge_date = '2026-12-16', next_payment_date = '2026-12-16' where id = '${ids.luz}'`,
    );
    await b.rpc("lalo", "preparar_quincena");
    await pagarEsto("Luz");
    expect(await proxima(ids.luz)).toBe("2027-02-16");
    expect(cuentas(await ver(), "Luz")).toEqual([["deuda", 120, "yo", "pendiente"]]);
  });

  test("lo que se paga de más a la tarjeta es un abono extra", async () => {
    await registrar(registro({ medio: BBVA, de: "mio", monto: 1000 }));
    const r = await pagar({ periodo: DIC, pagos: [], extra: { card_id: ids.bbva, monto: 200 } });
    expect(r.resumen).toBe("Abonaste a BBVA");
    expect(await saldo()).toBe(800);
    expect(await pagos()).toMatchObject([
      { concept: "Abono extra BBVA", amount: 200, card_id: ids.bbva, payment_type: "extra" },
    ]);
  });

  test("toda la tarjeta en un solo movimiento", async () => {
    await registrar(registro({ medio: BBVA, de: "mio", monto: 1000, fecha_pago: "2026-12-16" }));
    await b.admin(`update recurring_expenses set card_id = '${ids.bbva}' where id = '${ids.internet}'`);
    const lista = (await ver()).pendientes.filter((p) => p.card_id === ids.bbva);
    expect(lista).toHaveLength(2);
    const r = await pagar({
      periodo: DIC,
      pagos: lista.map(({ tipo, id, cubre, monto }) => ({ tipo, id, cubre, monto, es_total: true })),
      extra: { card_id: ids.bbva, monto: 50 },
    });
    expect(r.resumen).toBe("Pagaste BBVA");
    expect(await b.admin("select amount from app_operations where kind = 'pagar'")).toEqual([{ amount: 1750 }]);
    expect((await ver()).pendientes.filter((p) => p.card_id === ids.bbva)).toEqual([]);
  });
});

describe("pagar lo demás", () => {
  test("algo de más adelante", async () => {
    await registrar(registro({ de: "mio", como: "mas_adelante", fecha_pago: "2026-12-20" }));
    await pagarEsto("Súper", { monto: 900 });
    expect(await b.admin("select is_paid, paid_at, amount from projections")).toEqual([
      { is_paid: true, paid_at: "2026-12-16", amount: 900 },
    ]);
    expect(await pagos()).toMatchObject([{ concept: "Súper", amount: 900 }]);
  });

  test("una parte de algo de más adelante", async () => {
    await registrar(registro({ de: "mio", como: "mas_adelante", fecha_pago: "2026-12-20" }));
    await pagarEsto("Súper", { monto: 300, falta: true });
    expect(buscar(await ver(), "Súper")).toMatchObject([{ monto: 550 }]);
  });

  test("un crédito: primero los intereses y luego el abono completo", async () => {
    const id = await credito("shared", "lalo", 10000, null, 24);
    await pagarEsto("Carro");
    expect(await b.admin("select kind, amount from credit_movements order by effective_date, kind")).toEqual([
      { kind: "disbursement", amount: 10000 },
      { kind: "payment", amount: 1000 },
      { kind: "interest", amount: 232 },
    ]);
    expect(await pagos()).toMatchObject([{ concept: "Carro", amount: 760 }]);
    expect(cuentas(await ver(), "Carro")).toEqual([["credito", 240, "yo", "pendiente"]]);
    expect(await b.admin("select is_active from credits where id = $1", [id])).toEqual([{ is_active: true }]);
    expect(buscar(await ver(), "Carro")).toEqual([]);
  });

  test("el último pago liquida el crédito y la parte de Ale no se pierde", async () => {
    await credito("shared", "lalo", 300);
    await pagarEsto("Carro");
    expect(await b.admin("select is_active from credits")).toEqual([{ is_active: false }]);
    expect(await pagos()).toMatchObject([{ amount: 228 }]);
    expect(cuentas(await ver(), "Carro")).toEqual([["deuda", 72, "yo", "pendiente"]]);
  });

  test("liquidarlo también conserva lo que Ale debía de quincenas anteriores", async () => {
    await credito("shared", "lalo", 1300);
    await b.hoy("2027-01-16");
    await pagarEsto("Carro", { fin: ENE30 });
    await b.hoy("2027-02-16");
    await pagarEsto("Carro", { fin: "2027-02-27" });
    const q = await ver("lalo", "2027-02-27");
    expect(q.cuentas.filter((c) => c.concepto === "Carro").map((c) => c.monto)).toEqual([240, 72]);
  });

  test("un abono mayor que el saldo solo cubre el saldo", async () => {
    await credito("lalo", "each", 300, ids.lalo);
    await pagarEsto("Carro", { monto: 500 });
    expect(await pagos()).toMatchObject([{ amount: 300 }]);
    expect(await b.admin("select amount from credit_movements where kind = 'payment'")).toEqual([{ amount: 300 }]);
  });
});

describe("ya lo había pagado", () => {
  const cerrar = async (concepto: string, fin: string) => {
    const { tipo, id, cubre } = await pendiente(concepto, fin);
    return b.rpc<Resultado>("lalo", "cerrar_vencido", { p_op: randomUUID(), p_datos: { tipo, id, cubre } });
  };

  test("una cuota vencida desaparece sin cargarse a esta quincena", async () => {
    await registrar(registro({ medio: BBVA, de: "mio" }));
    await b.hoy("2027-01-16");
    const antes = await ver("lalo", ENE30);
    expect(buscar(antes, "Súper")).toMatchObject([{ vencido: true }]);
    expect((await cerrar("Súper", ENE30)).resumen).toBe("Ya estaba pagado: Súper");
    const despues = await ver("lalo", ENE30);
    expect(buscar(despues, "Súper")).toEqual([]);
    expect(despues.pagado).toEqual(antes.pagado);
    expect(await saldo()).toBe(0);
  });

  test("un fijo por fecha de antes de la app nueva: recorre la fecha y no le cobra a Ale", async () => {
    await b.hoy("2027-01-05");
    await cerrar("Luz", ENE);
    expect(await proxima(ids.luz)).toBe("2027-02-20");
    expect(await pagos()).toEqual([]);
    expect(await deudas()).toEqual([]);
  });

  test("uno de después: lo que Ale no me ha pagado se conserva", async () => {
    await b.admin(`update recurring_expenses set next_payment_date = '2027-01-20' where id = '${ids.luz}'`);
    await b.hoy("2027-02-05");
    await cerrar("Luz", "2027-02-14");
    expect(await deudas()).toMatchObject([{ concept: "Luz", amount: 120 }]);
  });

  test("uno de cada mes queda pagado en la quincena a la que pertenecía", async () => {
    await b.hoy("2027-02-05");
    await cerrar("Renta", "2027-02-14");
    expect(await pagos()).toMatchObject([{ period_date: ENE30, covers_period_date: ENE30, amount: 4560 }]);
    expect((await ver("lalo", "2027-02-14")).pagado).toEqual([]);
    expect(buscar(await ver("lalo", "2027-02-14"), "Renta")).toEqual([]);
  });

  test("algo de más adelante que ya pasó", async () => {
    await registrar(registro({ de: "mio", como: "mas_adelante", fecha_pago: "2026-12-20" }));
    await b.hoy("2027-01-05");
    await cerrar("Súper", ENE);
    expect(await b.admin("select is_paid, paid_at from projections")).toEqual([{ is_paid: true, paid_at: "2026-12-20" }]);
    expect(await pagos()).toEqual([]);
  });

  test("solo aplica a lo vencido", async () => {
    await expect(cerrar("Renta", DIC)).rejects.toThrow(/^NQ_COMBINACION$/);
  });
});

describe("dos a la vez, repetir y fallar", () => {
  test("dos teléfonos pagan la misma renta: uno gana y el otro ve que ya estaba", async () => {
    const r = await Promise.allSettled([pagarEsto("Renta"), pagarEsto("Renta")]);
    const malos = r.filter((x) => x.status === "rejected");
    expect(malos.map((x) => (x.reason as Error).message)).toEqual(["NQ_YA_PAGADO"]);
    expect(await pagos()).toHaveLength(1);
  });

  test("el mismo toque dos veces cuenta una", async () => {
    const op = randomUUID();
    const { tipo, id, cubre, monto } = await pendiente("Renta");
    const datos = { periodo: DIC, pagos: [{ tipo, id, cubre, monto, es_total: true }] };
    const r = await Promise.all([pagar(datos, "lalo", op), pagar(datos, "lalo", op)]);
    expect(r[0]).toEqual(r[1]);
    expect(await pagos()).toHaveLength(1);
  });

  test("dos listas en distinto orden no se traban", async () => {
    const lista = (await ver()).pendientes.map(({ tipo, id, cubre, monto }) => ({ tipo, id, cubre, monto, es_total: true }));
    const r = await Promise.allSettled([
      pagar({ periodo: DIC, pagos: lista }),
      pagar({ periodo: DIC, pagos: [...lista].reverse() }),
    ]);
    expect(r.filter((x) => x.status === "rejected").map((x) => (x.reason as Error).message)).toEqual(["NQ_YA_PAGADO"]);
    expect(await pagos()).toHaveLength(3);
  });

  test("si un pago de la lista falla, no se guarda ninguno", async () => {
    const renta = await pendiente("Renta");
    const antes = await b.foto();
    const bueno = { tipo: renta.tipo, id: renta.id, cubre: renta.cubre, monto: 6000, es_total: true };
    for (const malo of [{ ...bueno, id: ids.gas }, { ...bueno, id: ids.secreto }, { ...bueno, cubre: ENE }, bueno]) {
      await expect(pagar({ periodo: DIC, pagos: [bueno, malo] })).rejects.toThrow(/^NQ_YA_PAGADO$/);
    }
    await expect(pagar({ periodo: DIC, pagos: [bueno, { ...bueno, monto: -1 }] })).rejects.toThrow(/^NQ_MONTO$/);
    await expect(pagar({ periodo: DIC, pagos: [] })).rejects.toThrow(/^NQ_MONTO$/);
    await expect(
      pagar({ periodo: DIC, pagos: [bueno], extra: { card_id: ids.debito, monto: 5 } }),
    ).rejects.toThrow(/^NQ_TARJETA$/);
    expect(await b.foto()).toEqual(antes);
  });

  test("no se borra una compra ya pagada: dice qué deshacer primero", async () => {
    const { op } = await registrar(registro({ medio: BBVA }));
    const pago = await pagarEsto("Súper", { fin: ENE });
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Pagaste BBVA$/);
    await deshacer(pago.op);
    await deshacer(op);
    expect(await b.admin("select id from card_expenses")).toEqual([]);
  });

  test("un cargo nuevo de la tarjeta no impide deshacer el pago anterior", async () => {
    await b.admin(
      `update recurring_expenses set card_id = '${ids.bbva}', next_charge_date = '2026-12-16', next_payment_date = '2026-12-16' where id = '${ids.luz}'`,
    );
    await b.rpc("lalo", "preparar_quincena");
    const { op } = await pagarEsto("Luz");
    await b.hoy("2027-02-16");
    await b.rpc("lalo", "preparar_quincena");
    await deshacer(op);
    expect(await proxima(ids.luz)).toBe("2026-12-16");
  });
});

describe("deshacer y lo libre", () => {
  type Caso = [string, () => Promise<unknown>, () => Promise<Resultado>];
  const nada = async () => {};
  const casos: Caso[] = [
    ["renta", nada, () => pagarEsto("Renta")],
    ["internet", nada, () => pagarEsto("Internet")],
    ["luz por su monto", nada, () => pagarEsto("Luz")],
    ["renta de enero", nada, () => pagarEsto("Renta", { fin: ENE30 })],
    ["luz, falta una parte", nada, () => pagarEsto("Luz", { monto: 200, falta: true })],
    ["cuota", () => registrar(registro({ medio: BBVA, fecha_pago: "2026-12-16" })), () => pagarEsto("Súper")],
    [
      "parte de una cuota",
      () => registrar(registro({ medio: BBVA, fecha_pago: "2026-12-16" })),
      () => pagarEsto("Súper", { monto: 500, falta: true }),
    ],
    [
      "fijo con tarjeta",
      () => b.admin(`update recurring_expenses set card_id = '${ids.bbva}' where id = '${ids.internet}'`),
      () => pagarEsto("Internet"),
    ],
    [
      "cargo de la tarjeta",
      async () => {
        await b.admin(
          `update recurring_expenses set card_id = '${ids.bbva}', next_charge_date = '2026-12-16' where id = '${ids.luz}'`,
        );
        await b.rpc("lalo", "preparar_quincena");
      },
      () => pagarEsto("Luz"),
    ],
    [
      "más adelante",
      () => registrar(registro({ de: "mio", como: "mas_adelante", fecha_pago: "2026-12-20" })),
      () => pagarEsto("Súper"),
    ],
    ["crédito", () => credito("shared", "lalo", 8000), () => pagarEsto("Carro")],
    ["crédito liquidado", () => credito("shared", "lalo", 1000), () => pagarEsto("Carro")],
  ];

  test.each([
    ...casos,
    ["luz por otra cantidad", nada, () => pagarEsto("Luz", { monto: 620 })],
    ["abono extra", nada, () => pagar({ periodo: DIC, pagos: [], extra: { card_id: ids.bbva, monto: 200 } })],
  ] as Caso[])("deshacer deja la base idéntica: %s", async (_, preparar, pago) => {
    await preparar();
    const antes = await b.foto();
    const { op } = await pago();
    expect(await b.foto()).not.toEqual(antes);
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);
  });

  test("cerrar algo vencido también se deshace", async () => {
    await registrar(registro({ medio: BBVA, de: "mio" }));
    await b.hoy("2027-02-05");
    for (const concepto of ["Súper", "Luz", "Renta"]) {
      const { tipo, id, cubre } = await pendiente(concepto, "2027-02-14");
      const antes = await b.foto();
      const { op } = await b.rpc<Resultado>("lalo", "cerrar_vencido", {
        p_op: randomUUID(),
        p_datos: { tipo, id, cubre },
      });
      await deshacer(op);
      expect(await b.foto(), concepto).toEqual(antes);
    }
  });

  test.each(casos.filter(([n]) => n !== "renta de enero"))("pagar no cambia lo libre: %s", async (_, preparar, pago) => {
    await preparar();
    const antes = [libre(await ver("lalo")), libre(await ver("ale"))];
    await pago();
    expect([libre(await ver("lalo")), libre(await ver("ale"))]).toEqual(antes);
  });
});
