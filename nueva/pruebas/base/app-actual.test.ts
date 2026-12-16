// Mientras sigan usando la app actual, la 034 y la 035 no le pueden quitar nada. Aquí se repite cada
// cosa que guarda o lee, con las mismas consultas, en una base como la de hoy y en una ya cambiada.
// Lo único que cambia a propósito: Lalo deja de ver y de tocar lo personal de Ale.
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { crearBase, ids, type Base, type Persona } from "./arnes";

const { lalo, ale } = ids;
const c = (n: number) => `c0000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const f = (n: number) => `f0000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const d = (n: number) => `d0000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const e = (n: number) => `e0000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;

// Quién lo capturó y a nombre de quién quedó. La app actual produce las cinco primeras; la sexta es de antes.
const FILAS = [
  { n: 1, dueno: lalo, de: "lalo" },
  { n: 2, dueno: ale, de: "ale" },
  { n: 3, dueno: ale, de: "lalo" },
  { n: 4, dueno: lalo, de: "ale" },
  { n: 5, dueno: null, de: "shared" },
  { n: 6, dueno: null, de: "lalo" },
] as const;
const DE_ALE = 2;

const deudas = [
  { n: 1, cobra: lalo, debe: ale },
  { n: 2, cobra: ale, debe: lalo },
];

async function sembrar(b: Base) {
  for (const { n, dueno, de } of FILAS) {
    await b.admin("insert into cards (id, owner_id, ownership, name, card_type) values ($1, $2, $3, $4, 'credit')", [c(n), dueno, de, `Tarjeta ${n}`]);
    await b.admin(
      `insert into recurring_expenses (id, owner_id, ownership, concept, total_amount, interval_type, payment_day, next_payment_date, paid_by, card_id)
       values ($1, $2, $3, $4, 100, 'mensual', 15, '2026-12-15', $5, $6)`,
      [f(n), dueno, de, `Fijo ${n}`, de === "shared" ? "lalo" : "each", c(n)],
    );
    await b.admin(
      `insert into credits (id, owner_id, ownership, paid_by, name, principal, annual_rate, term_months, monthly_payment, payment_day, started_at)
       values ($1, $2, $3, $4, $5, 1000, 0, 10, 100, 15, '2026-06-01')`,
      [d(n), dueno, de, de === "shared" ? "lalo" : "each", `Crédito ${n}`],
    );
    await b.admin(
      `insert into credit_movements (credit_id, kind, amount, effective_date, accrual_month, created_by) values
         ($1, 'disbursement', 1000, '2026-06-01', null, $2), ($1, 'interest', 5, '2026-07-01', '2026-07-01', null)`,
      [d(n), dueno ?? lalo],
    );
  }
  await b.admin("insert into cards (id, owner_id, ownership, name) values ($1, $2, 'ale', 'La de las deudas')", [c(7), ale]);
  for (const { n, cobra, debe } of deudas) {
    await b.admin(
      "insert into inter_person_debts (id, creditor_id, debtor_id, concept, amount, due_date, card_id, created_at) values ($1, $2, $3, $4, 50, '2026-12-30', $5, '2026-12-01')",
      [e(n), cobra, debe, `Deuda ${n}`, n === 1 ? c(1) : c(7)],
    );
  }
  for (const [n, dueno] of [[1, lalo], [2, ale]] as const) {
    await b.admin("insert into periods (id, owner_id, period_date, label, income) values ($1, $2, '2026-12-30', 'Dic', 1000)", [e(10 + n), dueno]);
    await b.admin(
      "insert into card_expenses (id, owner_id, card_id, concept, total_amount, purchase_date, months, expense_type, created_at) values ($1, $2, $3, 'Compra', 90, '2026-12-01', 1, 'compra', '2026-12-01')",
      [e(20 + n), dueno, c(n)],
    );
    await b.admin("insert into card_expense_installments (id, expense_id, number, amount, due_period_date) values ($1, $2, 1, 90, '2026-12-30')", [e(30 + n), e(20 + n)]);
    await b.admin("insert into period_payments (id, period_id, concept, amount, card_id, paid_at) values ($1, $2, 'Pago', 10, $3, '2026-12-10')", [e(40 + n), e(10 + n), c(n)]);
    await b.admin("insert into projects (id, owner_id, name, total_cost, is_shared) values ($1, $2, 'Viaje', 500, true)", [e(50 + n), dueno]);
    await b.admin("insert into project_payments (id, project_id, owner_id, amount, paid_at) values ($1, $2, $3, 20, '2026-12-10')", [e(60 + n), e(50 + n), dueno]);
    await b.admin("insert into internal_debt_settlements (id, recurring_expense_id, period_date, payer, amount, paid_by_user_id) values ($1, $2, $3, $4, 24, $5)", [
      e(70 + n), f(5), n === 1 ? "2026-11-29" : "2026-11-14", n === 1 ? "ale" : "lalo", dueno,
    ]);
    await b.admin("insert into credit_settlements (id, credit_id, period_date, payer, amount, paid_by_user_id) values ($1, $2, $3, $4, 24, $5)", [
      e(80 + n), d(5), n === 1 ? "2026-11-29" : "2026-11-14", n === 1 ? "ale" : "lalo", dueno,
    ]);
  }
  await b.admin("insert into fun_budget_periods (id, period_start, period_end, base_budget) values ($1, '2026-12-15', '2026-12-30', 4000)", [e(90)]);
  for (const [n, dueno] of [[1, lalo], [2, ale]] as const) {
    await b.admin("insert into fun_expenses (id, budget_period_id, concept, amount, registered_by, expense_date) values ($1, $2, 'Cine', 100, $3, '2026-12-16')", [e(90 + n), e(90), dueno]);
  }
}

