// Mientras usen las dos apps, lo que se deben y el saldo de cada tarjeta tienen que coincidir.
// Aquí se calculan como los calcula la vieja:
//   app/(app)/dashboard/page.tsx  (cuentas internas y deudas)
//   app/(app)/tarjetas/page.tsx   (saldo por tarjeta)
import { beforeEach, describe, expect, test } from "vitest";
import { crearBase, ids, type Base, type Persona } from "./arnes";
import { acciones, DIC, ENE, ENE30, neto } from "./ayudas";
import { BBVA, CASOS, registro } from "./casos";

let b: Base;
const { ver, registrar, pagar, confirmar, pagarEsto, credito, domiciliar } = acciones(() => b);
beforeEach(async () => {
  b = await crearBase();
  return () => b.cerrar();
});

const centavos = (n: number) => Math.round(n * 100) / 100 || 0;

/** Positivo: me deben. */
async function netoVieja(quien: Persona, fin: string) {
  const [{ n }] = await b.como<{ n: number }>(
    quien,
    `with yo as (select lower(display_name) as y, auth.uid() as id from profiles where id = auth.uid()),
     q as (select nq.inicio($1::date) as ini, $1::date as fin, nq.dia_pago($1::date) as pay),
     fijos as (
       select r.id, r.paid_by, r.lalo_amount, r.ale_amount from recurring_expenses_split r, yo, q
        where r.is_active and r.ownership = 'shared' and r.paid_by in ('lalo', 'ale')
          and ((r.interval_type in ('quincenal', 'mensual') and (r.payment_day in (q.pay, 0) or r.payment_day is null))
            or (r.interval_type not in ('quincenal', 'mensual') and r.next_payment_date between q.ini and q.fin))
          and not exists (select 1 from internal_debt_settlements s where s.recurring_expense_id = r.id
                and s.period_date = q.fin and s.payer = case r.paid_by when 'lalo' then 'ale' else 'lalo' end)
     ),
     creditos as (
       select c.id, c.paid_by, c.lalo_payment, c.ale_payment from credits_split c, q
        where c.is_active and c.ownership = 'shared' and c.paid_by in ('lalo', 'ale') and c.payment_day = q.pay
          and not exists (select 1 from credit_settlements s where s.credit_id = c.id
                and s.period_date = q.fin and s.payer = case c.paid_by when 'lalo' then 'ale' else 'lalo' end)
     ),
     lineas as (
       select case when paid_by = y then 1 else -1 end * case paid_by when 'lalo' then ale_amount else lalo_amount end as m from fijos, yo
       union all
       select case when paid_by = y then 1 else -1 end * case paid_by when 'lalo' then ale_payment else lalo_payment end from creditos, yo
       union all
       select case when d.creditor_id = yo.id then 1 else -1 end * d.amount from inter_person_debts d, yo, q
        where not d.is_paid and (d.due_date is null or d.due_date <= q.fin)
     )
     select coalesce(sum(m), 0) as n from lineas`,
    [fin],
  );
  return centavos(n);
}

/** Las dos partes del saldo en la vieja: las compras y las deudas con tarjeta que no vienen de una compra. */
async function saldoVieja(tarjeta: string) {
  const [r] = await b.como<{ compras: number; sueltas: number }>(
    "lalo",
    `select
       (select coalesce(sum(i.amount), 0) from card_expense_installments i join card_expenses e on e.id = i.expense_id
         where not i.is_paid and e.card_id = $1) as compras,
       (select coalesce(sum(d.amount * coalesce(d.total_installments - coalesce(d.paid_installments, 0), 1)), 0)
          from inter_person_debts d
         where d.card_id = $1 and not d.is_paid
           and not exists (select 1 from card_expenses e where e.inter_person_debt_id = d.id)) as sueltas`,
    [tarjeta],
  );
  return r;
}

async function coinciden(saldoEsperado: number) {
  for (const fin of [DIC, ENE, ENE30]) {
    for (const quien of ["lalo", "ale"] as const) {
      expect(neto(await ver(quien, fin)), `${quien} ${fin}`).toBe(await netoVieja(quien, fin));
    }
  }
  expect(await saldoVieja(ids.bbva)).toEqual({ compras: centavos(saldoEsperado), sueltas: 0 });
  expect(await saldoVieja(ids.debito)).toEqual({ compras: 0, sueltas: 0 });
}

test("sin tocar nada", () => coinciden(0));