let vieja: Base, nueva: Base;
const conexiones = new Map<Base, pg.Client>();
beforeAll(async () => {
  [vieja, nueva] = await Promise.all([crearBase({ hasta: 33 }), crearBase()]);
  for (const b of [vieja, nueva]) {
    await sembrar(b);
    const con = new pg.Client({ connectionString: b.url });
    await con.connect();
    conexiones.set(b, con);
  }
});
afterAll(async () => {
  for (const con of conexiones.values()) await con.end();
  await Promise.all([vieja.cerrar(), nueva.cerrar()]);
});

type Paso = [sql: string, args?: unknown[]];
/** Lo que obtiene esa persona: los renglones que devolvió cada paso, o el error. No deja rastro. */
async function intentar(b: Base, quien: Persona, pasos: Paso[]): Promise<unknown[]> {
  const con = conexiones.get(b)!;
  await con.query("begin");
  try {
    await con.query("select set_config('request.jwt.claim.sub', $1, true), set_config('nq.hoy', '2026-12-16', true)", [ids[quien as "lalo" | "ale"]]);
    await con.query("set local role authenticated");
    const salidas: unknown[] = [];
    for (const [sql, args] of pasos) {
      const r = await con.query(sql, args);
      salidas.push(r.command === "SELECT" ? r.rows.map((x) => JSON.stringify(x)).sort() : r.rowCount);
    }
    return salidas;
  } catch (err) {
    return [`no se puede: ${(err as { code: string }).code}`];
  } finally {
    await con.query("rollback");
  }
}
const pudo = (r: unknown[]) => r.every((x) => (typeof x === "number" ? x > 0 : Array.isArray(x) && x.length > 0));

/** Lo que hoy se puede, se sigue pudiendo y con el mismo resultado. */
async function igualQueHoy(quien: Persona, pasos: Paso[], soloDeAle = false) {
  const hoy = await intentar(vieja, quien, pasos);
  const despues = await intentar(nueva, quien, pasos);
  if (soloDeAle && quien === "lalo") {
    expect(pudo(despues), "Lalo ya no puede tocar lo personal de Ale").toBe(false);
  } else if (pudo(hoy)) {
    expect(despues).toEqual(hoy);
  }
  return pudo(hoy);
}

describe.each(["lalo", "ale"] as const)("%s", (quien) => {
  const yo = ids[quien];
  const miFila = quien === "lalo" ? 1 : 2;

  describe.each(["cards", "recurring_expenses", "credits"])("%s", (tabla) => {
    const id = { cards: c, recurring_expenses: f, credits: d }[tabla]!;

    test.each(FILAS.map((x) => [x.n, x] as const))("ver, cambiar y quitar la fila %i", async (n) => {
      const deAle = n === DE_ALE;
      await igualQueHoy(quien, [[`select id, ownership from ${tabla} where id = $1`, [id(n)]]], deAle);
      const cambios: Paso[] = [[`update ${tabla} set ${tabla === "recurring_expenses" ? "concept" : "name"} = 'Otro' where id = $1 returning id`, [id(n)]]];
      await igualQueHoy(quien, cambios, deAle);
      await igualQueHoy(quien, [[`update ${tabla} set is_active = false where id = $1 returning id`, [id(n)]]], deAle);
      if (tabla === "credits") await igualQueHoy(quien, [["delete from credits where id = $1 returning id", [id(n)]]], deAle);
      if (tabla === "cards") return;
      // Los formularios dejan pasarlo a los dos, a Lalo o a Ale; guardan como dueño a quien lo cambia.
      for (const de of ["shared", "lalo", "ale"]) {
        await igualQueHoy(quien, [[`update ${tabla} set ownership = $2, owner_id = $3, paid_by = 'each' where id = $1 returning id`, [id(n), de, de === "shared" ? null : yo]]], deAle);
      }
    });
  });

  test.each(["shared", "lalo", "ale"])("agregar un gasto fijo o un crédito: %s", async (de) => {
    const dueno = de === "shared" ? null : yo;
    const fijo = await igualQueHoy(quien, [
      ["insert into recurring_expenses (owner_id, ownership, concept, total_amount, interval_type, payment_day, paid_by, category) values ($1, $2, 'Agua', 300, 'mensual', 15, 'each', 'otros')", [dueno, de]],
    ]);
    expect(fijo).toBe(de !== "shared" || quien === "lalo"); // hoy Ale no puede agregar uno de los dos; después sí
    expect(
      await igualQueHoy(quien, [
        ["insert into credits (id, owner_id, ownership, paid_by, name, principal, annual_rate, term_months, monthly_payment, payment_day, started_at) values ($1, $2, $3, 'each', 'Moto', 100, 0, 10, 10, 15, '2026-12-01') returning id", [d(90), dueno, de]],
        ["insert into credit_movements (credit_id, kind, amount, effective_date, created_by) values ($1, 'disbursement', 100, '2026-12-01', $2)", [d(90), yo]],
        ["insert into credit_movements (credit_id, kind, amount, effective_date, accrual_month) values ($1, 'interest', 1, '2026-12-01', '2026-12-01')", [d(90)]],
        ["select balance from credits_split where id = $1", [d(90)]],
        ["delete from credit_movements where credit_id = $1 and kind = 'interest' returning id", [d(90)]],
        ["delete from credits where id = $1 returning id", [d(90)]],
      ]),
    ).toBe(true);
  });

  test("agregar una tarjeta, cambiar su límite y quitarla", async () => {
    expect(
      await igualQueHoy(quien, [
        ["insert into cards (id, owner_id, ownership, name, card_type, last_four, credit_limit, is_active) values ($1, $2, $3, 'Nueva', 'credit', '1234', 10, true)", [c(90), yo, quien]],
        ["update cards set credit_limit = 20 where id = $1 returning id", [c(90)]],
        ["update cards set is_active = false where id = $1", [c(90)]],
      ]),
    ).toBe(true);
  });

  test("compras: agregar, compartir, pagar, cambiar y quitar", async () => {
    const mia = c(miFila);
    expect(
      await igualQueHoy(quien, [
        ["insert into card_expenses (id, owner_id, card_id, concept, total_amount, purchase_date, months, expense_type, is_shared, shared_pct) values ($1, $2, $3, 'Súper', 100, '2026-12-16', 2, 'compra', true, 24) returning id", [e(1), yo, mia]],
        ["insert into card_expense_installments (expense_id, number, amount, due_period_date) values ($1, 1, 50, '2026-12-30'), ($1, 2, 50, '2027-01-30')", [e(1)]],
        ["insert into inter_person_debts (id, creditor_id, debtor_id, concept, amount, total_installments, paid_installments, due_date, card_id) values ($1, $2, $3, 'Súper', 12, 2, 0, '2026-12-30', $4) returning id", [e(3), yo, quien === "lalo" ? ale : lalo, mia]],
        ["update card_expenses set inter_person_debt_id = $2 where id = $1", [e(1), e(3)]],
        ["update card_expense_installments set is_paid = true, paid_at = now() where expense_id = $1 and number = 1 returning id", [e(1)]],
        ["insert into period_payments (period_id, concept, amount, card_id, payment_type, paid_at, installment_id) select $1, 'Súper', 50, $2, 'extra', now(), id from card_expense_installments where expense_id = $3 and number = 1", [e(10 + miFila), mia, e(1)]],
        ["select amount from card_expense_installments where expense_id = $1 and not is_paid", [e(1)]],
        ["delete from period_payments where concept = 'Súper' and period_id = $1 returning id", [e(10 + miFila)]],
        ["update card_expenses set concept = 'Otro', card_id = $2 where id = $1 returning id", [e(1), mia]],
        ["update inter_person_debts set concept = 'Otro', card_id = $2 where id = $1", [e(3), mia]],
        ["delete from inter_person_debts where id = $1 returning id", [e(3)]],
        ["delete from card_expenses where id = $1 returning id", [e(1)]],
      ]),
    ).toBe(true);
    // Abonar al saldo de la tarjeta de un fijo, aunque sea de la otra persona, y ajustar un saldo.
    for (const tarjeta of [mia, c(3 - miFila)]) {
      expect(
        await igualQueHoy(quien, [
          ["insert into card_expenses (id, owner_id, card_id, concept, total_amount, months, expense_type) values ($1, $2, $3, 'Abono Fijo', -50, 1, 'ajuste') returning id", [e(1), yo, tarjeta]],
          ["insert into card_expense_installments (expense_id, number, amount, due_period_date, is_paid) values ($1, 1, -50, null, false)", [e(1)]],
        ]),
      ).toBe(true);
    }
  });

  test("deudas: ver, agregar, cambiar, marcar pagada, deshacer y quitar", async () => {
    await igualQueHoy(quien, [["select id, debtor_id, creditor_id, concept, amount, is_paid, due_date, card_id from inter_person_debts"]]);
    await igualQueHoy(quien, [["select d.id, c.name from inter_person_debts d left join cards c on c.id = d.card_id"]]);
    await igualQueHoy(quien, [["select id, name from cards where is_active and id in ($1, $2)", [c(1), c(7)]]]);
    for (const { n } of deudas) {
      await igualQueHoy(quien, [["update inter_person_debts set is_paid = true, paid_at = now() where id = $1 returning id", [e(n)]]]);
      await igualQueHoy(quien, [["update inter_person_debts set due_date = '2027-01-14' where id = $1 returning id", [e(n)]]]);
      await igualQueHoy(quien, [["update inter_person_debts set concept = 'x', amount = 1, total_installments = 2, card_id = $2 where id = $1 returning id", [e(n), c(1)]]]);
      await igualQueHoy(quien, [["delete from inter_person_debts where id = $1 returning *", [e(n)]]]);
    }
  });

  test("créditos: abonar, recalcular intereses y deshacer", async () => {
    for (const n of [miFila, 5]) {
      expect(
        await igualQueHoy(quien, [
          ["insert into credit_movements (id, credit_id, kind, amount, effective_date, created_by) values ($1, $2, 'payment', 100, '2026-12-16', $3) returning id", [e(1), d(n), yo]],
          ["insert into period_payments (period_id, concept, amount, card_id, payment_type, paid_at) values ($1, 'Crédito', 100, null, 'fijo', now())", [e(10 + miFila)]],
          ["update credits set is_active = false where id = $1", [d(n)]],
          ["select id, balance from credits_split where id = $1", [d(n)]],
          ["select m.id, c.name from credit_movements m join credits c on c.id = m.credit_id where m.credit_id = $1 and m.kind = 'payment'", [d(n)]],
          ["update credits set is_active = true where id = $1", [d(n)]],
          ["delete from credit_movements where id = $1 returning id", [e(1)]],
          ["delete from credit_movements where credit_id = $1 and kind = 'interest' returning id", [d(n)]],
        ]),
      ).toBe(true);
    }
  });

  test("cuentas entre los dos: marcar y desmarcar lo recibido", async () => {
    await igualQueHoy(quien, [
      ["select id, payer, amount, period_date from internal_debt_settlements"],
      ["select id, payer, amount, period_date from credit_settlements"],
    ]);
    for (const [tabla, columna, cual, propia] of [
      ["internal_debt_settlements", "recurring_expense_id", f(5), e(70 + miFila)],
      ["credit_settlements", "credit_id", d(5), e(80 + miFila)],
    ]) {
      expect(await igualQueHoy(quien, [[`insert into ${tabla} (${columna}, period_date, payer, amount, paid_by_user_id) values ($1, '2026-12-30', 'ale', 24, $2) returning *`, [cual, yo]]])).toBe(true);
      expect(await igualQueHoy(quien, [[`delete from ${tabla} where id = $1 returning id`, [propia]]])).toBe(true);
    }
  });

  test("quincena, ingreso, diversión y proyectos", async () => {
    expect(
      await igualQueHoy(quien, [
        ["select id, income from periods where owner_id = $1", [yo]],
        ["insert into periods (owner_id, period_date, label, income, budget_fijos, budget_extra) values ($1, '2027-01-14', 'Ene', 1, 1, 0) returning owner_id", [yo]],
        ["insert into period_payments (period_id, concept, amount, payment_type, paid_at) values ($1, 'Algo', 5, 'fijo', now())", [e(10 + miFila)]],
        ["select p.id, p.concept, p.amount, c.name from period_payments p left join cards c on c.id = p.card_id where period_id = $1 and p.concept = 'Pago'", [e(10 + miFila)]],
        ["delete from period_payments where id = $1 returning id", [e(40 + miFila)]],
        ["insert into income_config (owner_id, amount, valid_from) values ($1, 5, '2026-12-16')", [yo]],
        ["select lalo_pct, ale_pct from get_split_percentages()"],
        ["insert into fun_budget_periods (period_start, period_end, base_budget) values ('2027-01-01', '2027-01-14', 4000) returning id"],
        ["insert into fun_expenses (budget_period_id, concept, amount, expense_date, registered_by) values ($1, 'Cine', 5, '2026-12-16', $2)", [e(90), yo]],
        ["select x.concept, x.amount, p.display_name from fun_expenses x join profiles p on p.id = x.registered_by"],
        ["select * from fun_budget_summary where id = $1", [e(90)]],
        ["delete from fun_expenses where id = $1 returning id", [e(90 + miFila)]],
        ["insert into projects (id, owner_id, name, total_cost, is_shared) values ($1, $2, 'Casa', 5, true)", [e(1), yo]],
        ["insert into project_payments (project_id, owner_id, amount, paid_at) values ($1, $2, 1, '2026-12-16')", [e(50 + 3 - miFila), yo]],
        ["update projects set is_completed = true where id = $1 returning id", [e(50 + miFila)]],
        ["select id, project_id, amount from project_payments where id in ($1, $2)", [e(61), e(62)]],
        ["delete from project_payments where id = $1 returning id", [e(60 + miFila)]],
        ["delete from projects where id = $1 returning id", [e(50 + miFila)]],
      ]),
    ).toBe(true);
    await igualQueHoy(quien, [["update fun_budget_periods set base_budget = 1 where id = $1 returning id", [e(90)]]]);
    await igualQueHoy(quien, [["update profiles set status = 'rejected' where id = $1 returning id", [quien === "lalo" ? ale : lalo]]]);
  });

  test("lo que suma cada pantalla", async () => {
    // Hoy lo que Lalo capturó a nombre de Ale no lo ve nadie. Ahora Ale sí: es suyo.
    const mios = `ownership in ('${quien}', 'shared') and id::text not like '%04'`;
    expect(
      await igualQueHoy(quien, [
        [`select id, concept, total_amount, lalo_amount, ale_amount, paid_by, card_id from recurring_expenses_split where ${mios} and is_active`],
        [`select id, name, balance, lalo_balance, ale_balance, lalo_payment, ale_payment from credits_split where ${mios}`],
        [`select id, name, credit_limit from cards where ${mios} and is_active`],
        ["select e.id, e.concept, i.amount, i.is_paid, i.due_period_date, c.name from card_expenses e join card_expense_installments i on i.expense_id = e.id left join cards c on c.id = e.card_id"],
        ["select amount, paid_at from project_payments where owner_id = $1", [yo]],
      ]),
    ).toBe(true);
  });
});