describe("después de registrar", () => {
  test.each(CASOS)("%s", async (_, datos) => {
    await registrar(datos);
    const conCredito = datos.medio.tipo === "credito" && ["una_vez", "a_meses"].includes(datos.como);
    await coinciden(conCredito ? datos.monto : 0);
  });
});

describe("después de pagar", () => {
  const casos: [string, number, () => Promise<unknown>][] = [
    ["renta", 0, () => pagarEsto("Renta")],
    ["renta por menos", 0, () => pagarEsto("Renta", { monto: 5000 })],
    ["renta de enero", 0, () => pagarEsto("Renta", { fin: ENE30 })],
    ["luz", 0, () => pagarEsto("Luz")],
    ["luz por más", 0, () => pagarEsto("Luz", { monto: 620 })],
    ["parte de la luz", 0, () => pagarEsto("Luz", { monto: 200, falta: true })],
    ["gas, Ale", 0, () => pagarEsto("Gas", { quien: "ale" })],
    ["gas por más, Ale", 0, () => pagarEsto("Gas", { quien: "ale", monto: 500 })],
    [
      "cuota",
      0,
      async () => {
        await registrar(registro({ medio: BBVA }));
        await pagarEsto("Súper", { fin: ENE });
      },
    ],
    [
      "parte de una cuota",
      350,
      async () => {
        await registrar(registro({ medio: BBVA }));
        await pagarEsto("Súper", { fin: ENE, monto: 500 });
      },
    ],
    [
      "fijo de los dos que cobra la tarjeta, por fecha",
      0,
      async () => {
        await domiciliar(ids.luz, "2026-12-16");
        await b.rpc("lalo", "preparar_quincena");
        await pagarEsto("Luz", { monto: 620 });
      },
    ],
    [
      "fijo de los dos con tarjeta, sin cargo",
      -620,
      async () => {
        await domiciliar(ids.luz, null);
        await pagarEsto("Luz", { monto: 620 });
      },
    ],
    [
      "crédito",
      0,
      async () => {
        await credito("shared", "lalo", 8000);
        await pagarEsto("Carro");
      },
    ],
    [
      "crédito liquidado",
      0,
      async () => {
        await credito("shared", "lalo", 300);
        await pagarEsto("Carro");
      },
    ],
    ["abono extra", -200, () => pagar({ periodo: DIC, pagos: [], extra: { card_id: ids.bbva, monto: 200 } })],
  ];
  test.each(casos)("%s", async (_, saldo, hacer) => {
    await hacer();
    await coinciden(saldo);
  });

  test("y la vieja reconoce como pagado lo que se pagó completo aquí", async () => {
    // La vieja lo busca por concepto y tarjeta en los pagos de la quincena.
    await domiciliar(ids.internet, null);
    for (const c of ["Renta", "Internet"]) await pagarEsto(c);
    expect(
      await b.como(
        "lalo",
        `select concept, amount, card_id from period_payments where period_id in (select id from periods where period_date = '${DIC}') order by concept`,
      ),
    ).toEqual([
      { concept: "Internet", amount: 700, card_id: ids.bbva },
      { concept: "Renta", amount: 4560, card_id: null },
    ]);
  });
});

describe("después de saldar", () => {
  beforeEach(async () => {
    await registrar(registro());
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 1000, concepto: "Tele", fecha_pago: "2026-12-20" }));
  });

  test("todo", async () => {
    await confirmar({ periodo: DIC, neto: neto(await ver("lalo")), lineas: null });
    expect(await netoVieja("lalo", DIC)).toBe(0);
    await coinciden(1000);
  });

  test("una línea, Ale", async () => {
    const gas = (await ver("ale")).cuentas.find((c) => c.concepto === "Gas")!;
    await confirmar({ periodo: DIC, neto: 324, lineas: [gas] }, "ale");
    await coinciden(1000);
  });

  test("lo que se salda en la vieja también se ve aquí", async () => {
    await b.como(
      "ale",
      `insert into internal_debt_settlements (recurring_expense_id, period_date, payer, amount, paid_by_user_id)
       values ('${ids.renta}', '${DIC}', 'ale', 1440, '${ids.ale}')`,
    );
    await b.como("lalo", "update inter_person_debts set is_paid = true, paid_at = '2026-12-16' where concept = 'Súper'");
    expect((await ver("lalo")).cuentas.filter((c) => c.estado === "pendiente").map((c) => c.concepto)).toEqual([
      "Luz",
      "Tele",
      "Gas",
    ]);
    await coinciden(1000);
  });
});