// materialize-charges.ts: el cargo automático lo crea quien lo paga. En "cada quien" es el dueño de la
// tarjeta; si no la ve, la app actual cree que es de Lalo.
describe("el cargo automático de un gasto de los dos con la tarjeta de", () => {
  const tarjetas = { lalo: 1, ale: 2 } as const;
  const crear = (yo: string, tarjeta: string): Paso[] => [
    ["insert into card_expenses (id, owner_id, card_id, concept, total_amount, purchase_date, months, expense_type, source, source_id) values ($1, $2, $3, 'Fijo 5', 100, '2026-12-16', 1, 'compra', 'recurring-2026-12-16', $4) returning id", [e(1), yo, tarjeta, f(5)]],
    ["insert into card_expense_installments (expense_id, number, amount, due_period_date, is_paid) values ($1, 1, 100, '2026-12-30', false)", [e(1)]],
    ["update recurring_expenses set next_charge_date = '2027-01-16' where id = $1", [f(5)]],
  ];
  test.each(["lalo", "ale"] as const)("%s", async (dueno) => {
    for (const paga of ["each", "lalo", "ale"] as const) {
      for (const b of [vieja, nueva]) await b.admin("update recurring_expenses set card_id = $2, paid_by = $3 where id = $1", [f(5), c(tarjetas[dueno]), paga]);
      for (const quien of ["lalo", "ale"] as const) {
        const de = async (b: Base) => {
          const [r] = (await intentar(b, quien, [["select c.ownership as de from recurring_expenses r left join cards c on c.id = r.card_id where r.id = $1", [f(5)]]])) as [string[]];
          return (JSON.parse(r[0]) as { de: string | null }).de;
        };
        /** Si la app actual crea el cargo a nombre de esta persona. */
        const lo_crea = async (b: Base) => {
          const cree = paga !== "each" ? paga : (await de(b)) === "ale" ? "ale" : "lalo";
          return cree === quien && pudo(await intentar(b, quien, crear(ids[quien], c(tarjetas[dueno]))));
        };
        expect(await lo_crea(nueva), `paga ${paga}, abre ${quien}`).toBe(await lo_crea(vieja));
        expect(await lo_crea(nueva), `paga ${paga}, abre ${quien}`).toBe(quien === (paga === "each" ? dueno : paga));
      }
    }
  });
});
